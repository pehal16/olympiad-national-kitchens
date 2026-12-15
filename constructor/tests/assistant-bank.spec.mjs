import assert from "node:assert/strict";
import test from "node:test";
import {
  bankRequest,
  bankSections,
  buildBank,
  readBank,
} from "../shared/assistant-bank.mjs";

const quote = "Температуру воздуха измеряют термометром.";
const page = { locator: "с. 1", text: quote };
const documents = [{ title: "Лекция.pdf", pages: [page] }];
const notes = [{ id: 1, topic: "Температура", usable: true }];
const correct = {
  clear: true,
  unique: true,
  grounded: true,
  correct: 1,
  reason: quote,
};
const question = {
  id: 1,
  prompt: "Каким прибором измеряют температуру воздуха?",
  options: ["Термометром", "Барометром", "Линейкой", "Весами"],
  correct: 1,
  quote,
  check: correct,
};

test("bank and study commands are separate from regular chat and comparisons", () => {
  for (const [message, count] of [
    ["Составь банк заданий из 3 вопросов в Word", 3],
    ["Сделай банк из пяти вопросов", 5],
    ["Собери банк из 40 тестовых заданий", 40],
    ["Сделай тест по загруженному ФОС на 7 вопросов", 7],
    ["Сформируй банк заданий", 10],
    ["Изучи все страницы приложенного КИМ", 0],
  ])
    assert.equal(bankRequest(message, true)?.count, count, message);
  assert.equal(
    bankRequest("А теперь подготовь 12 вопросов", true, false, true).count,
    12,
  );
  assert.ok(bankRequest("Составь банк из 41 вопроса", true).invalid);
  assert.equal(bankRequest("Составь банк заданий", false), null);
  for (const message of [
    "Расскажи о фотосинтезе",
    "Сверь данные семестра",
    "Как создать банк заданий?",
    "Изучи файл и ответь, сколько студентов?",
    "Составь интерактив по материалу",
    "Сделай тест про математику",
  ])
    assert.equal(bankRequest(message, true), null);
});

test("long pages, DOCX and the last of sixteen scans remain available without excerpt selection", () => {
  const sources = [
    {
      title: "ФОС.docx",
      pages: Array.from({ length: 50 }, (_, i) => ({
        locator: "абз. " + (i + 1),
        text: "Абзац номер " + (i + 1),
      })),
    },
    {
      title: "Лекция.pdf",
      pages: [{ ...page, text: "Введение ".repeat(1100) + quote }],
    },
    {
      sourceId: "scan",
      title: "КИМ.pdf",
      pages: Array.from({ length: 16 }, (_, i) => ({
        locator: "с. " + (i + 1),
        text: "",
        ocrPage: i + 1,
      })),
    },
  ];
  const scans = [
    {
      id: "scan",
      pages: sources[2].pages.map(({ ocrPage }) => ({
        page: ocrPage,
        text: quote,
      })),
    },
  ];
  const { sections } = bankSections(sources, scans);
  assert.ok(sections[0].locator.includes("абз. 50"));
  assert.ok(sections.some((p) => p.file === 1 && p.text.endsWith(quote)));
  assert.equal(sections.at(-1).locator, "с. 16 (распознано)");
  const value = {
    scans,
    notes: sections.map(({ id }) => ({ ...notes[0], id })),
    questions: [{ ...question, id: sections.at(-1).id }],
  };
  const result = readBank(value, sources, 1);
  assert.equal(
    result.work.groups[0].questions[0].evidence.locator,
    "с. 16 (распознано)",
  );
  assert.equal(result.study.outline.length, sections.length);
  scans[0].pages.pop();
  const partial = readBank(value, sources, 1);
  assert.match(partial.text, /с\. 16/u);
  assert.equal(partial.work, undefined);
});

test("no bank if a section is missed, including a late body page", () => {
  const result = readBank(
    { notes, questions: [question] },
    [{ ...documents[0], pages: [page, { ...page, locator: "с. 88" }] }],
    1,
  );
  assert.equal(result.work, undefined);
  assert.match(result.text, /с\. 88/u);
});

test("bank rejects wrong, unreviewed, ambiguous, unsupported and repeated items individually", () => {
  const check = (q) => readBank({ notes, questions: [q] }, documents, 1).work;
  for (const field of ["clear", "unique", "grounded"])
    assert.ok(!check({ ...question, check: { ...correct, [field]: false } }));
  assert.ok(!check({ ...question, check: null }));
  assert.ok(
    !check({
      ...question,
      prompt: "В каком приборе измеряют температуру воды?",
    }),
  );
  assert.ok(!check({ ...question, correct: 2 }));
  assert.ok(
    !check({ ...question, quote: "Придуманное подтверждение для ответа." }),
  );
  assert.ok(
    !check({
      ...question,
      options: ["Термометром", "Ветром", "Ветром.", "Весами"],
    }),
  );
  assert.ok(
    !check({
      ...question,
      options: ["Барометром", "Рулеткой", "Ветром", "Весами"],
    }),
  );
  const partial = readBank(
    {
      notes,
      questions: [question, question, { ...question, check: undefined }],
    },
    documents,
    3,
  );
  assert.equal(partial.work.groups[0].questions.length, 1);
  assert.match(partial.text, /1 из 3/u);
  const item = partial.work.groups[0].questions[0];
  assert.equal(item.evidence.quote, quote);
  assert.equal(item.items[item.answer[0]], "Термометром");
});

