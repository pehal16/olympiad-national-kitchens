import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createApp, API } from "../server/index.mjs";

test("teachers request access by full name and only the owner can create an account", async (t) => {
  const storageDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "teacher-application-"),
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

  const base = "/registration";
  const apply = (name, status = 201, password = "personal") =>
    call(null, base, status, "POST", {
      name,
      password,
      confirmed: true,
      role: "owner",
      permissions: { inviteTeachers: true },
    });
  const decide = (actor, key, action = "approve", status = 200) =>
    call(actor, base + "/" + key, status, "POST", { action });
  const login = (name, status, password = "personal") =>
    call(null, "/login", status, "POST", { login: name, password });
  const url = "http://127.0.0.1:" + server.address().port + API + base;
  const name = "Примерова Анна-Мария Петровна";
  for (const confirmed of [undefined, false, "true", 1])
    await call(null, base, 400, "POST", { name, password: "test", confirmed });
  await apply("пусто", 400);
  await apply(name, 400, "");
  assert.equal(
    (
      await fetch(url, {
        method: "POST",
        headers: {
          Origin: "https://foreign.example",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name, password: "test" }),
      })
    ).status,
    403,
  );
  assert.deepEqual(await apply("  Примерова   Анна-Мария   Петровна "), {
    name,
  });
  assert.equal(app.service.userByLogin(name), null);
  await apply(name.toUpperCase(), 409, "replacement");
  await login(name, 401, "replacement");
  await login(name, 403);
  await call(null, base, 401);
  await call(a, base, 403);
  await call(b, base + "/count", 403);
  assert.deepEqual(await call(owner, base + "/count"), { count: 1 });
  const [row] = await call(owner, base);
  assert.equal(row.name, name);
  assert.equal(row.sameName, false);
  assert.equal(row.confirmed, true);
  assert.deepEqual(Object.keys(row).sort(), [
    "confirmed",
    "id",
    "name",
    "sameName",
    "submitted",
  ]);
  assert.notEqual(
    app.service.registration.pending(name.toLowerCase()).password,
    "personal",
  );
  await decide(a, row.id, "approve", 403);
  await decide({ ...owner, csrf: "" }, row.id, "approve", 403);
  await decide(owner, row.id, "bad", 400);
  assert.deepEqual(await decide(owner, row.id), { approved: true });
  assert.deepEqual(await call(owner, base), []);
  await decide(owner, row.id, "approve", 409);
  await apply(name, 409, "replacement");
  const { user } = await login(name.toUpperCase().replace(" ", "   "), 200);
  assert.equal(user.role, "teacher");
  assert.equal(user.name, name);
  assert.equal(user.permissions.conduct, true);
  assert.ok(
    !user.permissions.resetTeachers && !user.permissions.inviteTeachers,
  );
  assert.ok(!user.password);
  await login(name, 401, "replacement");
  await call(null, "/password-recovery/request", 200, "POST", { login: name });
  const second = "Тестовый Педагог";
  await apply(second);
  const [duplicate] = await call(owner, base);
  assert.equal(duplicate.sameName, true);
  assert.deepEqual(await decide(owner, duplicate.id, "reject"), {
    approved: false,
  });
  await login(second, 401);
  await apply(second);
  const [pending] = await call(owner, base);
  await invite(second);
  await decide(owner, pending.id, "approve", 409);
  await login(second, 200, "private-test");
  await decide(owner, pending.id, "reject");
  assert.deepEqual(await call(owner, base + "/count"), { count: 0 });
  const long = "Примерова " + "Мария".repeat(12) + " Петровна";
  await apply(long);
  await decide(owner, (await call(owner, base))[0].id);
  await login(long.replace(" ", "   "), 200);
  const legacy = await invite("Тестовый   Педагог");
  assert.equal(
    (await login("Тестовый   Педагог", 200, "private-test")).user.id,
    legacy.user.id,
  );
  assert.notEqual(
    (await login(second, 200, "private-test")).user.id,
    legacy.user.id,
  );
});
