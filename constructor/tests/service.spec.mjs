import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../server/index.mjs";
import { question, project } from "../shared/catalog.js";
import {
  exportPackage,
  inspectPackage,
  importPackage,
} from "../server/transfer.mjs";
import { correct } from "./helpers.mjs";
import { cabinetHost, readableOrigin } from "../shared/platform-origin.js";
test("cabinet links keep readable domains and local ports", () => {
  const domain = "https://конструктор.постовит.рф";
  assert.equal(new URL(domain).hostname, cabinetHost);
  assert.equal(readableOrigin(new URL(domain).origin), domain);
  for (const address of ["http://localhost:3210", "http://192.168.10.8:3210", domain + ".example.org"])
    assert.equal(readableOrigin(address), address);
});
async function fixture(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "constructor-test-")),
    app = createApp({ ...options, storageDir: dir });
  t.after(async () => {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const login = await app.service.setup({
      setupCode: app.store.meta("setupSecret"),
      login: "owner",
      name: "Проверочный владелец",
      password: "Test-password-123",
    }),
    user = app.service.authenticate(login.token);
  const p = project("Проверочный тест");
  p.rounds[0].questions = [question()];
  const saved = app.service.createProject(user, { project: p }),
    release = app.service.publish(user, saved.id),
    run = app.service.createRun(user, {
      releaseId: release.id,
      settings: { entryMode: "codes", status: "open" },
    }),
    [participant] = app.service.addParticipants(user, run.id, [
      { fullName: "Участник 001" },
    ]);
  return { ...app, user, project: saved, release, run, participant };
}
test("published release is immutable and old attempt survives author edit", async (t) => {
  const f = await fixture(t);
  const session = f.service.begin(f.run.id, { code: f.participant.code });
  const p = f.service.saveProject(f.user, f.project.id, {
    project: { ...f.project, title: "Новая редакция" },
    expectedRevision: 0,
  });
  assert.equal(p.title, "Новая редакция");
  assert.equal(
    f.service.participantAttempt(session.token, session.attemptId).variant
      .title,
    "Проверочный тест",
  );
  assert.throws(
    () => f.store.put("release", f.release.id, f.user.id, {}),
    /immutable/,
  );
});
test("revision conflict never overwrites author draft", async (t) => {
  const f = await fixture(t);
  f.service.saveProject(f.user, f.project.id, {
    project: { ...f.project, title: "Первый" },
    expectedRevision: 0,
  });
  assert.throws(
    () =>
      f.service.saveProject(f.user, f.project.id, {
        project: { ...f.project, title: "Второй" },
        expectedRevision: 0,
      }),
    (e) => e.status === 409,
  );
  assert.equal(f.store.get("project", f.project.id).title, "Первый");
});
test("invited teachers can use punctuation in a login and a short password", async (t) => {
  const f = await fixture(t);
  const { invitation } = f.service.invite(f.user, {});
  const login = "Я, Учитель №1+!? 🔑";
  const created = await f.service.acceptInvite({
    invitation,
    login,
    password: "7!",
  });
  assert.equal(created.user.login, login.toLowerCase());
  const signedIn = await f.service.login({
    login: "  " + login + " ",
    password: "7!",
  });
  assert.equal(signedIn.user.id, created.user.id);
  assert.equal(f.service.userByLogin(login).id, created.user.id);
  const reserved = f.service.invite(f.user, {}).invitation;
  await assert.rejects(
    () =>
      f.service.acceptInvite({
        invitation: reserved,
        login: f.user.id,
        password: "#",
      }),
    (error) => error.status === 409,
  );
  const server = f.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const owner = await f.service.login({
      login: "owner",
      password: "Test-password-123",
    });
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/constructor/v1/share/project/${f.project.id}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: "constructor_session=" + owner.token,
          "X-CSRF-Token": owner.csrf,
        },
        body: JSON.stringify({ logins: [login] }),
      },
    );
    assert.equal(response.status, 200);
    assert.equal(
      f.service.get(
        f.service.authenticate(signedIn.token),
        "project",
        f.project.id,
      ).title,
      f.project.title,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  await assert.rejects(
    () => f.service.login({ login, password: "7" }),
    (e) => e.status === 401,
  );
  const duplicate = f.service.invite(f.user, {}).invitation;
  await assert.rejects(
    () =>
      f.service.acceptInvite({
        invitation: duplicate,
        login: login.toUpperCase(),
        password: "x",
      }),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () =>
      f.service.acceptInvite({
        invitation: duplicate,
        login: "Я",
        password: "",
      }),
    /пароль/u,
  );
  const single = await f.service.acceptInvite({
    invitation: duplicate,
    login: "Ж",
    password: "ё",
  });
  assert.equal(single.user.login, "ж");
  const user = f.service.authenticate(signedIn.token);
  await f.service.changePassword(user, {
    currentPassword: "7!",
    newPassword: "#",
  });
  assert.equal(f.service.authenticate(signedIn.token), null);
  assert.equal(
    (await f.service.login({ login, password: "#" })).user.id,
    created.user.id,
  );
});

