import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp, API } from "../server/index.mjs";
import {
  historyKind,
  historyMarker,
  openAssistantHistory,
  removeMigratedHistory,
} from "../shared/assistant-history.mjs";

test("chat decisions stay private and proposed edits apply once to the reviewed revision", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "constructor-chat-"));
  const workerToken = randomBytes(32).toString("base64url");
  const instance = createApp({
    storageDir: dir,
    assistantWorkerToken: workerToken,
  });
  const server = instance.app.listen(0, "127.0.0.1");
  const file = path.join(dir, "iru", "assistant-history.sqlite");
  let localHistory = openAssistantHistory(file);
  const bridge = new AbortController();
  let syncing;
  t.after(async () => {
    bridge.abort();
    await syncing;
    await new Promise((resolve) => server.close(resolve));
    localHistory.close();
    await instance.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}${API}`;
  const owner = await instance.service.setup({
    setupCode: instance.store.meta("setupSecret"),
    login: "chat-owner",
    name: "Проверочный владелец",
    password: "Disposable-owner-1",
  });
  const user = instance.service.authenticate(owner.token);
  const { invitation } = instance.service.invite(user, {
    name: "Преподаватель",
  });
  const reader = await instance.service.acceptInvite({
    invitation,
    login: "other-teacher",
    password: "Disposable-teacher-1",
  });
  const project = instance.service.createProject(user, {
    title: "Исходная работа",
  });
  const worker = "/assistant/worker";
  const chats = "/assistant/chats";
  const old = instance.store.put(historyKind, "chat_previous", user.id, {
    title: "Прежний чат",
    messages: [{ id: "old-turn-001", role: "user", text: "Контроль переноса" }],
    pendingId: null,
    proposal: null,
    target: null,
  });

  async function pump() {
    const endpoint = async (suffix, body) => {
      const response = await fetch(base + worker + "/history/" + suffix, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + workerToken,
        },
        body: JSON.stringify({ identity: localHistory.identity, ...body }),
        signal: bridge.signal,
      });
      assert.equal(response.status, 200);
      return (await response.json()).data;
    };
    try {
      while (!bridge.signal.aborted) {
        const { job } = await endpoint("claim", {});
        if (!job) continue;
        let value;
        let error;
        try {
          value = localHistory.perform(job);
        } catch (cause) {
          error = cause.historyCode || "local_failure";
        }
        await endpoint("complete", {
          id: job.id,
          lease: job.lease,
          value,
          error,
        });
      }
    } catch (error) {
      if (!bridge.signal.aborted) throw error;
    }
  }

  async function call(route, body, login = owner, status = 200) {
    const response = await fetch(base + route, {
      method: body === undefined ? "GET" : "POST",
      headers: login
        ? {
            "Content-Type": "application/json",
            Cookie: "constructor_session=" + login.token,
            "X-CSRF-Token": login.csrf,
          }
        : {
            "Content-Type": "application/json",
            Authorization: "Bearer " + workerToken,
          },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.status, status, payload.error);
    return payload.data;
  }

  await call(worker + "/claim", { ready: true, supportsWork: true }, null);
  const action = { instruction: "Переименуй работу", projectId: project.id };
  await call(chats + "/message", action, owner, 503);
  const heartbeat = { ready: true, supportsWork: true, supportsChat: true };
  await call(worker + "/claim", heartbeat, null);
  await call(chats, undefined, owner, 503);
  syncing = pump();
  for (
    let attempt = 0;
    !(await call("/assistant/status")).historyOnline;
    attempt++
  ) {
    assert.ok(attempt < 70, "history migration did not finish");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const migrated = await call(chats + "/" + old.id);
  assert.deepEqual(migrated.messages, old.messages);
  await call(chats + "/" + old.id, undefined, reader, 404);
  assert.deepEqual(removeMigratedHistory(instance.store.db), {
    migrated: 1,
    remaining: 0,
  });
  assert.equal(JSON.parse(instance.store.meta(historyMarker)).cleaned, true);

  const initial = await call(chats + "/message", action, owner, 202);
  const route = chats + "/" + initial.id;
  assert.deepEqual(await call(chats, undefined, reader), []);
  await call(route, undefined, reader, 404);

  async function propose(title) {
    const { job } = await call(worker + "/claim", heartbeat, null);
    assert.equal(job.input.kind, "chat");
    assert.equal(job.input.currentProjectId, project.id);
    await call(
      worker + "/complete",
      {
        id: job.id,
        lease: job.lease,
        decision: {
          action: "update",
          projectId: project.id,
          edits: [
            {
              scope: "project",
              field: "title",
              value: title,
              roundId: "",
              questionId: "",
            },
          ],
        },
      },
      null,
    );
    return (await call(route)).proposal;
  }
  const proposal = await propose("Учебная работа по химии");
  assert.equal(proposal.changes[0].previous, "Исходная работа");
  assert.equal(
    instance.store.get("project", project.id).title,
    "Исходная работа",
  );
  const applied = await call(route + "/apply/" + proposal.id, {});
  assert.equal(
    applied.messages.at(-1).projects[0].title,
    "Учебная работа по химии",
  );
  await call(route + "/apply/" + proposal.id, {});
  assert.equal(instance.store.get("project", project.id).revision, 1);

  await call(route + "/message", action, owner, 202);
  const stale = await propose("Старый предпросмотр");
  const draft = instance.store.get("project", project.id);
  instance.service.saveProject(user, project.id, {
    project: { ...draft, title: "Сохранено в редакторе" },
    expectedRevision: draft.revision,
  });
  await call(route + "/apply/" + stale.id, {}, owner, 409);
  assert.equal(
    instance.store.get("project", project.id).title,
    "Сохранено в редакторе",
  );
  assert.deepEqual(instance.store.list(historyKind), []);
  const rulesResponse = await fetch(base + chats + "/settings", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Cookie: "constructor_session=" + owner.token,
      "X-CSRF-Token": owner.csrf,
    },
    body: JSON.stringify({ rules: "Краткие задания для первого курса." }),
  });
  assert.equal(rulesResponse.status, 200);
  assert.deepEqual(await call(chats + "/settings", undefined, reader), {
    rules: "",
  });
  const documentThread = await call(
    chats + "/message",
    {
      instruction: "Подготовь HTML-документ по теме дробей.",
    },
    owner,
    202,
  );
  const documentRoute = chats + "/" + documentThread.id;
  const documentJob = (await call(worker + "/claim", heartbeat, null)).job;
  assert.equal(
    documentJob.input.teacherRules,
    "Краткие задания для первого курса.",
  );
  await call(
    worker + "/complete",
    {
      id: documentJob.id,
      lease: documentJob.lease,
      decision: {
        action: "artifact",
        artifact: {
          format: "html",
          title: "Дроби",
          summary: "Памятка",
          sections: [
            {
              heading: "Сложение",
              paragraphs: ["Сначала найдите общий знаменатель."],
              bullets: [],
            },
          ],
        },
      },
    },
    null,
  );
  const documentTurn = (await call(documentRoute)).messages.at(-1);
  assert.deepEqual(documentTurn.artifact, { format: "html", title: "Дроби" });
  const downloadRoute =
    documentRoute + "/turns/" + documentTurn.id + "/document";
  await call(downloadRoute, undefined, reader, 404);
  const exported = await fetch(base + downloadRoute, {
    headers: { Cookie: "constructor_session=" + owner.token },
  });
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /attachment/u);
  assert.match(await exported.text(), /общий знаменатель/u);

  const imageThread = await call(
    chats + "/message",
    {
      instruction: "Нарисуй учебную иллюстрацию вулкана.",
    },
    owner,
    202,
  );
  const imageRoute = chats + "/" + imageThread.id;
  const imageJob = (await call(worker + "/claim", heartbeat, null)).job;
  assert.deepEqual(imageJob.input.imageScope, {
    owner: user.id,
    thread: imageThread.id,
  });
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+uHNEAAAAASUVORK5CYII=",
    "base64",
  );
  localHistory.storePicture(user.id, imageThread.id, imageJob.id, png);
  await call(
    worker + "/complete",
    {
      id: imageJob.id,
      lease: imageJob.lease,
      decision: { action: "image", pictureId: imageJob.id },
    },
    null,
  );
  const imageTurn = (await call(imageRoute)).messages.at(-1);
  const imageFileRoute = imageRoute + "/turns/" + imageTurn.id + "/image";
  await call(imageFileRoute, undefined, reader, 404);
  const image = await fetch(base + imageFileRoute, {
    headers: { Cookie: "constructor_session=" + owner.token },
  });
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  const deleted = await fetch(base + imageRoute, {
    method: "DELETE",
    headers: {
      Cookie: "constructor_session=" + owner.token,
      "X-CSRF-Token": owner.csrf,
    },
  });
  assert.equal(deleted.status, 200);
  assert.equal(
    localHistory.perform({
      operation: "picture_get",
      value: { owner: user.id, thread: imageThread.id, id: imageJob.id },
    }),
    null,
  );
  bridge.abort();
  await syncing;
  const device = localHistory.identity;
  localHistory.close();
  localHistory = openAssistantHistory(file);
  assert.equal(localHistory.identity, device);
  const reopened = localHistory.perform({
    operation: "get",
    value: { owner: user.id, id: initial.id },
  });
  assert.match(reopened.data, /Учебная работа по химии/u);
  assert.equal(
    localHistory.perform({
      operation: "get",
      value: { owner: reader.user.id, id: initial.id },
    }),
    null,
  );
});
