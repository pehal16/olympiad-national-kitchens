import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {consolidate} from '../../ops/windows-hosting/consolidate-snapshots.mjs';
test('old identical snapshots share storage, live, recent and different files remain independent',t=>{
  const folder=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'snapshot-test-')));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const stamp=Date.UTC(2026,4,8), file=i=>path.join(folder,'desktop-primary-'+(stamp+i)+'-abcdef.sqlite');
  const db=new DatabaseSync(file(0));
  db.exec("create table t (v);insert into t values (1)");db.close();
  for(const i of [1,2,3,4,5])fs.copyFileSync(file(0),file(i));
  const other=new DatabaseSync(file(3));other.exec("insert into t values (2)");other.close();
  fs.writeFileSync(file(4)+'-wal','reserved');
  for(let i=0;i<5;i++)fs.utimesSync(file(i),new Date(stamp),new Date(stamp));
  for(const suffix of ["-wal","-shm"]){
    fs.writeFileSync(file(2)+suffix,Buffer.alloc(suffix==="-wal"?0:32768));
    fs.utimesSync(file(2)+suffix,new Date(stamp),new Date(stamp));
  }
  const clock=Math.max(Date.now()+1000,stamp+172800000);fs.utimesSync(file(5),new Date(clock),new Date(clock));
  const a=consolidate(folder,{clock:Math.max(clock,stamp+172800000),apply:true});
  assert.equal(a.linked,1);assert.equal(fs.statSync(file(1)).nlink,2);
  for(const i of [0,3,4,5])assert.equal(fs.statSync(file(i)).nlink,1);
  assert.deepEqual(fs.readFileSync(file(0)),fs.readFileSync(file(2)));
});