test("foreign teacher cannot enumerate or read someone else project", async (t) => {
  const f = await fixture(t);
  const { invitation } = f.service.invite(f.user, {}),
    login = await f.service.acceptInvite({
      invitation,
      login: "teacher",
      name: "Преподаватель",
      password: "Teacher-pass-123",
    }),
    teacher = f.service.authenticate(login.token);
  assert.equal(f.service.visible(teacher, "project").length, 0);
  assert.throws(
    () => f.service.get(teacher, "project", f.project.id),
    (e) => e.status === 404,
  );
  f.service.share(f.user, "project", f.project.id, [teacher.id]);
  assert.equal(
    f.service.get(teacher, "project", f.project.id).title,
    f.project.title,
  );
  assert.throws(
    () => f.service.get(teacher, "project", f.project.id, true),
    (e) => e.status === 404,
  );
});
test("sign-in cooldown is progressive, isolated by normalized login and reset after success", async (t) => {
  const f = await fixture(t);
  const teacher = await f.service.acceptInvite({
    invitation: f.service.invite(f.user).invitation, login: "colleague", password: "Local-teacher",
  });
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const owner = { login: "owner", password: "Test-password-123" };
  const failure = () => f.service.login({ login: " OWNER ", password: "mistake" });
  for (let i = 0; i < 4; i++) await assert.rejects(failure(), { status: 401 });
  await assert.rejects(failure(), { status: 429, retryAfter: 30 });
  await assert.rejects(f.service.login(owner), { status: 429, retryAfter: 30 });
  assert.equal((await f.service.login({login: "colleague", password: "Local-teacher"})).user.id, teacher.user.id);
  t.mock.timers.tick(30_000);
  await assert.rejects(failure(), { status: 429, retryAfter: 60 });
  t.mock.timers.tick(60_000);
  assert.equal((await f.service.login(owner)).user.id, f.user.id);
  await assert.rejects(failure(), { status: 401 });
  assert.equal(f.service.security(f.user).events.filter((e) => e.action === "login.paused").length, 2);
});
test("session security is private, requires CSRF and closes only other sessions of the same user", async (t) => {
  const assetRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cabinet-page-"));
  t.after(() => fs.rmSync(assetRoot, {recursive: true, force: true}));
  fs.writeFileSync(path.join(assetRoot, "index.html"), "<!doctype html><title>Cabinet</title>");
  const f = await fixture(t, { assetRoot });
  const owner = await f.service.login({login: "owner", password: "Test-password-123"});
  const other = await f.service.login({login: "owner", password: "Test-password-123"});
  const teacher = await f.service.acceptInvite({
    invitation: f.service.invite(f.user).invitation, login: "colleague", password: "Local-teacher",
  });
  const server = f.app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const url = base + "/api/constructor/v1/me/";
  const cookie = { Cookie: "constructor_session=" + owner.token };
  const csrf = { ...cookie, "X-CSRF-Token": owner.csrf };
  assert.equal((await fetch(url + "security")).status, 401);
  const state = (await (await fetch(url + "security", { headers: cookie })).json()).data;
  assert.equal(state.otherSessions, 2);
  assert.deepEqual(Object.keys(state.events[0]).sort(), ["action", "time"]);
  const close = (headers) => fetch(url + "logout-others", { method: "POST", headers });
  assert.equal((await close(cookie)).status, 403);
  assert.equal((await close({ ...csrf, Origin: "https://other.invalid" })).status, 403);
  assert.ok(f.service.authenticate(other.token));
  const result = (await (await close(csrf)).json()).data;
  assert.equal(result.otherSessions, 0);
  assert.equal(result.events[0].action, "sessions.closed");
  assert.equal(f.service.authenticate(other.token), null);
  assert.ok(f.service.authenticate(owner.token));
  assert.ok(f.service.authenticate(teacher.token));
  const page = await fetch(base + "/constructor/");
  assert.equal(page.status, 200);
  assert.equal((await page.text()).includes("<title>Cabinet</title>"), true);
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const invitation = await fetch(base + "/constructor/i/" + f.service.invite(f.user).invitation);
  assert.equal(invitation.status, 200);
  assert.equal(invitation.headers.get("referrer-policy"), "no-referrer");
  assert.equal(invitation.headers.get("cache-control"), "no-store");
});
test("shared invitation counts only successful teachers and serializes the last place", async (t) => {
  const { service, user, store } = await fixture(t);
  for (const maxUses of [0, -1, 9, 10.1, 21, "20", null]) {
    assert.throws(() => service.invite(user, { maxUses }), { status: 400 });
  }
  const { invitation, expiresAt } = service.invite(user, {
    name: "Не переносить в кабинеты",
    maxUses: 10,
    permissions: { publish: false, inviteTeachers: true },
  });
  const apply = (i, name = "Проверочная  Мария Сергеевна", login = "member-" + i) =>
    service.acceptInvite({ invitation, login, name, password: "Test-group-" + i });
  await assert.rejects(apply(1, " "), { status: 400 });
  await assert.rejects(apply(1, "Мария"), { status: 400 });
  await assert.rejects(apply(1, "Автор Теста", "owner"), { status: 409 });
  assert.deepEqual(service.invitationInfo(invitation), {
    name: "", remaining: 10, maxUses: 10, expiresAt,
  });
  const first = await apply(1);
  assert.equal(first.user.name, "Проверочная Мария Сергеевна");
  assert.equal(first.user.role, "teacher");
  assert.equal(first.user.permissions.publish, false);
  assert.notEqual(first.user.permissions.inviteTeachers, true);
  for (let i = 2; i < 10; i++) await apply(i, "Педагог Имя-" + i);
  assert.equal(service.invitationInfo(invitation).remaining, 1);
  assert.equal(service.activeGroups(user)[0].used, 9);
  const results = await Promise.allSettled([apply(10), apply(11)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 410);
  assert.equal(store.db.prepare("SELECT count(*) AS n FROM users").get().n, 11);
  assert.throws(() => service.invitationInfo(invitation), { status: 410 });
  await assert.rejects(apply(12), { status: 410 });
  assert.deepEqual(service.activeGroups(user), []);
});
test("issuer can close the group without affecting earlier users or legacy links", async (t) => {
  const { service, user, store } = await fixture(t);
  const { invitation } = service.invite(user, { maxUses: 20 });
  const first = await service.acceptInvite({
    invitation, name: "Примерова Анна", login: "first", password: "Test-first-1",
  });
  const [group] = service.activeGroups(user);
  assert.equal(group.maxUses, 20);
  assert.deepEqual(service.activeGroups(first.user), []);
  assert.throws(() => service.closeGroup(first.user, group.id), { status: 404 });
  const pending = service.acceptInvite({
    invitation, name: "Примеров Иван", login: "second", password: "Test-second-2",
  });
  service.closeGroup(user, group.id);
  await assert.rejects(pending, { status: 410 });
  assert.equal(service.authenticate(first.token).id, first.user.id);
  const single = service.invite(user, { name: "Педагог" });
  store.db.prepare("UPDATE invitations SET data=? WHERE used=0").run(JSON.stringify({ name: "Педагог" }));
  assert.equal(service.invitationInfo(single.invitation).remaining, 1);
  const created = await service.acceptInvite({
    invitation: single.invitation, login: "single", password: "Individual-123",
  });
  assert.equal(created.user.name, "Педагог");
  assert.throws(() => service.invitationInfo(single.invitation), { status: 410 });
});
test("the owner can delegate only teacher invitation creation to an existing account", async (t) => {
  const f = await fixture(t);
  const owner = await f.service.login({
    login: "owner",
    password: "Test-password-123",
  });
  const teacherPassword = "Test-teacher-invitations-24";
  const { invitation } = f.service.invite(f.user, {
    permissions: { publish: false },
  });
  const teacher = await f.service.acceptInvite({
    invitation,
    login: "test-inviter",
    password: teacherPassword,
  });
  const server = f.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/constructor/v1`;
  const call = (session, endpoint, method = "GET", body) =>
    fetch(base + endpoint, {
      method,
      headers: {
        Cookie: "constructor_session=" + session.token,
        "X-CSRF-Token": session.csrf,
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
  const userPath = "/users/" + teacher.user.id;
  const access = userPath + "/invitation-access";
  try {
    assert.equal((await call(teacher, "/invitations", "POST", {})).status, 403);
    assert.equal(
      (await call(teacher, access, "PUT", { enabled: true })).status,
      403,
    );
    f.service.updateUser(f.user, teacher.user.id, {
      permissions: { publish: false, inviteTeachers: true },
    });
    assert.notEqual(
      f.store.user(teacher.user.id).permissions.inviteTeachers,
      true,
    );
    const currentTeacher = await f.service.login({
      login: teacher.user.login,
      password: teacherPassword,
    });
    assert.equal(
      (await call(owner, access, "PUT", { enabled: "true" })).status,
      400,
    );
    assert.equal(
      (await call(owner, access, "PUT", { enabled: true })).status,
      200,
    );
    const ownSession = await (await call(currentTeacher, "/me")).json();
    assert.equal(ownSession.data.user.permissions.inviteTeachers, true);
    assert.equal(ownSession.data.user.permissions.publish, false);
    assert.equal((await call(currentTeacher, "/users")).status, 403);
    assert.equal(
      (await call(currentTeacher, access, "PUT", { enabled: false })).status,
      403,
    );

    const issued = await call(currentTeacher, "/invitations", "POST", {
      name: "Проверочный приглашённый",
      role: "owner",
      permissions: { publish: true, inviteTeachers: true },
    });
    assert.equal(issued.status, 200);
    const short = (await issued.json()).data;
    assert.match(short.invitation, /^[\w-]{22}$/u);
    const recipient = await f.service.acceptInvite({
      invitation: short.invitation,
      login: "test-recipient",
      password: teacherPassword,
    });
    assert.equal(recipient.user.role, "teacher");
    assert.equal(recipient.user.permissions.publish, false);
    assert.notEqual(recipient.user.permissions.inviteTeachers, true);
    assert.equal(
      (await call(recipient, "/invitations", "POST", {})).status,
      403,
    );

    const pendingGroup = (await (await call(currentTeacher, "/invitations", "POST", { maxUses: 12 })).json()).data;
    assert.equal(f.service.invitationInfo(pendingGroup.invitation).remaining, 12);
    assert.equal(
      (await call(owner, access, "PUT", { enabled: false })).status,
      200,
    );
    assert.throws(() => f.service.invitationInfo(pendingGroup.invitation), { status: 410 });
    assert.ok(f.service.authenticate(recipient.token));
    assert.equal(
      (await call(currentTeacher, "/invitations", "POST", {})).status,
      403,
    );
    assert.equal((await call(currentTeacher, "/me")).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
test("save acknowledgement, retries, conflict and foreign token", async (t) => {
  const f = await fixture(t),
    s = f.service.begin(f.run.id, { code: f.participant.code });
  const a = f.service.participantAttempt(s.token, s.attemptId),
    q = a.variant.rounds[0].questions[0];
  const body = {
    answer: correct(q),
    expectedRevision: 0,
    idempotencyKey: "save-test-123",
  };
  const receipt = f.service.saveAnswer(a, q.id, body);
  assert.equal(receipt.revision, 1);
  assert.deepEqual(f.service.saveAnswer(a, q.id, body), receipt);
  assert.throws(
    () =>
      f.service.saveAnswer(a, q.id, {
        ...body,
        idempotencyKey: "new-save-123",
      }),
    (e) => e.code === "answer_conflict",
  );
  assert.throws(
    () => f.service.participantAttempt("foreign", a.id),
    (e) => e.status === 401,
  );
  const done = f.service.finishRound(f.store.get("attempt", a.id));
  assert.equal(done.status, "completed");
  assert.equal(done.summary, undefined);
  assert.equal(f.service.results(f.user, f.run.id)[0].summary.score, 2);
});
test("repeated start returns active attempt and max attempts stays enforced", async (t) => {
  const f = await fixture(t),
    a = f.service.begin(f.run.id, { code: f.participant.code }),
    b = f.service.begin(f.run.id, { code: f.participant.code });
  assert.equal(a.attemptId, b.attemptId);
  const x = f.service.participantAttempt(a.token, a.attemptId);
  f.service.saveAnswer(x, x.variant.rounds[0].questions[0].id, {
    answer: "o1",
    idempotencyKey: "finish-test",
    expectedRevision: 0,
  });
  f.service.finishRound(f.store.get("attempt", x.id));
  assert.throws(
    () => f.service.begin(f.run.id, { code: f.participant.code }),
    (e) => e.status === 409,
  );
});
test("encrypted material transfer verifies password, preview and repeated import", async (t) => {
  const f = await fixture(t);
  const bytes = exportPackage(f.service, f.user, {
    kind: "materials",
    projectId: f.project.id,
    password: "Package-pass-123",
  });
  assert.ok(!bytes.toString().includes("Проверочный тест"));
  assert.throws(() => inspectPackage(f.service, f.user, bytes, "wrong"));
  const preview = inspectPackage(f.service, f.user, bytes, "Package-pass-123");
  assert.equal(preview.preview.kind, "materials");
  assert.throws(() =>
    importPackage(f.service, f.user, bytes, "Package-pass-123", "changed"),
  );
  const result = importPackage(
    f.service,
    f.user,
    bytes,
    "Package-pass-123",
    preview.packageHash,
  );
  assert.ok(result.imported > 0);
  assert.equal(
    importPackage(
      f.service,
      f.user,
      bytes,
      "Package-pass-123",
      preview.packageHash,
    ).duplicate,
    true,
  );
  assert.equal(f.store.get("project", f.project.id).title, "Проверочный тест");
});
test("HTTP: authentication, CSRF, public start and private media boundaries", async (t) => {
  const f = await fixture(t);
  const server = f.app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/constructor/v1`;
  assert.equal((await fetch(base + "/projects")).status, 401);
  const login = await fetch(base + "/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ login: "owner", password: "Test-password-123" }),
  });
  const cookie = login.headers.get("set-cookie").split(";")[0],
    data = (await login.json()).data;
  assert.equal(
    (
      await fetch(base + "/projects", {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  const create = await fetch(base + "/projects", {
    method: "POST",
    headers: {
      Cookie: cookie,
      "X-CSRF-Token": data.csrf,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: "Создан через HTTP" }),
  });
  assert.equal(create.status, 200);
  assert.equal((await fetch(base + "/media/media_unknown")).status, 404);
});
