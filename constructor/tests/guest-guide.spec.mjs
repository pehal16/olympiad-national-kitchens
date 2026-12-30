import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp, API } from "../server/index.mjs";
import {
  quickTopic,
  guestTopics,
  guestScreens,
  guideLabels,
  suggestions,
} from "../shared/guest-guide.mjs";
import { guestTopic } from "../ops/windows-assistant/worker.mjs";

test("public directions are contextual, including offline, follow-ups and common typos", () => {
  for (const [question, topic, screen = "login", previous = ""] of [
    ["как зарегестрироваться", "signup"],
    ["не получается войти в кабинет", "login"],
    ["Что дальше?", "pending", "login", "signup"],
    ["уже отправила заявку, сколько ждать", "pending"],
    ["забыла пороль", "recover"],
    ["Как использовать ссылку для пароля", "reset"],
    ["как принять приглашение?", "invite"],
    ["Где семестровые ведосмости?", "semester"],
    ["Как распечатать?", "print", "login", "semester"],
    ["Как загрузить лекцию в ИИ-чат?", "chat"],
    ["нужна фотография", "photo"],
    ["Как пройти тест?", "play"],
    ["ответ сохранен?", "save", "play"],
    ["реши задание за меня, создай фото", "technical", "play"],
    ["Когда будут результаты?", "finish", "play"],
    ["куда вводить код?", "play", "play"],
    ["диплом", "verify", "verify"],
    ["https://example.org/i/secret", "privacy"],
    ["мой пароль: example", "privacy"],
    ["мой код 123456", "privacy"],
  ])
    assert.equal(quickTopic(question, screen, previous), topic, question);
  for (const screen of Object.keys(guestScreens))
    for (const previous of ["", ...Object.keys(guestTopics)])
      for (const topic of suggestions(screen, previous)) {
        assert.ok(guestTopics[topic]?.[1]);
        if (screen === "play") assert.ok(guestScreens.play.includes(topic));
      }
});

test("public model is constrained to selecting help topics", async () => {
  const input = {
    topics: guideLabels,
    screen: "login",
    previous: "signup",
    question: "Я отправила анкету вчера, и тишина",
  };
  const topic = await guestTopic(input, async (body, timeout) => {
    assert.ok(timeout < 10000);
    assert.equal(body.stream, false);
    assert.equal(body.format.additionalProperties, false);
    assert.deepEqual(
      body.format.properties.topic.enum,
      Object.keys(guideLabels),
    );
    return { topic: "pending", text: "not included" };
  });
  assert.equal(topic, "pending");
  assert.equal(
    await guestTopic(input, async () => ({ topic: "https://example.org" })),
    "unknown",
  );
});

test("guest route needs no account, returns only a guide key and never opens private tools", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "public-help-"));
  const key = randomBytes(32).toString("base64url");
  const app = createApp({ storageDir: dir, assistantWorkerToken: key });
  const server = app.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await app.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const send = async (route, body, headers = {}) => {
    const r = await fetch(origin + API + route, {
      method: body ? "POST" : "GET",
      headers: { origin, "content-type": "application/json", ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(r.headers.has("set-cookie"), false);
    return { status: r.status, ...(await r.json()) };
  };
  const guide = "/public/assistant/guide",
    q = {
      screen: "login",
      question: "Анкета уже у вас, кто её рассматривает?",
      previous: "signup",
    };
  const worker = (route, body) =>
    send("/assistant/worker/" + route, body, {
      Authorization: "Bearer " + key,
    });
  const claim = async (supportsGuestGuide = true) =>
    (await worker("claim", { ready: true, supportsGuestGuide })).data.job;
  assert.deepEqual(
    (await send(guide, { ...q, question: "Забыли пароль?" })).data,
    { topic: "recover" },
  );
  assert.deepEqual((await send(guide, q)).data, { topic: "unknown" });
  assert.equal(
    (await send(guide, q, { origin: "https://different.example" })).status,
    403,
  );
  for (const value of [
    { screen: "people" },
    { previous: "__proto__" },
    { provider: "openai" },
    { scope: {} },
    { attachments: [] },
    { question: "x".repeat(361) },
  ]) {
    assert.equal((await send(guide, { ...q, ...value })).status, 400);
  }
  for (const [route, body] of [
    ["/assistant/chats"],
    ["/assistant/chats/message", { instruction: "hello" }],
    ["/assistant/worker/photo-quota", {}],
    ["/assistant/status"],
  ]) {
    assert.equal((await send(route, body)).status, 401);
  }
  assert.equal(await claim(), null);
  assert.equal(
    (await send(guide, { ...q, question: "мой пароль: test" })).data.topic,
    "privacy",
  );
  assert.equal(
    (await send(guide, { ...q, screen: "play" })).data.topic,
    "technical",
  );
  const task = send(guide, q);
  let job;
  for (let i = 0; i < 20 && !job; i++) {
    await new Promise((r) => setTimeout(r, 15));
    job = await claim();
  }
  assert.ok(job);
  assert.deepEqual(Object.keys(job.input).sort(), [
    "kind",
    "previous",
    "question",
    "screen",
    "topics",
  ]);
  assert.equal(job.input.kind, "guest-guide");
  assert.equal(await claim(), null);
  assert.equal((await send(guide, q)).data.topic, "unknown");
  assert.equal(
    (await worker("complete", { id: job.id, lease: "invalid", topic: "login" }))
      .status,
    409,
  );
  const result = await worker("complete", {
    id: job.id,
    lease: job.lease,
    topic: "pending",
    text: "untrusted",
  });
  assert.equal(result.status, 200);
  assert.deepEqual((await task).data, { topic: "pending" });
  let limited = false;
  for (let i = 0; i < 25; i++)
    if ((await send(guide, { ...q, question: "Войти" })).status === 429) {
      limited = true;
      break;
    }
  assert.ok(limited);
});
