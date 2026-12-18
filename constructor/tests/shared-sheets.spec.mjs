import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createApp, API } from "../server/index.mjs";
import { blankSheet } from "../shared/grade-sheet.mjs";
import { blankSemester } from "../shared/semester-sheet.mjs";
import { missingForPublication } from "../shared/sheet-completion.mjs";

test("only a complete, explicitly shared revision is visible to another teacher", async t => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "shared-register-"));
  const app = createApp({storageDir});
  const server = app.app.listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise(r=>server.close(r));
    await app.close();
    fs.rmSync(storageDir,{recursive:true,force:true});
  });
  await once(server,"listening");
  const owner = await app.service.setup({setupCode:app.store.meta("setupSecret"),
    name:"Администратор",login:"owner",password:"local-only"});
  const invite = (login) => app.service.acceptInvite({
    invitation:app.service.invite(owner.user).invitation,login,password:"private-test",name:"Тестовый Педагог",
  });
  const a = await invite("author"), b = await invite("reader");
  const call = async (user,endpoint,status=200,method="GET",body) => {
    const response = await fetch("http://127.0.0.1:"+server.address().port+API+endpoint,{
      method,headers: user ? {Cookie:"constructor_session="+user.token, "X-CSRF-Token":user.csrf,
        "Content-Type":"application/json"} : {}, body:body && JSON.stringify(body),
    });
    const result = await response.json();
    assert.equal(response.status,status,endpoint+" "+(result.error||""));
    return result.data;
  };
  const shared="/shared-sheets";
  await call(null,shared,401);
  const name="Проверкин Иван Александрович";
  const base={group:"ТЕСТ-25",subjects:["Дисциплина"],specialty:"Профессия"};
  for (const kind of ["grade","semester"]) {
    const route="/"+kind+"-sheets";
    const grade=kind==="grade";
    const values=grade ? {...blankSheet("Преподаватель"), ...base,type:"differentiated",
      date:"2026-12-10",rows:[{name,ticket:"",grade:"5"}]} :
      {...blankSemester("2026/27"),...base,term:1,course:"2",curator:"Куратор",
        start:"2026-09-01",end:"2026-12-25",hours:180,
        students:[{name,marks:["4"],excused:0,unexcused:0}]};
    const draft = await call(a,route,201,"POST",grade?{}:{...values,curator:""});
    const url=shared+"/"+kind+"/"+draft.id, privateUrl=route+"/"+draft.id;
    const change=(user,sheet,enabled,status=200)=>call(user,url,status,"PUT",
      {published:enabled,revision:sheet.revision});
    await change(a,draft,true,400);
    const complete=await call(a,privateUrl,200,"PUT",{...draft,...values,published:true});
    assert.deepEqual(await call(b,shared),[]);
    await call(b,url,404);
    await change(b,complete,true,404);
    await change(a,draft,true,409);
    const published=await change(a,complete,true);
    assert.equal((await call(b,shared)).length,1);
    const preview=await call(b,url);
    assert.equal(preview.rows[0][0],"Проверкин И.А.");
    assert.equal(JSON.stringify(preview).includes("Александрович"),false);
    await call(b,privateUrl,404);
    await call(b,privateUrl,404,"PUT",published);
    await call(b,privateUrl,404,"DELETE",published);
    const hidden=await change(a,published,false);
    await call(b,url,404);
    const again=await change(a,hidden,true);
    await call(a,privateUrl,200,"PUT",{...again,...(grade?{date:""}:{hours:null})});
    await call(b,url,404);
    assert.deepEqual(await call(b,shared),[]);
  }
});

test("empty marks, missing tickets, missing attendance and incomplete module protocols stay private",()=>{
  const sheet={...blankSheet("Педагог"),group:"1",specialty:"Профессия",subjects:["Предмет"],
    date:"2026-12-10",rows:[{name:"Студент А.А.",grade:"",ticket:""}]};
  const missing=()=>missingForPublication("grade",sheet);
  assert.ok(missing().length);
  sheet.rows[0].grade="5";
  assert.ok(missing().length);
  sheet.rows[0].ticket="1";
  assert.deepEqual(missing(),[]);
  sheet.subjects=["ПМ.01 Модуль"];
  assert.ok(missing().length);
  const term={...blankSemester("2026/27"),group:"1",specialty:"Специальность",course:"1",curator:"Куратор",
    start:"2026-09-01",end:"2026-12-10",hours:100,subjects:["Предмет"],
    students:[{name:"Студент А.А.",marks:[""],excused:null,unexcused:0}]};
  assert.equal(missingForPublication("semester",term).length,2);
});
