import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { historyContext, retrieveExcerpts } from "../server/assistant-retrieval.mjs";
import { recoverChatAnswer } from "../ops/windows-assistant/worker.mjs";
import { isCalculationRequest, qwenChatRequest, readConversationText } from "../shared/assistant-chat.mjs";
import { explicitIntent, needsCabinetPlan } from "../shared/assistant-intent.mjs";
import { reconciliationMode } from "../shared/assistant-reconciliation.mjs";
import {
  applyArtifactRepair,
  artifactDownload,
  artifactFromWork,
  artifactRepairRequest,
} from "../shared/assistant-artifact.mjs";
import {
  readEvidence,
  attachScanExcerpts,
  verificationRequest,
  wantsEvidence,
} from "../shared/assistant-evidence.mjs";
import { readWorkResult, resolveWorkPlan } from "../shared/assistant-work.mjs";
import {
  diagramQualityCases,
  illustrationQualityCases,
} from "../scripts/assistant-visual-cases.mjs";

const input = {
  message: "По приложенной лекции скажи, сколько длится тур, и приведи цитату.",
  attachments: [
    {
      title: "Условный регламент",
      excerpts: [
        {
          locator: "с. 2",
          text: "Первый тур длится 30 минут. Дополнительная попытка допускается после проверки.",
        },
      ],
    },
    {
      title: "Условные варианты",
      excerpts: [
        { locator: "Фрагмент 1", text: "Второй тур длится 20 минут." },
      ],
    },
  ],
};

test("conversation checks reject empty or status-only replies and accidental script mixing", () => {
  assert.equal(readConversationText("..."), "");
  assert.equal(readConversationText("В доступных фрагментах не нашлось подтверждения для ответа. Уточните, какой раздел или источник стоит проверить."), "");
  assert.equal(readConversationText("Это стало أساسом теории."), "");
  assert.equal(readConversationText("Он работал together с коллегами."), "");
  assert.equal(readConversationText("Написание: أساسом.", "Процитируй основу «أساسом»"), "Написание: أساسом.");
  assert.equal(readConversationText("HTML — язык разметки."), "HTML — язык разметки.");
  assert.equal(readConversationText("85"), "85");
  assert.equal(readConversationText("Запрос принят."), "");
  assert.equal(readConversationText("Сейчас подготовлю ответ."), "");
});

test("general requests keep their task type with a selected project and earlier source files", () => {
  const scope = { currentProjectId: "test_selected", previousArtifact: { format: "docx" } };
  const ordinary = [
    "Напиши HTML-код формы прямо в чате.",
    "Напиши unit-тест на pytest для сложения.",
    "Переведи на английский «Увидимся в 17:30».",
    "Подскажи, как учить формулы к экзамену.",
    "Сравни жизнь в городе и деревне.",
    "Добавь пример к своему объяснению.",
    "Что такое ГОСТ и чем он отличается от ТУ?",
    "Что таке ГОСТ и чем атличается от ТУ?",
  ];
  for (const message of ordinary) {
    const request = { ...scope, message };
    assert.ok([undefined, "chat"].includes(explicitIntent(request)?.action), message);
    assert.equal(needsCabinetPlan(request), false, message);
    assert.equal(wantsEvidence(request), false, message);
    assert.equal(isCalculationRequest(message), false, message);
    assert.equal(reconciliationMode(message, 3, { title: "Сверка" }), "", message);
  }
  assert.equal(isCalculationRequest("Переведи 5 килограммов в граммы."), true);
  assert.equal(needsCabinetPlan({ ...scope, message: "Проверь ключи у выбранной работы." }), true);
  assert.equal(explicitIntent({ message: "Объясни образование облаков и оформи в Word." }).format, "docx");
  assert.equal(reconciliationMode("Сверь показатели в этих файлах.", 3, null), "compare");
  assert.equal(reconciliationMode("Переделай предыдущий отчёт.", 3, { title: "Сверка" }, false, false), "revise");
  assert.equal(reconciliationMode("Добавь вывод.", 3, { title: "Сверка" }, false, false), "");
});

