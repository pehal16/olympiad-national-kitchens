import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {DatabaseSync} from "node:sqlite";

// Only closed, immutable desktop snapshots are eligible. Preserve each original
// name and every distinct byte sequence, a separate daily copy and the last 24h.
export function consolidate(dir,{apply=false,clock=Date.now()}={}) {
  if(path.resolve(dir)!==fs.realpathSync(dir))throw Error("Snapshot root changed");
  const day=86400000, rows=[],seen=new Map(),independent=new Set();
  let linked=0,bytes=0,scanned=0;
  // SQLite read-only checks on Windows leave a zero-length WAL and a
  // shared-memory index behind. Never touch these sidecars or a live WAL.
  const closed=file=>{
    if(fs.existsSync(file+"-journal"))return false;
    for(const suffix of ["-wal","-shm"]){
      if(!fs.existsSync(file+suffix))continue;
      const s=fs.lstatSync(file+suffix);
      if(!s.isFile()||s.isSymbolicLink()||clock-s.mtimeMs<day)return false;
      if(suffix==="-wal"&&s.size!==0)return false;
    }
    return true;
  };
  for(const name of fs.readdirSync(dir).sort()){
    const m=/^desktop-primary-(\d{13})-[0-9a-f]{6}\.sqlite$/.exec(name);
    if(!m||clock-Number(m[1])<day)continue;
    const file=path.join(dir,name),s=fs.lstatSync(file);
    if(!s.isFile()||s.isSymbolicLink()||s.size>256*1024*1024||clock-s.mtimeMs<day)continue;
    if(!closed(file))continue;
    const date=Math.floor(Number(m[1])/day);
    if(!independent.has(date)){independent.add(date);continue}
    rows.push({file,s,date});
  }
  for(const {file,s,date} of rows){
    if(s.nlink>1)continue;
    const data=fs.readFileSync(file);
    const digest=crypto.createHash("sha256").update(data).digest("hex");
    scanned++;
    const key=date+":"+digest;
    let item=seen.get(key);
    if(!item){
      seen.set(key,{file,checked:false});
      continue;
    }
    if(!item.checked){
      // Check an independent byte copy, so SQLite never updates the
      // shared-memory timestamps of the reference file.
      const test=fs.mkdtempSync(path.join(dir,'.check-'));
      try{
        const sample=path.join(test,'sample.sqlite');
        fs.writeFileSync(sample,data,{flag:'wx',mode:0o600});
        const db=new DatabaseSync(sample,{readOnly:true});
        try{item.valid=db.prepare("PRAGMA integrity_check(1)").get().integrity_check==="ok"}finally{db.close()}
      }finally{fs.rmSync(test,{recursive:true,force:true})}
      item.checked=true;
    }
    if(!item.valid)continue;
    const other=fs.lstatSync(item.file);
    if(!other.isFile()||other.nlink>=500||other.size!==s.size||!fs.readFileSync(item.file).equals(data))continue;
    if(apply){
      const tmp=path.join(dir,".identical-"+crypto.randomUUID());
      fs.linkSync(item.file,tmp);
      try {
        const current=fs.lstatSync(file);
        if(!closed(file)||!closed(item.file)||current.ino!==s.ino||current.mtimeMs!==s.mtimeMs||current.nlink!==1||!fs.readFileSync(file).equals(data)||!fs.readFileSync(tmp).equals(data))throw Error("Changed snapshot");
        fs.renameSync(tmp,file);
      }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
    }
    linked++;bytes+=s.size;
  }
  return {apply,scanned,linked,bytes,days:independent.size};
}
