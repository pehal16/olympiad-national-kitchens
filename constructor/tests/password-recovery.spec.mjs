import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createApp, API } from "../server/index.mjs";

test("password recovery requires a verified approver and a single use secret", async (t) => {
  const storageDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "teacher-recovery-"),
  );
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

  const base = "/password-recovery";
  const access = (actor, target, enabled, status = 200) =>
    call(actor, base + "/access", status, "PUT", {
      userId: target.user.id,
      enabled,
    });
  const manage = (actor, target, action, ticket, status = 200) =>
    call(actor, base + "/manage", status, "POST", {
      userId: target.user.id,
      action,
      ticket,
    });
  const ask = (login) => call(null, base + "/request", 200, "POST", { login });
  const check = (secret, status = 200, login = "author") =>
    call(null, base + "/check", status, "POST", { secret, login });
  const finish = (secret, status = 200) =>
    call(null, base + "/complete", status, "POST", {
      secret,
      login: "author",
      newPassword: "updated",
    });
  await call(null, base, 401);
  await call(b, base, 403);
  await access(b, b, true, 403);
  await access(owner, owner, true, 400);
  await manage(a, b, "link", null, 403);
  await access(owner, b, true);
  await manage(b, owner, "link", null, 403);
  await manage(b, b, "link", null, 403);
  const c = await invite("other");
  await access(owner, c, true);
  await manage(b, c, "link", null, 403);
  const missing = await ask("nosuchuser"),
    ownerRequest = await ask("OWNER");
  const pending = await ask("Author");
  assert.deepEqual(Object.keys(missing), Object.keys(pending));
  await check(ownerRequest.secret, 400, "owner");
  const list = await call(b, base);
  assert.equal(list.requests.length, 1);
  assert.equal(list.requests[0].ticket, pending.ticket);
  assert.equal(JSON.stringify(list).includes(pending.secret), false);
  assert.equal(list.teachers.length, 1);
  await check(pending.secret, 400);
  await finish(pending.secret, 400);
  const later = await ask("author");
  await manage(b, a, "approve", pending.ticket);
  await check(later.secret, 400);
  await check(pending.secret, 400, "reader");
  await check(pending.secret);
  await manage(b, a, "revoke", pending.ticket);
  await check(pending.secret, 400);
  const first = await manage(b, a, "link");
  const second = await manage(b, a, "link");
  await check(first.secret, 400);
  await check(second.secret);
  await access(owner, b, false);
  await check(second.secret, 400);
  await call(b, base, 403);
  const expired = await manage(owner, a, "link");
  app.store.db.prepare("UPDATE password_recovery SET expires=0").run();
  await check(expired.secret, 400);
  const { secret } = await manage(owner, a, "link");
  assert.ok(
    !JSON.stringify(
      app.store.db.prepare("SELECT * FROM password_recovery").all(),
    ).includes(secret),
  );
  await check(secret);
  const session = await app.service.login({
    login: "author",
    password: "private-test",
  });
  const results = await Promise.all(
    [0, 1].map(() =>
      fetch(
        "http://127.0.0.1:" + server.address().port + API + base + "/complete",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            login: "author",
            secret,
            newPassword: "updated",
          }),
        },
      ),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  await finish(secret, 400);
  assert.equal((await call(a, "/session")).user, null);
  assert.equal((await call(session, "/session")).user, null);
  await call(session, "/shared-sheets", 401);
  const fresh = await app.service.login({
    login: "author",
    password: "updated",
  });
  const next = await manage(owner, a, "link");
  await call(fresh, "/password", 200, "POST", {
    currentPassword: "updated",
    newPassword: "again",
  });
  await check(next.secret, 400);
  const disabled = await manage(owner, a, "link");
  app.service.updateUser(owner.user, a.user.id, { active: false });
  app.service.updateUser(owner.user, a.user.id, { active: true });
  await check(disabled.secret, 400);
  const audit = JSON.stringify(
    app.store.db.prepare("SELECT * FROM audit").all(),
  );
  assert.ok(!audit.includes(secret) && !audit.includes(pending.secret));
});
