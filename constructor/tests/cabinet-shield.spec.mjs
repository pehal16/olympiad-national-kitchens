import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync } from "fflate";
import { createApp } from "../server/index.mjs";
import { createCabinetShield } from "../server/cabinet-shield.mjs";
import { inspectFile } from "../server/upload-policy.mjs";

test("office uploads require the right document and reject active parts and excess declared sizes", () => {
  const word = {
    "[Content_Types].xml": Buffer.from('<Types><Override PartName="/word/document.xml"/></Types>'),
    "word/document.xml": Buffer.from("<document/>"),
  };
  const file = zipSync(word);
  inspectFile("word.docx", file);
  assert.throws(() => inspectFile("data.xlsx", file), {code:"upload_rejected"});
  assert.throws(() => inspectFile("word.docx", file, 5), {code:"upload_rejected"});
  assert.throws(() => inspectFile("word.docx", zipSync({"word/document.xml": word["word/document.xml"]})));
  for (const name of ["word/vbaProject.bin", "word/activeX/control.xml", "word/embeddings/test.bin"]) {
    assert.throws(() => inspectFile("word.docx", zipSync({...word, [name]:Buffer.alloc(0)})),
      {code:"upload_rejected"});
  }
  for (const ext of ["mp3", "mp4", "webp", "webm", "pdf", "wav", "jpg", "png", "pptx"]) {
    assert.throws(() => inspectFile("sample." + ext, Buffer.from("not a file")), {status:422});
  }
});

test("limits separate students and invitations, do not trust LAN headers or store client identifiers", (t) => {
  const log = [];
  const shield = createCabinetShield({audit: (...args) => log.push(args)});
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const req = {
    method:"POST", path:"/accept-invitation", socket:{remoteAddress:"192.0.2.5"},
    get: () => "192.0.2.10",
  };
  const res = {set(){return this;},status(n){this.code=n;return this;},json(){return this.code;}};
  const check = () => shield.limit(req, res, () => 200);
  for(let i=0;i<80;i++) assert.equal(check(),200);
  req.get = () => "192.0.2.11";
  assert.equal(check(),429);
  assert.equal(check(),429);
  assert.equal(log.length,1);
  assert.ok(!JSON.stringify(log).includes("192.0.2"));
  req.path="/public/runs/test/begin";
  for(let i=0;i<100;i++) assert.equal(check(),200);
  req.path="/accept-invitation";
  t.mock.timers.tick(60_001);
  assert.equal(check(),200);
});

test("only the owner sees aggregate alerts and rejected uploads are not saved", async (t) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "shield-"));
  const app = createApp({storageDir});
  const server = app.app.listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await app.close();
    fs.rmSync(storageDir, {recursive:true, force:true});
  });
  await new Promise(resolve => server.once("listening",resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/api/constructor/v1";
  const owner = await app.service.setup({
    setupCode: app.store.meta("setupSecret"), login:"owner", name:"Owner", password:"Local-test-01",
  });
  const teacher = await app.service.acceptInvite({
    invitation: app.service.invite(owner.user).invitation, login:"teacher", password:"Local-test-02",
  });
  const headers = (s) => ({ Cookie: "constructor_session="+s.token, "X-CSRF-Token":s.csrf });
  const overview = (s) => fetch(base+"/security/overview",{headers:headers(s)});
  assert.equal((await overview(teacher)).status,403);
  const body = new FormData();
  body.append("file",new Blob(["not an office document"]),"private-test.docx");
  const rejected = await fetch(base+"/media",{method:"POST",body,headers:headers(teacher)});
  assert.equal(rejected.status,422);
  assert.equal(app.store.list("media").length,0);
  assert.equal(fs.readdirSync(path.join(storageDir,"jobs","uploads")).length,0);
  const data = (await (await overview(owner)).json()).data;
  assert.equal(data.counts["upload.rejected"],1);
  assert.equal(data.recent[0].action,"upload.rejected");
  assert.doesNotMatch(JSON.stringify(data),/private-test|teacher/);
});
