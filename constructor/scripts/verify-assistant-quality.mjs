import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { unzipSync, strFromU8 } from "fflate";
import { createApp, API } from "../server/index.mjs";

if (!process.argv.includes("--openai-photos")) {
  throw new Error("This live check generates paid images. Pass --openai-photos to run it.");
}
const sandbox = mkdtempSync(path.join(tmpdir(), "gkts-quality-check-"));
const token = randomBytes(32).toString("base64url");
const constructor = fileURLToPath(new URL("../", import.meta.url));
const cabinet = createApp({
  storageDir: path.join(sandbox, "cabinet"),
  assistantWorkerToken: token,
});
const server = cabinet.app.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const worker = spawn(
  process.execPath,
  [path.join(constructor, "ops", "windows-assistant", "worker.mjs"), "--work"],
  {
    windowsHide: true,
    env: {
      ...process.env,
      GKTS_ASSISTANT_ORIGIN: origin,
      GKTS_ASSISTANT_TOKEN: token,
      GKTS_ASSISTANT_INTERFACE: "",
      GKTS_ASSISTANT_HISTORY_FILE: path.join(sandbox, "iru", "history.sqlite"),
      GKTS_ASSISTANT_IMAGE_PROVIDER: "openai",
    },
    stdio: ["ignore", "inherit", "inherit"],
  },
);
let workerExit = once(worker, "exit");

async function request(
  route,
  { body, session, method, status = 200, bytes = false } = {},
) {
  const multipart = body instanceof FormData;
  const response = await fetch(origin + API + route, {
    method: method || (body === undefined ? "GET" : "POST"),
    body:
      body === undefined ? undefined : multipart ? body : JSON.stringify(body),
    headers: {
      ...(body !== undefined ? { Origin: origin } : {}),
      ...(body !== undefined && !multipart
        ? { "Content-Type": "application/json" }
        : {}),
      ...(session
        ? { Cookie: session.cookie, "X-CSRF-Token": session.csrf }
        : {}),
    },
    signal: AbortSignal.timeout(20000),
  });
  if (bytes && response.status === status)
    return Buffer.from(await response.arrayBuffer());
  const envelope = await response.json();
  assert.equal(response.status, status, route + " " + envelope.error);
  return {
    data: envelope.data,
    csrf: envelope.data?.csrf,
    cookie: response.headers.getSetCookie()[0]?.split(";")[0],
  };
}

const chats = "/assistant/chats";
async function submit(session, instruction, { id = "", file } = {}) {
  let body = { instruction };
  if (file) {
    body = new FormData();
    body.set("instruction", instruction);
    body.append(
      "lectures",
      new Blob([file.text], { type: "text/plain" }),
      file.name,
    );
  }
  const queued = await request(chats + (id ? "/" + id : "") + "/message", {
    session,
    body,
    status: 202,
  });
  const route = chats + "/" + queued.data.id;
  const started = Date.now();
  const stages = new Set();
  while (Date.now() - started < 240_000) {
    const { data } = await request(route, { session });
    if (data.pending?.stage) stages.add(data.pending.stage);
    if (!data.pending || data.pending.state === "clarify")
      return {
        route,
        data,
        turn: data.messages.at(-1),
        ms: Date.now() - started,
        stages: [...stages],
      };
    await delay(650);
  }
  assert.fail("no terminal state for " + instruction);
}

async function png(result, session, width) {
  assert.ok(result.turn.picture, result.turn.text);
  const bytes = await request(
    result.route + "/turns/" + result.turn.id + "/image",
    { session, bytes: true },
  );
  assert.equal(bytes.readUInt32BE(16), width);
  return bytes.length;
}