test("a failed independent check triggers replacement with a new blind review", async () => {
  let checks = 0;
  const result = await buildBank(
    { bank: { count: 1 }, message: "Собери банк из 1 задания" },
    documents,
    [],
    {
      signal: new AbortController().signal,
      deadline: Date.now() + 10000,
      setStage() {},
    },
    async (stage, system, payload) => {
      if (stage === "study") return { notes: [{ ...notes[0], usable: false }] };
      if (stage === "draft") return { questions: [question] };
      assert.equal(stage, "verify");
      assert.ok(!Object.hasOwn(payload, "correct"));
      assert.notDeepEqual(payload.options, question.options);
      return {
        ...correct,
        correct: payload.options.indexOf(question.options[0]) + 1,
        unique: ++checks > 1,
      };
    },
  );
  assert.equal(checks, 2);
  assert.equal(result.notes[0].usable, true);
  assert.equal(
    readBank(result, documents, 1).work.groups[0].questions.length,
    1,
  );
});

import { priorStudy } from "../shared/assistant-bank.mjs";
import { assistantRounds } from "../shared/authoring.js";

test("retain student level, language, duration and the requested mix, without counting options or time", () => {
  const en = [
    {
      title: "English.pdf",
      pages: [
        {
          locator: "1",
          text: "English for learners. Workers exchange information with their colleagues.",
        },
      ],
    },
  ];
  const plan = bankRequest(
    "Сделай 40 тестов с 4 вариантами ответа, время выполнения 30 минут, уровень языка А-2-В1",
    true,
    true,
    false,
    en,
  );
  assert.deepEqual(plan, {
    count: 40,
    minutes: 30,
    level: "A2–B1",
    english: true,
    invalid: false,
  });
  assert.equal(
    bankRequest("Сделай на русском 4 теста по документу", true, true, false, en)
      .english,
    undefined,
  );
  for (const command of [
    "Сделай 5 тестовых заданий, и 5 вопросов с развёрнутым ответом по лекциям",
    "10 вопросов, из них 5 открытых",
    "5 с выбором и 5 с развёрнутым",
    "Составь 5 тестов и пять открытых вопорсов",
  ]) {
    assert.deepEqual(
      bankRequest(command, true, true),
      { count: 10, invalid: false, written: 5 },
      command,
    );
  }
  assert.equal(
    bankRequest("Сколько из них содержат 5 вопросов?", true, true),
    null,
  );
  assert.ok(
    bankRequest("Сделай 39 тестов и 3 открытых вопроса", true, true).invalid,
  );
  assert.ok(
    bankRequest("Сделай 5 вопросов, из них 7 открытых", true, true).invalid,
  );
});

test("repeat uses only the same file IDs and new prompts still undergo a second review", async () => {
  const text =
    "Термометр устанавливают в тени, чтобы солнце не нагревало прибор.";
  const docs = [
    {
      ...documents[0],
      sourceId: "file-a",
      pages: [{ ...page, text: quote + " " + text }],
    },
  ];
  const outline = [
    { file: 0, locator: "с. 1", topic: "Наблюдения за погодой", usable: true },
  ];
  const thread = {
    messages: [{ sources: [{ id: "file-a" }] }, { study: { outline } }],
  };
  assert.equal(priorStudy(thread, [{ ...docs[0], sourceId: "other" }]), null);
  const bank = { count: 2, written: 1, minutes: 30 };
  const runtime = {
    signal: new AbortController().signal,
    deadline: Date.now() + 60000,
    setStage() {},
    priorStudy: priorStudy(thread, docs),
  };
  const calls = [];
  const result = await buildBank(
    { bank, message: "Тест и развёрнутый вопрос" },
    docs,
    [],
    runtime,
    async (name, system, data, schema) => {
      calls.push(name);
      if (name === "draft") {
        assert.equal(schema.properties.questions.maxItems, 1);
        if (calls.length === 1)
          return {
            questions: [
              {
                source: 1,
                prompt: question.prompt,
                options: question.options,
                correct: 1,
              },
            ],
          };
        return {
          questions: [
            {
              source: data.sources.find((s) => s.text === text).source,
              prompt: "Объясните, почему термометр устанавливают в тени.",
              modelAnswer: "Солнце нагревает прибор и влияет на показания.",
            },
          ],
        };
      }
      assert.equal(name, "verify");
      assert.equal(data.questions[0].correct, undefined);
      return {
        checks: [
          { index: 1, ...correct, correct: data.questions[0].options ? 4 : 0 },
        ],
      };
    },
  );
  assert.deepEqual(calls, ["draft", "verify", "draft", "verify"]);
  const { work } = readBank(result, docs, bank);
  const [round] = assistantRounds(work.groups);
  assert.equal(round.seconds, 1800);
  assert.deepEqual(
    round.questions.map((q) => q.grading),
    ["automatic", "manual"],
  );
  assert.equal(
    round.questions[1].rubric[0].maxScore,
    round.questions[1].maxScore,
  );
  assert.match(round.questions[1].source, /с\. 1/);
  result.questions[1].check.grounded = false;
  assert.equal(readBank(result, docs, bank).work.groups[0].questions.length, 1);
});
