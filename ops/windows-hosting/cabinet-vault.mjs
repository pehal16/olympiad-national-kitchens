// Bundle with the constructor dependencies. No credentials in arguments, reports or source.
import fs from 'node:fs';
import {consolidate} from './consolidate-snapshots.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
import https from 'node:https';
import os from 'node:os';
import crypto from 'node:crypto';
import {DatabaseSync,backup} from 'node:sqlite';
import {restoreInstallation} from '../../constructor/server/backup.mjs';
import {atomic,readJson,wrapKey,inspectDatabase} from '../../constructor/server/vault.mjs';
import {encrypt,decrypt} from '../../constructor/server/transfer.mjs';
import {hash,now} from '../../constructor/server/util.mjs';

const root=path.join(process.env.LOCALAPPDATA,'GKTS-CabinetVault');
const cabinet=path.join(root,'cabinet'),history=path.join(root,'history');
for(const dir of [cabinet,history])fs.mkdirSync(dir,{recursive:true});
const record=path.join(root,'last-check.json');
const device=readJson(path.join(root,'device.json'));
const keys=JSON.parse(Buffer.from(fs.readFileSync(0,'utf8').trim(),'base64'));
function key(type){return crypto.createPrivateKey({key:Buffer.from(keys[type],'base64'),format:'der',type:'pkcs8'})}
function unwrap(wrapped){return crypto.privateDecrypt({key:key('rsa'),oaepHash:'sha256'},Buffer.from(wrapped,'base64')).toString()}
const hosts=['xn--j1aaidckcejcj.xn--b1amqadnhd.xn--p1ai','xn--80aaloaqinm.xn--b1amqadnhd.xn--p1ai'];
const certs={},day=86400000;
const ip=os.networkInterfaces().Ethernet?.find(i=>i.family==='IPv4'&&!i.internal)?.address;
function request(host,body) {
  return new Promise((resolve,reject)=>{
    const req=https.request({hostname:host,family:4,localAddress:ip,method:body?'POST':'GET',path:'/api/constructor/v1/'+(body?'system/mirror':'health'),agent:false,headers:body?{'content-type':'application/json','content-length':Buffer.byteLength(body)}:{},signal:AbortSignal.timeout(90000)},res=>{
      certs[host]=new Date(res.socket.getPeerCertificate().valid_to).toISOString();
      let size=0;const chunks=[];
      res.on('data',b=>{if((size+=b.length)>512*1024*1024)res.destroy(new Error('size'));else chunks.push(b)});
      res.on('error',reject);
      res.on('end',()=>res.statusCode===200?resolve(Buffer.concat(chunks)):reject(Object.assign(new Error('http'),{code:'HTTP_'+res.statusCode})));
    });
    req.on('error',reject);
    req.end(body);
  });
}
async function sync(action,props={}){
  const message=JSON.stringify({action,...props,time:Date.now(),nonce:crypto.randomBytes(16).toString('hex')});
  const signature=crypto.sign(null,Buffer.from('gkts-vault-v1\n'+message),key('ed25519')).toString('base64');
  const bytes=await request(hosts[0],JSON.stringify({message,signature}));
  if(action==='read')return bytes;
  const envelope=JSON.parse(bytes);assert(envelope.ok);return envelope.data;
}
function validateHistory(file) {
  const db=new DatabaseSync(file,{readOnly:true,timeout:5000});
  try{
    assert.equal(db.prepare('PRAGMA integrity_check(1)').get().integrity_check,'ok');
    assert(!db.prepare('pragma foreign_key_check').get());
    assert(db.prepare("select count(*) as n from sqlite_master where type='table'").get().n>0);
  }finally{db.close()}
}
function restoreHistory(file,item,out){
  const bytes=fs.readFileSync(file);
  assert.equal(hash(bytes),item.sha256);
  const plain=decrypt(bytes,unwrap(item.wrapped));
  assert.equal(hash(plain),item.plainHash);
  fs.writeFileSync(out,plain,{flag:'wx',mode:0o600,flush:true});
  validateHistory(out);
}
async function historyCopy(temp,force){
  const last=readJson(path.join(history,'verified.json'));
  if(!force&&last&&Date.now()-Date.parse(last.createdAt)<day&&/^[a-f0-9]{64}$/.test(last.sha256)){
    const f=path.join(history,last.sha256+'.history');
    if(fs.existsSync(f)&&hash(fs.readFileSync(f))===last.sha256&&fs.existsSync(f+'.json'))return last.createdAt;
  }
  const source=path.join(process.env.LOCALAPPDATA,'GKTSOllamaAssistant','history','assistant-history.sqlite');
  const db=new DatabaseSync(source,{readOnly:true,timeout:5000});
  const snapshot=path.join(temp,'snapshot.sqlite');
  try{await backup(db,snapshot)}finally{db.close()}
  validateHistory(snapshot);
  const plain=fs.readFileSync(snapshot);
  const pw=crypto.randomBytes(32).toString('hex'),bytes=encrypt(plain,pw);
  const item={createdAt:now(),sha256:hash(bytes),plainHash:hash(plain),wrapped:wrapKey(device,pw)};
  const f=path.join(history,item.sha256+'.history');
  atomic(f,bytes);atomic(f+'.json',item);
  restoreHistory(f,readJson(f+'.json'),path.join(temp,'history-check.sqlite'));
  atomic(path.join(history,'verified.json'),item);
  return item.createdAt;
}
function restoreCabinet(file,item,out){
  const bytes=fs.readFileSync(file);
  assert.equal(hash(bytes),item.sha256);
  const restored=restoreInstallation(bytes,unwrap(item.wrapped),out);
  assert.equal(restored.files,item.files);
  const stats=inspectDatabase(path.join(out,'constructor.sqlite'));
  assert.deepEqual(stats,item.stats);
  return stats;
}
async function run(){
  const temp=fs.mkdtempSync(path.join(root,'verify-'));
  const report={checkedAt:now(),notices:[]};
  try{
    const [mode,filename]=process.argv.slice(2);
    if(mode==='--restore'){
      const name=path.basename(filename);
      assert(/^[a-f0-9]{64}\.(history|olybackup)$/.test(name));
      const chat=name.endsWith('.history');
      const source=path.join(chat?history:cabinet,name);
      const output=fs.mkdtempSync(path.join(root,'recovered-'));
      const item=readJson(source+'.json');
      if(chat)restoreHistory(source,item,path.join(output,'assistant-history.sqlite'));
      else restoreCabinet(source,item,output);
      console.log('Verified restore: '+path.basename(output));
      return;
    }
    try{report.historyAt=await historyCopy(temp,mode==='--force')}
    catch{report.notices.push('history')}
    if(mode==='--history'){assert(report.historyAt);console.log('HISTORY_VERIFIED',report.historyAt);return}
    try{
      const {archives,dates,disk,fault}=await sync('list');
      assert(archives.length>0);
      if(fault||Date.now()-Date.parse(archives[0].createdAt)>26*3600000)report.notices.push('schedule');
      if(disk.free/disk.total<.15)report.notices.push('disk');
      if(!dates.balanceUntil||Date.parse(dates.balanceUntil)-Date.now()<14*day)report.notices.push('balance');
      if(!dates.domainUntil||Date.parse(dates.domainUntil)-Date.now()<30*day)report.notices.push('domain');
      await request(hosts[1]).catch(()=>report.notices.push('olympiad'));
      for(const host of hosts)if(!certs[host]||Date.parse(certs[host])-Date.now()<21*day)report.notices.push('tls');
      report.certs=certs;
      let downloaded=0;
      for(const item of archives){
        const {sha256}=item;assert(/^[a-f0-9]{64}$/.test(sha256));
        const file=path.join(cabinet,sha256+'.olybackup');
        if(!fs.existsSync(file)||hash(fs.readFileSync(file))!==sha256){
          const incoming=await sync('read',{sha256});
          assert.equal(incoming.length,item.bytes);assert.equal(hash(incoming),sha256);
          if(fs.existsSync(file))fs.renameSync(file,file+'.bad-'+Date.now());
          atomic(file,incoming);downloaded++;
        }
        atomic(file+'.json',item);
        if(item!==archives[0]&&fs.existsSync(file+'.checked'))continue;
        const stats=restoreCabinet(file,readJson(file+'.json'),path.join(temp,sha256));
        atomic(file+'.checked',{verifiedAt:now(),stats});
        if(item===archives[0])Object.assign(report,{stats,files:item.files,archiveAt:item.createdAt,sha256});
      }
      assert((await sync('verified',{sha256:report.sha256,historyAt:report.historyAt,certUntil:certs[hosts[0]],olympiadCertUntil:certs[hosts[1]]})).verified);
      report.downloaded=downloaded;report.verifiedAt=now();
    }catch(e){
      report.notices.push('connection');
      report.code=String(e.code||'CHECK_FAILED').replace(/[^A-Z0-9_]/g,'').slice(0,48);
    }
    atomic(record,report);
    const ledger=path.join(root,'snapshot-storage.json');
    const previous=readJson(ledger);
    const snapshots=path.join(process.env.LOCALAPPDATA,'GKTSOlympiadTrial','v1','desktop-primary','results','snapshots');
    if(report.verifiedAt&&report.historyAt&&fs.existsSync(snapshots)&&(!previous||previous.version!==2||Date.now()-Date.parse(previous.at)>day)){
      try{
        const stats=consolidate(snapshots,{apply:true});
        atomic(ledger,{at:now(),version:2,...stats});
      }catch{report.notices.push('snapshots');atomic(record,report)}
    }
    console.log(JSON.stringify({verified:!!report.verifiedAt,history:!!report.historyAt,files:report.files,downloaded:report.downloaded,notices:report.notices,code:report.code}));
    if(!report.verifiedAt||!report.historyAt)process.exitCode=1;
  }finally{
    assert.equal(path.dirname(temp),root);
    fs.rmSync(temp,{recursive:true,force:true});
  }
}
run().catch(()=>{console.error('Vault check failed');process.exitCode=1});