try {
  const owner = await request("/setup", {
    body: {
      setupCode: cabinet.store.meta("setupSecret"),
      login: "quality-owner",
      name: "Тестовый владелец",
      password: "Disposable-quality-test-password",
    },
  });
  const { data: invite } = await request("/invitations", {
    session: owner,
    body: { name: "Приглашённый педагог QA" },
  });
  const teacher = await request("/accept-invitation", {
    body: {
      invitation: invite.invitation,
      login: "quality-teacher",
      password: "Disposable-quality-teacher-password",
    },
  });
  assert.equal(teacher.data.user.role, "teacher");
  for (let i = 0; ; i++) {
    const { data } = await request("/assistant/status", { session: teacher });
    if (data.chatOnline && data.imageOnline) break;
    assert.ok(i < 45, "worker, image provider or history offline");
    await delay(650);
  }
  const picture = await submit(
    teacher,
    "Мне нужна картинка одного красного яблока на белом фоне. Альбомный формат 1024×576.",
  );
  const pictureBytes = await png(picture, teacher, 1280);
  assert.equal(picture.turn.picture.width, 1280);
  assert.equal(picture.turn.picture.height, 720);
  console.log(
    "QUALITY_PICTURE " +
      JSON.stringify({
        ms: picture.ms,
        bytes: pictureBytes,
        stages: picture.stages,
      }),
  );

  const diagram = await submit(
    teacher,
    "Сделай блок-схему «Маршрут воды» со стрелками по порядку: «Колодец» → «Фильтр» → «Бак».",
  );
  assert.match(diagram.turn.text, /Схема готова/u);
  assert.ok(diagram.turn.picture);
  const scheme = await request(
    diagram.route + "/turns/" + diagram.turn.id + "/image",
    { session: teacher, bytes: true },
  );
  assert.equal(scheme.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  console.log(
    "QUALITY_DIAGRAM " +
      JSON.stringify({ ms: diagram.ms, bytes: scheme.length }),
  );

  const combined = await submit(
    teacher,
    "Подготовь HTML с иллюстрацией одного зелёного яблока для памятки о фруктах. Один короткий раздел.",
  );
  assert.equal(combined.turn.artifact?.format, "html", combined.turn.text);
  const htmlRoute = combined.route + "/turns/" + combined.turn.id + "/document";
  const html = await request(htmlRoute, { session: teacher, bytes: true });
  assert.match(html.toString("utf8"), /src="data:image\/png;base64,/u);
  await request(htmlRoute, { session: owner, status: 404 });
  console.log(
    "QUALITY_EMBEDDED " +
      JSON.stringify({ ms: combined.ms, bytes: html.length }),
  );

  const work = await submit(
    teacher,
    "Составь 3 вопроса по сравнению обычных дробей. Каждый вопрос по 4 балла. Сохрани в Word для студентов без ответов.",
  );
  assert.equal(work.turn.artifact?.format, "docx", work.turn.text);
  assert.equal(
    work.data.proposal.work.groups.flatMap((g) => g.questions).length,
    3,
  );
  const file = await request(
    work.route + "/turns/" + work.turn.id + "/document",
    { session: teacher, bytes: true },
  );
  const xml = strFromU8(unzipSync(file)["word/document.xml"]);
  assert.doesNotMatch(xml, /Ключи и объяснения/u);
  const applied = await request(
    work.route + "/apply/" + work.data.proposal.id,
    { session: teacher, body: {} },
  );
  const project = cabinet.store.get(
    "project",
    applied.data.messages.at(-1).projects[0].id,
  );
  assert.deepEqual(
    project.rounds.flatMap((g) => g.questions.map((q) => q.maxScore)),
    [4, 4, 4],
  );
  console.log(
    "QUALITY_WORK " +
      JSON.stringify({
        ms: work.ms,
        questions: 3,
        score: 12,
        studentExport: true,
      }),
  );

  const sourced = await submit(
    teacher,
    "Что в приложенном документе сказано о контрольной температуре образца? Процитируй источник.",
    {
      file: {
        name: "Контроль лаборатории.txt",
        text: "Контрольная температура образца в учебном опыте составляет 37 °C. Измерение выполняют перед началом демонстрации.",
      },
    },
  );
  assert.ok(
    sourced.turn.citations?.some(({ quote }) => quote.includes("37 °C")),
    sourced.turn.text,
  );
  assert.match(sourced.turn.text, /37/u);
  await request(sourced.route + "/turns/" + sourced.turn.id + "/feedback", {
    session: teacher,
    method: "PUT",
    body: { choice: "example", note: "Указывать точную температуру и цитату." },
  });
  const stored = await request(sourced.route, { session: teacher });
  assert.equal(stored.data.messages.at(-1).feedback.choice, "example");
  console.log(
    "QUALITY_EVIDENCE " +
      JSON.stringify({
        ms: sourced.ms,
        citations: sourced.turn.citations.length,
        feedback: true,
      }),
  );
} finally {
  worker.kill();
  await workerExit.catch(() => {});
  await new Promise((resolve) => server.close(resolve));
  await cabinet.close();
}
