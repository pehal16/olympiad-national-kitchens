import crypto from "node:crypto";
import { restoreInstallation } from "../server/backup.mjs";
import { inspectDatabase, atomic } from "../server/vault.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createApp, API } from "../server/index.mjs";

test("owner-only archive, verified restore, device signature and receipt", async (t) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-restore-"));
  const app = createApp({ storageDir });
  const server = app.app.listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await app.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });
  await once(server, "listening");
  const owner = await app.service.setup({
    setupCode: app.store.meta("setupSecret"),
    name: "Администратор",
    login: "owner",
    password: "local-only",
  });
  const invite = (login) =>
    app.service.acceptInvite({
      invitation: app.service.invite(owner.user).invitation,
      login,
      password: "private-test",
      name: "Тестовый Педагог",
    });
  const a = await invite("author"),
    b = await invite("reader");
  const call = async (user, endpoint, status = 200, method = "GET", body) => {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + API + endpoint,
      {
        method,
        headers: user
          ? {
              Cookie: "constructor_session=" + user.token,
              "X-CSRF-Token": user.csrf,
              "Content-Type": "application/json",
            }
          : { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      },
    );
    const result = await response.json();
    assert.equal(
      response.status,
      status,
      endpoint + " " + (result.error || ""),
    );
    return result.data;
  };

  await call(null, "/system", 401);
  await call(a, "/system", 403);
  await call(b, "/system/backup", 403, "POST", {});
  await call(a, "/system/dates", 403, "PUT", {});
  await call(owner, "/system/dates", 400, "PUT", {
    balanceUntil: "2027-02-30",
    domainUntil: "2027-05-01",
  });
  await call(owner, "/system/dates", 200, "PUT", {
    balanceUntil: "2027-02-05",
    domainUntil: "2027-10-11",
  });
  await call(owner, "/system/backup", 400, "POST", {});
  const sig = crypto.generateKeyPairSync("ed25519"),
    rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pub = (k) =>
    k.publicKey.export({ format: "der", type: "spki" }).toString("base64");
  atomic(path.join(storageDir, "continuity", "device.json"), {
    ed25519: pub(sig),
    rsa: pub(rsa),
  });
  const secret = crypto.randomBytes(32).toString("hex");
  atomic(path.join(storageDir, "backup-settings.json"), {
    enabled: true,
    password: secret,
  });
  app.store.put("grade-sheet", "sample", a.user.id, { grade: "sample" });
  fs.writeFileSync(
    path.join(storageDir, "documents", "sample.docx"),
    "document",
  );
  fs.writeFileSync(path.join(storageDir, "media", "example.txt"), "media");
  const d = await call(owner, "/system/backup", 200, "POST", {});
  assert.equal(d.copies, 1);
  assert.equal(d.latest.files, 3);
  assert.equal(d.latest.stats.users, 3);
  assert.ok(!JSON.stringify(d).includes(secret));
  assert.equal(d.local, null);
  await call(owner, "/system/backup", 429, "POST", {});
  const mirror = "/system/mirror";
  const sign = (props) => {
    const message = JSON.stringify({
      nonce: crypto.randomBytes(16).toString("hex"),
      time: Date.now(),
      ...props,
    });
    return {
      message,
      signature: crypto
        .sign(null, Buffer.from("gkts-vault-v1\n" + message), sig.privateKey)
        .toString("base64"),
    };
  };
  await call(owner, mirror, 403, "POST", {});
  await call(null, mirror, 403, "POST", sign({ action: "list", time: 0 }));
  const one = sign({ action: "list" });
  const {
    archives: [record],
  } = await call(null, mirror, 200, "POST", one);
  await call(null, mirror, 403, "POST", one);
  await call(
    null,
    mirror,
    404,
    "POST",
    sign({ action: "read", sha256: "../constructor.sqlite" }),
  );
  const { sha256 } = record;
  const read = await fetch(
    "http://127.0.0.1:" + server.address().port + API + mirror,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(sign({ action: "read", sha256 })),
    },
  );
  const bytes = Buffer.from(await read.arrayBuffer());
  assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), sha256);
  const password = crypto
    .privateDecrypt(
      { key: rsa.privateKey, oaepHash: "sha256" },
      Buffer.from(record.wrapped, "base64"),
    )
    .toString();
  const target = path.join(storageDir, "recovery");
  assert.throws(() => restoreInstallation(bytes, "bad-password", target));
  restoreInstallation(bytes, password, target);
  assert.deepEqual(
    inspectDatabase(path.join(target, "constructor.sqlite")),
    record.stats,
  );
  assert.equal(
    fs.readFileSync(path.join(target, "documents", "sample.docx"), "utf8"),
    "document",
  );
  await call(null, mirror, 200, "POST", sign({ action: "verified", sha256 }));
  const final = await call(owner, "/system");
  assert.equal(final.local.createdAt, record.createdAt);
  assert.equal(app.store.get("grade-sheet", "sample").grade, "sample");
});