test("a named follow-up retrieves older relevant details from inside a long turn", () => {
  const request = "Напомни контрольный город для Поляриса.";
  const history = historyContext([
    { role: "user", text: "Длинная справка. ".repeat(85) + "Для Полярис контрольный город Рязань. " + "Дополнительное пояснение. ".repeat(40) },
    { role: "assistant", text: "Принял сведения." },
    ...Array.from({ length: 16 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", text: "Другая краткая тема " + index })),
  ], request);
  const compiled = qwenChatRequest({ message: request, history });
  assert.ok(compiled.messages.some(({ content }) => content.includes("контрольный город Рязань")));
  assert.ok(compiled.messages.some(({ content }) => content.includes("Другая краткая тема 15")));
  assert.equal(compiled.messages.at(-1).content, request);
});

test("conversation retries invalid Qwen4 output before using the reserve model", async () => {
  const stages = [];
  const attempts = [];
  const signal = new AbortController().signal;
  const decision = await recoverChatAnswer(
    { message: "Почему хлеб черствеет?" },
    { signal, setStage: (stage) => stages.push(stage) },
    { note: "Поиск не подтвердил ответ источниками." },
    {
      qwen: async (body) => {
        attempts.push(body.reasoning_effort);
        return attempts.length === 1 ? "" : "Основным фактором был أساسом.";
      },
      ollama: async () => {
        attempts.push("reserve");
        return "При хранении крахмал постепенно меняет структуру, поэтому мякиш твердеет.";
      },
    },
  );
  assert.deepEqual(stages, ["generate"]);
  assert.deepEqual(attempts, ["low", "off", "reserve"]);
  assert.equal(decision.backend, "ollama_fallback");
  assert.match(decision.text, /^При хранении крахмал/);
  assert.match(decision.text, /\n\nПоиск не подтвердил ответ источниками\.$/);
});

test("conversation distinguishes a real outage from cancellation", async () => {
  let calls = 0;
  const models = {
    qwen: async () => { calls++; throw Error("offline"); },
    ollama: async () => { calls++; throw Error("offline"); },
  };
  const controller = new AbortController();
  const runtime = { signal: controller.signal, setStage: () => {} };
  const input = { message: "Объясни, откуда берутся облака." };
  assert.deepEqual(await recoverChatAnswer(input, runtime, {}, models), { action: "unavailable" });
  assert.equal(calls, 3);
  controller.abort();
  assert.equal(await recoverChatAnswer(input, runtime, {}, models), null);
  assert.equal(calls, 3);
});

test("grounding binds citations to actual excerpts and rejects invented or changed numbers", () => {
  assert.equal(wantsEvidence(input), true);
  assert.equal(
    wantsEvidence({ ...input, message: "Как решить уравнение?" }),
    false,
  );
  const sources = JSON.parse(
    verificationRequest(input, "qwen3.5:9b").prompt,
  ).sources;
  assert.equal(sources[0].id, "D1.1");
  const raw = {
    status: "supported",
    claims: [
      {
        statement: "Первый тур длится 30 минут.",
        sourceId: "D1.1",
        quote: "Первый тур длится 30 минут.",
      },
      {
        statement: "Второй тур длится 300 минут.",
        sourceId: "D2.1",
        quote: "Второй тур длится 20 минут.",
      },
      {
        statement: "Третий тур длится 30 минут.",
        sourceId: "D3.1",
        quote: "Третий тур длится 30 минут.",
      },
      {
        statement: "Первый тур длится 30 минут.",
        sourceId: "D2.1",
        quote: "Первый тур длится 30 минут.",
      },
    ],
  };
  const result = readEvidence(raw, input);
  assert.equal(result.status, "partial");
  assert.deepEqual(result.citations, [
    {
      title: "Условный регламент",
      locator: "с. 2",
      quote: "Первый тур длится 30 минут.",
    },
  ]);
  assert.doesNotMatch(result.text, /300 минут|Третий/);
  assert.equal(readEvidence(null, input).status, "unverified");
});

test("a specific question about a scan focuses on the relevant recognized line", () => {
  const message = "Сколько участников указано в скане? Процитируй строку из приложенного скана.";
  const attachments = attachScanExcerpts([
    { sourceId: "source_word1", title: "Текст.docx", excerpts: [{ locator: "абз. 1", text: "Участники: 26 человек." }] },
    { sourceId: "source_scan1", title: "Скан.pdf", excerpts: [] },
  ], [{
    id: "source_scan1",
    excerpts: [{ locator: "с. 1 (распознано)", text: "Участники: 18 человек\nВыдано комплектов: 12\nВсего заявок: 21" }],
  }], message);
  const context = { message, attachments };
  const sources = JSON.parse(verificationRequest(context, "local").prompt).sources;
  assert.deepEqual(sources.map(({ title, text }) => [title, text]), [["Скан.pdf", "Участники: 18 человек"]]);
  const confirmed = readEvidence({ status: "supported", claims: [{
    statement: "В скане указано 18 участников.",
    sourceId: sources[0].id,
    quote: "Участники: 18 человек",
  }] }, context);
  assert.equal(confirmed.citations[0]?.title, "Скан.pdf");
});

test("official evidence keeps only links in trusted source metadata and excludes catalogue cards", () => {
  const official = {
    message: "Уточни требование ФГОС и приведи цитату.",
    attachments: [
      {
        title: "Условная методичка",
        excerpts: [{ text: "Рабочий стол очищают перед занятием." }],
      },
      {
        title: "Условный стандарт",
        kind: "standard",
        url: "https://edu.gov.ru/standard.pdf",
        excerpts: [
          { locator: "с. 12", text: "Рабочий стол очищают перед занятием." },
        ],
      },
      {
        title: "Условный каталог",
        kind: "catalog",
        url: "https://edu.gov.ru/catalog",
        excerpts: [{ text: "Рабочий стол очищают перед занятием." }],
      },
    ],
  };
  const raw = {
    status: "supported",
    claims: [
      {
        statement: "Рабочий стол очищают перед занятием.",
        quote: "Рабочий стол очищают перед занятием.",
        sourceId: "D2.1",
        url: "https://example.org/fabricated",
      },
    ],
  };
  const citations = readEvidence(raw, official).citations;
  assert.equal(citations[0].url, "https://edu.gov.ru/standard.pdf");
  assert.equal(
    readEvidence(
      { ...raw, claims: [{ ...raw.claims[0], sourceId: "D3.1" }] },
      official,
    ).status,
    "unverified",
  );
  assert.equal(
    readEvidence(
      { ...raw, claims: [{ ...raw.claims[0], sourceId: "D1.1" }] },
      official,
    ).status,
    "partial",
  );
});

test("visual quality fixtures keep balanced development and held-out rubrics", () => {
  for (const cases of [diagramQualityCases, illustrationQualityCases]) {
    assert.equal(
      cases.filter((entry) => entry.split === "development").length,
      10,
    );
    assert.equal(cases.filter((entry) => entry.split === "sealed").length, 10);
    assert.equal(new Set(cases.map((entry) => entry.prompt)).size, 20);
  }
  assert.ok(
    diagramQualityCases.some((entry) =>
      entry.expected.values?.some((value) => value < 0),
    ),
  );
  assert.ok(
    illustrationQualityCases.some((entry) => entry.expected.count === 3),
  );
});

test("retrieval ranks phrase and number matches and exposes zero evidence without fallback", () => {
  const document = {
    title: "Материал",
    pages: [
      {
        locator: "с. 1",
        text: "Первый тур длится 12 минут. Условия других этапов обсуждаются позднее.",
      },
      {
        locator: "с. 2",
        text: "Второй этап включает 12 вопросов. Первый тур по иному формату будет подготовлен позднее.",
      },
      {
        locator: "с. 3",
        text: "Заключение и общее обсуждение формата проведения.",
      },
    ],
  };
  assert.equal(
    retrieveExcerpts(document, "Первый тур длится 12 минут", 1)[0].locator,
    "с. 1",
  );
  assert.deepEqual(
    retrieveExcerpts(document, "Термодинамическое равновесие", 2, {
      allowFallback: false,
    }),
    [],
  );
});

const savedDocument = {
  format: "html",
  title: "Методичка",
  summary: "Учебный пример",
  sections: [
    { heading: "Исходные сведения", paragraphs: ["Сумма — 30."], bullets: [] },
  ],
};

test("repair changes the one invalid document section and preserves earlier text", () => {
  const raw = {
    ...savedDocument,
    sections: [
      ...savedDocument.sections,
      {
        heading: "Значения",
        paragraphs: [],
        bullets: [],
        table: { headers: ["Тур", "Минуты"], rows: [["Первый"]] },
      },
    ],
  };
  const request = artifactRepairRequest(input, "qwen3.5:9b", "html", raw);
  assert.equal(JSON.parse(request.prompt).sectionNumber, 2);
  assert.equal(request.format.properties.sections, undefined);
  const repair = {
    ...raw.sections[1],
    table: { headers: ["Тур", "Минуты"], rows: [["Первый", "30"]] },
  };
  const artifact = applyArtifactRepair(raw, repair, "html");
  assert.deepEqual(artifact.sections[0], savedDocument.sections[0]);
  assert.equal(artifact.sections[1].table.rows[0][1], "30");
  assert.equal(
    artifactRepairRequest(input, "qwen3.5:9b", "html", {
      ...raw,
      sections: [raw.sections[1], raw.sections[1]],
    }),
    null,
  );
});

const question = {
  title: "Расписание",
  type: "single_choice",
  prompt: "В какой день в расписании начинается первый учебный тур?",
  items: ["В понедельник", "Во вторник", "В среду", "В пятницу"],
  targets: [],
  answer: [0],
  explanation: "Согласно расписанию, первый тур назначен на понедельник.",
};

test("generated work retains explicit points and exposes duplicates in separate blocks", () => {
  const plan = resolveWorkPlan(
    {
      state: "plan",
      title: "Тест",
      placement: "new_rounds",
      groups: ["Первый тур", "Второй тур"].map((title) => ({
        title,
        topic: title,
        format: "test",
        count: 1,
      })),
    },
    {
      instruction:
        "Составь тест. За каждый вопрос по 5 баллов, всего 10 баллов.",
      replies: [],
    },
  );
  // The per-question field and exact total survive the worker/server wire profile.
  assert.equal(plan.maxScore, 5);
  assert.equal(plan.totalScore, 10);
  const raw = [
    { questions: [question], reviewed: true },
    { questions: [question], reviewed: false },
  ];
  const work = readWorkResult(raw, plan, [{ sources: [] }, { sources: [] }]);
  assert.equal(work.groups[0].questions[0].maxScore, 5);
  assert.equal(work.groups[1].issues[0].index, 0);
  assert.equal(work.warnings, undefined);
  const wrong = readWorkResult(raw, { ...plan, totalScore: 15 }, [
    { sources: [] },
    { sources: [] },
  ]);
  assert.match(wrong.warnings[0], /распределения/);
});

test("work export preserves draft text and scoring and offers a student copy", async () => {
  const work = {
    title: "Проверка",
    groups: [
      {
        title: "Тур 1",
        instructions: "Ответьте на вопрос.",
        questions: [{ ...question, maxScore: 4 }],
      },
    ],
  };
  const teacher = artifactFromWork(work, "docx");
  assert.equal(teacher.sections[0].paragraphs[0], "Ответьте на вопрос.");
  assert.match(teacher.sections[0].paragraphs[1], /4 балл/);
  assert.match(teacher.sections[0].paragraphs[2], /В пятницу/);
  assert.equal(teacher.sections.at(-1).bullets[0], "1. А");
  const document = await artifactDownload(teacher);
  const body = strFromU8(unzipSync(document.bytes)["word/document.xml"]);
  assert.match(body, /В какой день/);
  const student = artifactFromWork(work, "html", { includeKeys: false });
  assert.equal(student.sections.length, 1);
  assert.doesNotMatch(
    new TextDecoder().decode((await artifactDownload(student)).bytes),
    /Ключи для преподавателя/,
  );
});

test("HTML embeds provider PNG only and HTML and Word render bounded formulas", async () => {
  const safePng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+a4cAAAAASUVORK5CYII=",
    "base64",
  );
  const formula = {
    ...savedDocument,
    sections: [
      {
        heading: "Дроби",
        bullets: [],
        paragraphs: ["Вычислите \\(\\frac{1}{3}\\)."],
      },
    ],
  };
  const html = new TextDecoder().decode(
    (await artifactDownload(formula, { png: safePng })).bytes,
  );
  assert.match(html, /img-src data:/);
  assert.match(html, /src="data:image\/png;base64,iVBORw0KGgo/);
  assert.match(html, /<mfrac>/);
  await assert.rejects(
    artifactDownload(formula, { png: Buffer.alloc(70) }),
    /PNG/,
  );
  const word = await artifactDownload({ ...formula, format: "docx" });
  const body = strFromU8(unzipSync(word.bytes)["word/document.xml"]);
  assert.match(body, /<m:oMath>.*<m:f>/);
});
