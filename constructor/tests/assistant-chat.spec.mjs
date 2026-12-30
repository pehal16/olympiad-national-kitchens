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
import { continueWork } from "../shared/assistant-work.mjs";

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

  async function call(
    route,
    body,
    login = owner,
    status = 200,
    method = body === undefined ? "GET" : "POST",
  ) {
    const multipart = body instanceof FormData;
    const response = await fetch(base + route, {
      method,
      headers: login
        ? {
            ...(multipart ? {} : { "Content-Type": "application/json" }),
            Cookie: "constructor_session=" + login.token,
            "X-CSRF-Token": login.csrf,
          }
        : {
            "Content-Type": "application/json",
            Authorization: "Bearer " + workerToken,
          },
      body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    assert.equal(response.status, status, payload.error);
    return payload.data;
  }

  function download(route, login = owner) {
    return fetch(base + route, {
      headers: { Cookie: "constructor_session=" + login.token },
    });
  }

  await call(worker + "/claim", { ready: true, supportsWork: true }, null);
  const action = { instruction: "Переименуй работу", projectId: project.id };
  await call(chats + "/message", action, owner, 503);
  const heartbeat = {
    ready: true,
    supportsWork: true,
    supportsChat: true,
    supportsImages: true,
  };
  await call(worker + "/claim", heartbeat, null);
  const paidWorker = { ...heartbeat, chatReady: true, openaiModel: "gpt-6-luna" };
  await call(worker + "/pulse", paidWorker, null);
  assert.equal((await call("/assistant/status")).openaiModel, null, "history offline");
  const standby = "/assistant/standby";
  const hours = { mode: "help", message: "Сколько часов по ОП.11 у 1-ПКД-23?" };
  assert.equal((await call("/assistant/status", undefined, reader)).standby, "help");
  const plan = await call(standby, hours, reader);
  assert.match(plan.text, /36 ч\. \(18 пар\)/u);
  assert.match((await call(standby, { mode: "help", message: "А за первый семестр?",
    previous: { planQuery: plan.planQuery } }, reader)).text, /ОП\.11/u);
  const help = await call(standby, { mode: "help", message: "Как заполнить семестровую ведомость из готовых?" }, reader);
  assert.equal(help.navigate, "semester-sheets");
  assert.match(help.text, /Перенести оценки/u);
  await call(standby, { ...hours, mode: "openai" }, reader, 403);
  await call(standby, { ...hours, files: [] }, reader, 400);
  assert.match((await call(standby, {mode: "help", message:"Сгенерируй фото леса"}, reader)).text, /компьютер колледжа/u);
  await call(worker + "/pulse", heartbeat, null);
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
  await call(standby, hours, reader, 409);
  assert.equal((await call("/assistant/status")).standby, null);
  const migrated = await call(chats + "/" + old.id);
  assert.deepEqual(migrated.messages, old.messages);
  await call(chats + "/" + old.id, undefined, reader, 404);
  assert.deepEqual(removeMigratedHistory(instance.store.db), {
    migrated: 1,
    remaining: 0,
  });
  assert.equal(JSON.parse(instance.store.meta(historyMarker)).cleaned, true);

  const search = new FormData();
  search.set("instruction", "Найди сведения о миссии Europa Clipper.");
  search.set("projectId", "");
  search.set("effort", "maximum");
  search.set("webSearch", "true");
  assert.equal((await call("/assistant/status")).qwenOnline, false);
  const searchThread = await call(chats + "/message", search, owner, 202);
  await call(worker + "/pulse", { ...heartbeat, qwenReady: true }, null);
  assert.equal((await call("/assistant/status")).qwenOnline, true);
  const { job: searchJob } = await call(
    worker + "/claim",
    { ...heartbeat, ready: false, chatReady: true, supportsImages: false },
    null,
  );
  assert.equal(searchJob.input.effort, "maximum");
  assert.equal(searchJob.input.webSearch, true);
  await call(worker + "/web-search", { id: searchJob.id, lease: "wrong" }, null, 409);
  await call(worker + "/complete", {
    id: searchJob.id, lease: searchJob.lease, decision: { action: "evidence" },
  }, null);
  await call(chats + "/" + searchThread.id, {}, owner, 200, "DELETE");

  const jsonSearch = await call(chats + "/message", {
    instruction: "Проверь открытый источник.", webSearch: true,
  }, owner, 202);
  const { job: jsonSearchJob } = await call(worker + "/claim", heartbeat, null);
  assert.equal(jsonSearchJob.input.webSearch, true);
  await call(worker + "/complete", {
    id: jsonSearchJob.id, lease: jsonSearchJob.lease, decision: { action: "evidence" },
  }, null);
  await call(chats + "/" + jsonSearch.id, {}, owner, 200, "DELETE");

  const offlineQuestion = "Объясни, откуда берутся облака.";
  const offlineThread = await call(chats + "/message", { instruction: offlineQuestion, webSearch: false }, owner, 202);
  const { job: offlineJob } = await call(worker + "/claim", heartbeat, null);
  assert.equal(offlineJob.input.webSearch, undefined);
  await call(worker + "/complete", {
    id: offlineJob.id, lease: offlineJob.lease, decision: { action: "unavailable" },
  }, null);
  const offlineRoute = chats + "/" + offlineThread.id;
  const offlineReply = (await call(offlineRoute)).messages.at(-1);
  assert.equal(offlineReply.retry, offlineQuestion);
  assert.match(offlineReply.text, /Локальные модели/);
  await call(offlineRoute, {}, owner, 200, "DELETE");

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
  const originalRules = "Краткие задания для первого курса.";
  await call(chats + "/settings", { rules: originalRules }, owner, 200, "PUT");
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
  assert.equal(documentJob.input.teacherRules, originalRules);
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
  const exported = await download(downloadRoute);
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get("content-disposition"), /attachment/u);
  assert.match(await exported.text(), /общий знаменатель/u);

  const feedbackRoute =
    documentRoute + "/turns/" + documentTurn.id + "/feedback";
  const example = {
    choice: "example",
    note: "Удачный приём — объяснить дробь на примере разметки линейки.",
  };
  await call(feedbackRoute, example, reader, 404, "PUT");
  await call(feedbackRoute, example, owner, 200, "PUT");
  assert.deepEqual(
    (await call(documentRoute)).messages.at(-1).feedback,
    example,
  );
  assert.deepEqual(await call(chats + "/settings"), { rules: originalRules });
  const rule = { choice: "rule", note: "Всегда указывай единицы измерения." };
  const earlierTurn = (await call(route)).messages.at(-1);
  const ruleRoute = route + "/turns/" + earlierTurn.id + "/feedback";
  await call(ruleRoute, rule, owner, 200, "PUT");
  await call(ruleRoute, rule, owner, 200, "PUT");
  const updatedRules = originalRules + "\n" + rule.note;
  assert.deepEqual(await call(chats + "/settings"), { rules: updatedRules });
  assert.deepEqual(await call(chats + "/settings", undefined, reader), {
    rules: "",
  });

  const pngs = [
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOYyicJAAH4AL2AoqraAAAAAElFTkSuQmCC",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPgl+wGAADuALTjfVSnAAAAAElFTkSuQmCC",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQ9jYHAAE6AKayMjBwAAAAAElFTkSuQmCC",
  ].map((encoded) => Buffer.from(encoded, "base64"));

  const illustratedRequest = {
    instruction: "Сделай HTML-памятку о вулканах со встроенной иллюстрацией.",
  };
  await call(documentRoute + "/message", illustratedRequest, owner, 202);
  const illustratedJob = (await call(worker + "/claim", heartbeat, null)).job;
  assert.equal(illustratedJob.input.teacherRules, updatedRules);
  await call(
    worker + "/complete",
    {
      id: illustratedJob.id,
      lease: illustratedJob.lease,
      decision: {
        action: "artifact",
        intent: { action: "artifact", format: "html", includeImage: true },
        reason: "offline",
        retry: illustratedRequest.instruction,
        artifact: {
          format: "html",
          title: "Вулканы",
          summary: "Памятка по географии",
          sections: [
            {
              heading: "Строение",
              paragraphs: ["Жерло соединяет кратер с магматическим очагом."],
              bullets: [],
            },
          ],
        },
      },
    },
    null,
  );
  const illustratedTurn = (await call(documentRoute)).messages.at(-1);
  assert.equal(illustratedTurn.retry, illustratedRequest.instruction);
  assert.equal(illustratedTurn.illustrationId, undefined);
  assert.match(illustratedTurn.text, /недоступен/u);
  const turnRoute = documentRoute + "/turns/" + illustratedTurn.id;
  const firstVersion = await (await download(turnRoute + "/document")).text();
  assert.match(firstVersion, /Жерло соединяет кратер/u);
  assert.doesNotMatch(firstVersion, /data:image\/png;base64/u);

  const retryRoute = turnRoute + "/retry-image";
  await call(retryRoute, illustratedRequest, reader, 404);
  await call(retryRoute, { instruction: "Нарисуй дерево." }, owner, 404);
  await call(retryRoute, illustratedRequest, owner, 202);
  const retryJob = (await call(worker + "/claim", heartbeat, null)).job;
  assert.equal(retryJob.input.retryIllustration, true);
  assert.equal(retryJob.input.message, illustratedRequest.instruction);
  assert.equal(retryJob.input.previousArtifact.title, "Вулканы");
  const retryPicture = localHistory.storePicture(
    user.id,
    documentThread.id,
    retryJob.id,
    pngs[0],
  );
  await call(
    worker + "/complete",
    {
      id: retryJob.id,
      lease: retryJob.lease,
      decision: {
        action: "image",
        intent: { action: "image", format: "" },
        pictures: [{ id: retryPicture, width: 1, height: 1 }],
      },
    },
    null,
  );
  const retriedThread = await call(documentRoute);
  const updated = retriedThread.messages.find(
    ({ id }) => id === illustratedTurn.id,
  );
  assert.deepEqual(updated.artifact, illustratedTurn.artifact);
  assert.equal(updated.illustrationId, retryPicture);
  assert.equal(updated.retry, undefined);
  assert.equal(retriedThread.messages.at(-1).picture.id, retryPicture);
  assert.equal(
    retriedThread.messages.filter((turn) => turn.artifact).length,
    2,
  );
  const illustrated = await download(turnRoute + "/document");
  assert.equal(illustrated.status, 200);
  assert.match(
    illustrated.headers.get("content-security-policy"),
    /img-src data:/u,
  );
  const withPicture = await illustrated.text();
  assert.match(withPicture, /Жерло соединяет кратер/u);
  assert.ok(
    withPicture.includes("data:image/png;base64," + pngs[0].toString("base64")),
  );
  await call(turnRoute + "/document", undefined, reader, 404);
  await call(retryRoute, illustratedRequest, owner, 404);

  const imageThread = await call(
    chats + "/message",
    {
      instruction: "Нарисуй учебную иллюстрацию вулкана в трёх вариантах.",
    },
    owner,
    202,
  );
  const imageRoute = chats + "/" + imageThread.id;
  const imageJob = (await call(worker + "/claim", heartbeat, null)).job;
  const quotaRoute = worker + "/photo-quota";
  const reserve = { operation:"reserve", id:imageJob.id, lease:imageJob.lease, count:3 };
  await call(quotaRoute, reserve, reader, 401);
  await call(quotaRoute, { ...reserve, lease:"wrong" }, null, 409);
  const permit = await call(quotaRoute, reserve, null);
  assert.equal(permit.approved,true);
  assert.equal(permit.message,imageJob.input.message);
  await call(quotaRoute,reserve,null,409);
  assert.equal((await call("/assistant/status", undefined,reader)).photoQuota.remaining,2);
  await call(quotaRoute,{ ...reserve, operation:"settle", used:3 },null);
  assert.deepEqual(imageJob.input.imageScope, {
    owner: user.id,
    thread: imageThread.id,
  });
  const pictures = pngs.map((png, index) => ({
    id: localHistory.storePicture(
      user.id,
      imageThread.id,
      imageJob.id,
      png,
      index,
    ),
    width: 1,
    height: 1,
  }));
  assert.throws(
    () =>
      localHistory.storePicture(
        reader.user.id,
        imageThread.id,
        imageJob.id,
        pngs[0],
      ),
    { historyCode: "cancelled_image" },
  );
  await call(
    worker + "/complete",
    {
      id: imageJob.id,
      lease: imageJob.lease,
      decision: {
        action: "image",
        intent: { action: "image", format: "" },
        pictures,
      },
    },
    null,
  );
  const imageTurn = (await call(imageRoute)).messages.at(-1);
  assert.deepEqual(imageTurn.pictures, pictures);
  assert.deepEqual(imageTurn.picture, pictures[0]);
  const imageFileRoute = imageRoute + "/turns/" + imageTurn.id + "/image";
  for (const [index, png] of pngs.entries()) {
    const variant = imageFileRoute + (index ? "/" + index : "");
    await call(variant, undefined, reader, 404);
    const image = await download(variant);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);
  }
  await call(imageFileRoute + "/3", undefined, owner, 404);
  const deleted = await fetch(base + imageRoute, {
    method: "DELETE",
    headers: {
      Cookie: "constructor_session=" + owner.token,
      "X-CSRF-Token": owner.csrf,
    },
  });
  assert.equal(deleted.status, 200);
  for (const { id } of pictures) {
    assert.equal(
      localHistory.perform({
        operation: "picture_get",
        value: { owner: user.id, thread: imageThread.id, id },
      }),
      null,
    );
  }

  await call(documentRoute + "/message", illustratedRequest, owner, 202);
  const cancelledJob = (await call(worker + "/claim", heartbeat, null)).job;
  assert.equal((await call(documentRoute)).pending.stage, "plan");
  const progress = {
    id: cancelledJob.id,
    lease: cancelledJob.lease,
    stage: "image",
  };
  assert.deepEqual(
    await call(worker + "/progress", { ...progress, lease: "wrong" }, null),
    { active: false },
  );
  assert.equal((await call(documentRoute)).pending.stage, "plan");
  assert.deepEqual(await call(worker + "/progress", progress, null), {
    active: true,
  });
  const pending = (await call(documentRoute)).pending;
  assert.equal(pending.state, "running");
  assert.equal(pending.stage, "image");
  await call(documentRoute + "/cancel", {}, reader, 404);
  const cancelled = await call(documentRoute + "/cancel", {});
  assert.equal(cancelled.pending, null);
  assert.equal(cancelled.messages.at(-1).text, "Запрос остановлен.");
  assert.deepEqual(await call(worker + "/progress", progress, null), {
    active: false,
  });
  assert.throws(
    () =>
      localHistory.storePicture(
        user.id,
        documentThread.id,
        cancelledJob.id,
        pngs[0],
      ),
    { historyCode: "cancelled_image" },
  );
  assert.deepEqual(
    await call(
      worker + "/complete",
      {
        id: cancelledJob.id,
        lease: cancelledJob.lease,
        decision: { action: "answer", text: "Ответ после отмены запроса." },
      },
      null,
    ),
    { received: true },
  );
  assert.deepEqual((await call(documentRoute)).messages, cancelled.messages);

  const ask = (selectedRoute, instruction) =>
    call(selectedRoute + "/message", { instruction }, owner, 202);
  const claim = async () =>
    (await call(worker + "/claim", heartbeat, null)).job;
  const complete = (job, response) =>
    call(
      worker + "/complete",
      { id: job.id, lease: job.lease, ...response },
      null,
    );
  const paid = { provider: "openai", instruction: "Объясни, что такое обыкновенная дробь." };
  await t.test("OpenAI isolates legacy messages and validates owner-selected memory, uploads and draft creation", async (t) => {
    const endpoint = chats + "/message";
    await call(endpoint, paid, owner, 503);
    await call(worker + "/pulse", paidWorker, null);
    assert.equal((await call("/assistant/status")).openaiModel, "gpt-6-luna");
    assert.equal((await call("/assistant/status", undefined, reader)).openaiModel, null);
    await call(endpoint, paid, reader, 403);
    await call(endpoint, { ...paid, instruction: "   " }, owner, 400);
    await call(endpoint, { ...paid, provider: "other" }, owner, 400);
    await call(endpoint, { ...paid, webSearch: true }, owner, 400);
    const withFile = new FormData();
    withFile.set("instruction", "Местная лекция.");
    withFile.set("projectId", project.id);
    withFile.set("provider", "openai");
    withFile.append("lectures", new Blob(["Этот материал остаётся на компьютере колледжа."]), "lecture.txt");
    await call(endpoint, withFile, owner, 400);
    withFile.delete("provider");
    const local = await call(endpoint, withFile, owner, 202);
    const thread = chats + "/" + local.id;
    const localJob = await claim();
    assert.equal(localJob.input.teacherRules, updatedRules);
    assert.equal(localJob.input.attachments.length, 1);
    await complete(localJob, { decision: { action: "answer", text: "Лекция получена." } });

    const status = async () => (await call("/assistant/status")).openaiModel === "gpt-6-luna";
    assert.equal(await status(), false, "legacy claim cannot enable OpenAI");
    await call(worker + "/pulse", { ...paidWorker, openaiModel: "different-model" }, null);
    assert.equal(await status(), false, "do not bill a different model during rollout");
    await call(endpoint, paid, owner, 503);
    await call(worker + "/claim", paidWorker, null);
    assert.equal(await status(), true);
    const now = Date.now();
    const clock = t.mock.method(Date, "now", () => now + 20_001);
    try {
      assert.equal(await status(), false, "expired capability");
    } finally {
      clock.mock.restore();
    }
    await call(worker + "/pulse", paidWorker, null);
    await call(thread + "/turns/turn_fake/retry-image", paid, owner, 400);
    for (const prefix of ["sk-", "Bearer "]) {
      await call(thread + "/message", {
        ...paid, instruction: "Текст с " + prefix + "x".repeat(26),
      }, owner, 400);
    }
    assert.equal((await call(thread)).messages.length, 2, "blocked messages never reach history");
    const form = new FormData();
    form.set("provider", "openai");
    form.set("instruction", paid.instruction);
    const pending = await call(thread + "/message", form, owner, 202);
    assert.equal(pending.pending.state, "queued");
    assert.equal(await claim(), null, "old workers cannot claim paid jobs");
    const { job } = await call(worker + "/claim", paidWorker, null);
    assert.deepEqual(job.input, {
      kind: "chat", intentV2: true, provider: "openai", message: paid.instruction,
    });
    const lease = { id: job.id, lease: job.lease };
    await call(worker + "/evidence", lease, null, 409);
    await call(worker + "/web-search", lease, null, 409);
    assert.equal((await call(worker + "/progress", { ...lease, stage: "generate" }, null)).active, true);
    const response = { decision: { action: "answer", backend: "openai", text: "Пример дроби — 1/2." } };
    await complete(job, response);
    await complete(job, response);
    const received = await call(thread);
    assert.equal(received.messages.length, 4);
    assert.equal(received.messages.at(-1).text, "OpenAI · GPT-6 Luna\n\nПример дроби — 1/2.");
    assert.deepEqual(received.materials, local.materials);
    assert.equal(received.target.id, project.id);
    await call(thread, undefined, reader, 404);

    for (const [decision, expected] of [
      [{ action: "unavailable", reason: "model" }, /GPT-6 Luna недоступна/u],
      [{ action: "unavailable", reason: "budget", text: "закрытая диагностика" }, /10 запросов в день и 100 в месяц по UTC/u],
      [{ action: "answer", text: "А".repeat(16_000) }, /Не удалось/u],
      [{ action: "unavailable", reason: "закрытая диагностика" }, /Не удалось/u],
      [{ action: "create", instruction: "Создай тест по химии" }, /Не удалось/u],
      [{ action: "answer", backend: "local", text: "закрытая диагностика" }, /Не удалось/u],
    ]) {
      await call(thread + "/message", paid, owner, 202);
      const next = (await call(worker + "/claim", paidWorker, null)).job;
      await complete(next, { decision: { backend: "openai", ...decision } });
      const failed = await call(thread);
      assert.equal(failed.pending, null);
      assert.equal(failed.proposal, null);
      const last = failed.messages.at(-1);
      assert.match(last.text, expected);
      assert.doesNotMatch(last.text, /закрытая диагностика/u);
      assert.equal(last.retry, undefined);
    }
    await ask(thread, "Что такое знаменатель?");
    const next = (await call(worker + "/claim", paidWorker, null)).job;
    assert.equal(next.input.provider, undefined, "subsequent turn returns to the local worker");
    assert.equal(next.input.attachments.length, 1);
    await complete(next, { decision: { action: "answer", text: "Число под чертой дроби." } });
    const file = new FormData();
    file.set("provider","openai");
    file.set("cabinet","recent-files");
    file.set("saveDraft","yes");
    file.set("instruction","Создай олимпиаду из одного вопроса по лекции");
    file.append("lectures", new Blob(["Наибольшее число в ряду 3, 5, 7 равно семи."]), "lecture.txt");
    await call(thread+"/message",file,owner,202);
    const author=(await call(worker+"/claim",paidWorker,null)).job;
    assert.deepEqual(author.input.cabinet.memory,[], "local history and old single-turn requests stay private");
    assert.match(author.input.cabinet.documents[0],/равно семи/u);
    assert.doesNotMatch(JSON.stringify(author.input),/lecture.txt|знаменатель/u);
    const result={kind:"olympiad", text:"Вопрос по ряду чисел.",title:"Ряд чисел",sections:[],
      rounds:[{title:"Сравнение чисел",minutes:10,questions:[
        {type:"single_choice",prompt:"Какое число наибольшее?",items:["3","5","7"],targets:[],answer:[2],points:2,explanation:"Семь больше пяти и трёх."}
      ]}]};
    const done={decision:{action:"cabinet",backend:"openai",result}};
    const before=(await call("/projects")).length;
    await complete(author, done);
    await complete(author, done);
    const created=(await call(thread)).messages.at(-1);
    assert.equal(created.projects?.length,1,created.text);
    assert.equal((await call("/projects")).length,before+1);
    const draft=await call("/projects/"+created.projects[0].id);
    assert.equal(draft.kind,"olympiad");
    assert.equal(draft.rounds[0].seconds,600);
    assert.equal(draft.rounds[0].questions[0].key.optionId,"i2");
    assert.notEqual(draft.id,project.id);
    for (const v of ["teacher","student","quiz"]) {
      const dl=await download(thread+"/turns/"+created.id+"/document?variant="+v);
      assert.equal(dl.status,200);
      assert.ok((await dl.arrayBuffer()).byteLength>500);
    }
    await call(thread+"/message",{...paid,cabinet:"recent",instruction:"А теперь в формате экзамена"},owner,202);
    const follow=(await call(worker+"/claim",paidWorker,null)).job;
    assert.equal(follow.input.cabinet.memory.length,2);
    assert.match(follow.input.cabinet.memory.at(-1).text,/Какое число наибольшее/u);
    assert.deepEqual(follow.input.cabinet.documents,[]);
    await complete(follow,{decision:{...done.decision,result:{...result,kind:"exam"}}});
    assert.equal((await call(thread)).proposal.action,"create");
    assert.equal((await call("/projects")).length,before+1,"preview does not create");
    await call(thread+"/message",{...paid,cabinet:"fresh-files"},owner,202);
    const fresh=(await call(worker+"/claim",paidWorker,null)).job;
    assert.deepEqual(fresh.input.cabinet.memory,[]);
    assert.equal(fresh.input.cabinet.documents.length,1);
    await complete(fresh,{decision:{...done.decision,result:{...result,kind:"publish"}}});
    assert.match((await call(thread)).messages.at(-1).text,/не прошёл проверку/u);
    await call(thread, {}, owner, 200, "DELETE");
  });
  const original = "Подготовь один вопрос для зачёта";
  const subject = "По сравнению обыкновенных дробей, для первого курса.";
  const question = "По какой теме подготовить работу?";
  const continuous = await ask(chats, original);
  const continuousRoute = chats + "/" + continuous.id;
  await complete(await claim(), {
    decision: {
      action: "create",
      instruction: original,
      intent: { action: "create" },
    },
  });
  const initialWork = await claim();
  assert.equal(initialWork.input.kind, "work");
  await complete(initialWork, { clarify: question });
  const awaiting = await call(continuousRoute);
  assert.equal(awaiting.pending.state, "clarify");
  await call(worker + "/pulse", paidWorker, null);
  await call(continuousRoute + "/message", paid, owner, 409);
  assert.equal(awaiting.messages.at(-1).text, question);
  assert.equal(awaiting.clarification, undefined);
  const saved = localHistory.perform({
    operation: "get",
    value: { owner: user.id, id: continuous.id },
  });
  const remembered = JSON.parse(saved.data);
  assert.deepEqual(remembered.clarification, {
    kind: "work",
    instruction: original,
    question,
    replies: [],
  });
  const restarted = "chat_context_restart";
  localHistory.perform({
    operation: "put",
    value: {
      owner: user.id,
      id: restarted,
      revision: null,
      data: saved.data,
    },
  });
  await call(continuousRoute + "/cancel", {});
  const restartedRoute = chats + "/" + restarted;
  const recovered = await call(restartedRoute);
  assert.deepEqual(recovered.messages, awaiting.messages);
  assert.equal(recovered.pending.state, "clarify");
  await ask(restartedRoute, subject);
  const resumed = await claim();
  assert.deepEqual(resumed.input.clarification, remembered.clarification);
  assert.equal(resumed.input.message, subject);
  await complete(resumed, {
    decision: {
      action: "create",
      instruction: original + ". " + subject,
      intent: { action: "create" },
    },
  });
  const continuedWork = await claim();
  assert.equal(continuedWork.input.kind, "work");
  assert.equal(continuedWork.input.instruction, original);
  assert.deepEqual(continuedWork.input.replies, [subject]);

  async function finishWithQuestion(job, prompt) {
    await call(
      worker + "/research",
      {
        id: job.id,
        lease: job.lease,
        group: 0,
        plan: {
          state: "plan",
          title: "Зачёт по дробям",
          profile: "exam",
          groups: [
            {
              title: "Дроби",
              topic: "сравнение дробей",
              format: "test",
              count: 1,
            },
          ],
        },
      },
      null,
    );
    await complete(job, {
      results: [
        {
          reviewed: false,
          questions: [
            {
              title: "Сравнение дробей",
              prompt,
              type: "single_choice",
              items: ["Первое", "Второе", "Равны", "Нельзя определить"],
              targets: [],
              answer: [0],
              explanation:
                "У первой дроби больше числитель при равных знаменателях.",
            },
          ],
        },
      ],
    });
  }
  const firstPrompt = "Сравните дроби 5/9 и 2/9.";
  const addedPrompt = "Сравните дроби 6/7 и 5/7.";
  await finishWithQuestion(continuedWork, firstPrompt);
  const initialProposal = (await call(restartedRoute)).proposal;
  assert.equal(initialProposal.work.groups[0].questions[0].prompt, firstPrompt);
  await ask(
    restartedRoute,
    "Та же тема. Теперь сделай один вопрос и сохрани в Word для студентов без ответов.",
  );
  const revisionJob = await claim();
  const revisionDecision = continueWork(revisionJob.input);
  assert.equal(revisionDecision.workContinuation.mode, "revise");
  await complete(revisionJob, {
    decision: {
      ...revisionDecision,
      intent: { action: "create", format: "", exportFormat: "docx" },
    },
  });
  await finishWithQuestion(await claim(), firstPrompt);
  const revised = await call(restartedRoute);
  const revisionTurn = revised.messages.at(-1);
  assert.equal(revisionTurn.artifact.format, "docx");
  assert.notEqual(revised.proposal.id, initialProposal.id);
  const revisionFile = await download(
    restartedRoute + "/turns/" + revisionTurn.id + "/document",
  );
  assert.equal(revisionFile.status, 200);
  assert.match(
    revisionFile.headers.get("content-disposition"),
    /document\.docx/u,
  );
  const htmlReply = await ask(restartedRoute, "Теперь сделай красивый хтмл для прохождения этого теста.");
  const quizTurn = htmlReply.messages.at(-1);
  assert.equal(quizTurn.artifact.format,"html");
  assert.equal(htmlReply.proposal.id,revised.proposal.id);
  assert.equal(quizTurn.assignment.data,undefined);
  const filesRoute=restartedRoute + "/turns/" + quizTurn.id + "/document";
  const quizResponse=await download(filesRoute);
  assert.match(quizResponse.headers.get("content-type"),/text\/html/u);
  const quizText=await quizResponse.text();
  assert.ok(quizText.includes(firstPrompt) && quizText.includes("Завершить тест"));
  assert.equal((await download(filesRoute+"?variant=teacher",reader)).status,404);
  assert.equal((await download(filesRoute+"?variant=unknown")).status,400);
  const printCopy=await download(filesRoute+"?variant=student");
  assert.match(printCopy.headers.get("content-disposition"),/document\.docx/u);
  await ask(restartedRoute, "Добавь ещё 1 вопрос.");
  const addition = await claim();
  assert.equal(addition.input.previousWork.state, "draft");
  assert.match(
    addition.input.previousWork.contextInstruction,
    /обыкновенных дробей, для первого курса/u,
  );
  assert.equal(addition.input.previousWork.groups[0].topic, "сравнение дробей");
  const decision = continueWork(addition.input);
  assert.equal(decision.workContinuation.mode, "append");
  await complete(addition, {
    decision: { ...decision, intent: { action: "create" } },
  });
  const added = await claim();
  assert.equal(added.input.workContinuation.mode, "append");
  assert.deepEqual(added.input.previousQuestionTitles, [firstPrompt]);
  await finishWithQuestion(added, addedPrompt);
  const amended = (await call(restartedRoute)).proposal;
  assert.notEqual(amended.id, revised.proposal.id);
  assert.deepEqual(
    amended.work.groups.flatMap(({ questions }) =>
      questions.map(({ prompt }) => prompt),
    ),
    [firstPrompt, addedPrompt],
  );
  const savedWork = await call(restartedRoute + "/apply/" + amended.id, {});
  const savedId = savedWork.target.id;
  await ask(restartedRoute, "Сделай такой же тест по процентам.");
  const savedContext = await claim();
  assert.equal(savedContext.input.previousWork.state, "saved");
  assert.equal(savedContext.input.previousWork.projectId, savedId);
  assert.equal(savedContext.input.clarification, undefined);
  await complete(savedContext, {
    decision: { action: "answer", text: "Продолжение." },
  });

  const isolated = await ask(chats, "Переименуй работу.");
  const isolatedRoute = chats + "/" + isolated.id;
  await complete(await claim(), {
    decision: {
      action: "clarify",
      text: "Какое название должно быть у работы?",
    },
  });
  await ask(isolatedRoute, "А теперь как рассчитать площадь треугольника?");
  const independent = await claim();
  assert.equal(independent.input.clarification, undefined);
  assert.equal(independent.input.pendingClarification, undefined);
  await complete(independent, {
    decision: { action: "answer", text: "Объяснение." },
  });
  assert.equal((await call(isolatedRoute)).pending, null);

  await ask(isolatedRoute, "Переименуй работу.");
  await complete(await claim(), {
    decision: {
      action: "clarify",
      text: "Какое название должно быть у работы?",
    },
  });
  await ask(isolatedRoute, "Как в предыдущем.");
  const reference = await claim();
  assert.equal(reference.input.clarification.instruction, "Переименуй работу.");
  await complete(reference, {
    decision: { action: "answer", text: "Название уточнили." },
  });

  for (const [countQuote, accepted] of [
    ["шесть", true],
    ["двенадцать", false],
  ]) {
    const request =
      "К паре нужна проверачка. Раздел — деление дробей. Шесть пунктов с выбором ответа.";
    const incoming = await ask(chats, request);
    await complete(await claim(), {
      decision: {
        action: "create",
        instruction: request,
        intent: { action: "create" },
        workBrief: {
          profile: "test",
          groups: [
            {
              topicQuote: "деление дробей",
              countQuote,
              format: "test",
              workTitleQuote: "",
            },
          ],
        },
      },
    });
    const planned = await claim();
    assert.equal(planned.input.kind, "work");
    assert.equal(planned.input.instruction, request);
    if (accepted) {
      assert.equal(planned.input.workBrief?.profile, "test");
      assert.equal(
        planned.input.workBrief.plan.groups[0].topic,
        "деление дробей",
      );
      assert.equal(planned.input.workBrief.plan.groups[0].count, 6);
    } else {
      assert.equal(planned.input.workBrief, undefined);
    }
    await call(chats + "/" + incoming.id + "/cancel", {});
  }

  const paused = await ask(chats, "Нарисуй картинку.");
  const pausedRoute = chats + "/" + paused.id;
  await complete(await claim(), {
    decision: {
      action: "image",
      intent: { action: "image", format: "" },
      reason: "image_paused",
    },
  });
  const pausedTurn = (await call(pausedRoute)).messages.at(-1);
  assert.match(pausedTurn.text, /временно отключена/u);
  assert.equal(pausedTurn.retry, undefined);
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
  const reopenedDocument = localHistory.perform({
    operation: "get",
    value: { owner: user.id, id: documentThread.id },
  });
  assert.deepEqual(
    JSON.parse(reopenedDocument.data).messages.find(
      ({ id }) => id === documentTurn.id,
    ).feedback,
    example,
  );
  assert.equal(
    localHistory.perform({
      operation: "get",
      value: { owner: reader.user.id, id: initial.id },
    }),
    null,
  );
});
