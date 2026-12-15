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

test("truth-value exercises and ambiguous or mis-keyed English prompts cannot pass on a model vote alone", () => {
  const sentence = "Marketing connects producers with consumers.";
  const docs = [
    {
      title: "English.pdf",
      pages: [
        {
          locator: "1",
          text:
            sentence + " Write T (True) or F (False). Planets orbit the Moon.",
        },
      ],
    },
  ];
  const plan = { count: 1, english: true };
  const base = {
    ...question,
    prompt: "Marketing connects producers with ____.",
    quote: sentence,
    options: ["consumers", "weather", "prices", "robots"],
  };
  const approved = (changes) =>
    readBank({ notes, questions: [{ ...base, ...changes }] }, docs, plan).work;
  assert.equal(approved({}).groups[0].questions.length, 1);
  assert.equal(
    approved({
      quote: "Planets orbit the Moon.",
      prompt: "Planets orbit the ____.",
      options: ["Moon", "Sun", "stars", "Earth"],
    }),
    undefined,
  );
  assert.equal(
    approved({
      prompt: "Marketing connects producers with ____.",
      options: ["people", "mayors", "firms", "brands"],
    }),
    undefined,
  );
  assert.equal(
    approved({ prompt: "According to the text, who benefits from marketing?" }),
    undefined,
  );
  assert.equal(
    approved({
      prompt: "How many consumers are there?",
      options: ["More than 10", "More than 20", "More than 50", "More than 90"],
    }),
    undefined,
  );
});
test("the English reviewer solves a gap without seeing the source sentence or the draft key", async () => {
  const sentence = "Marketing connects producers with consumers.";
  const docs = [
    { title: "English.pdf", pages: [{ locator: "1", text: sentence }] },
  ];
  const bank = { count: 1, english: true };
  const result = await buildBank(
    { bank, message: "Make a test" },
    docs,
    [],
    {
      signal: new AbortController().signal,
      deadline: Date.now() + 60000,
      setStage() {},
    },
    async (name, system, data) => {
      if (name === "study") return { notes };
      if (name === "draft")
        return {
          questions: [
            {
              source: 1,
              prompt: "Marketing connects producers with ____.",
              options: ["consumers", "weather", "prices", "robots"],
              correct: 1,
            },
          ],
        };
      const item = data.questions[0];
      assert.equal(item.quote, undefined);
      assert.equal(item.correct, undefined);
      assert.equal(item.options[3], "consumers");
      return {
        checks: [
          {
            ...correct,
            correct: 4,
            index: 1,
            reason: "Marketing connects producers with consumers.",
          },
        ],
      };
    },
  );
  assert.equal(readBank(result, docs, bank).work.groups[0].questions.length, 1);
});

test("drafting ignores duplicate passages despite spacing and different question instructions", async () => {
  const a = "The customer buys goods at the supermarket.";
  const b = "Distribution connects producers with consumers.";
  const docs = [
    {
      title: "English.pdf",
      pages: [{ locator: "1", text: [a, a.replace(".", " ."), b].join(" ") }],
    },
  ];
  const bank = { count: 2, english: true };
  let drafts = 0;
  const result = await buildBank(
    { bank, message: "Prepare a test" },
    docs,
    [],
    {
      signal: new AbortController().signal,
      deadline: Date.now() + 60000,
      setStage() {},
    },
    async (name, system, data) => {
      if (name === "study") return { notes };
      if (name === "draft") {
        drafts++;
        assert.deepEqual(
          data.sources.map((s) => s.text),
          drafts === 1 ? [a, b] : [b],
        );
        if (drafts === 1)
          return {
            questions: [
              "Choose the correct word: ",
              "Complete the sentence: ",
            ].map((prefix) => ({
              source: 1,
              prompt: prefix + "The customer buys goods at the ____.",
              options: ["supermarket", "air", "food", "water"],
              correct: 1,
            })),
          };
        return {
          questions: [
            {
              source: 1,
              prompt: "Distribution connects producers with ____.",
              options: ["consumers", "weather", "prices", "robots"],
              correct: 1,
            },
          ],
        };
      }
      assert.equal(data.questions.length, 1);
      return {
        checks: [
          { ...correct, correct: 4, index: 1, reason: drafts === 1 ? a : b },
        ],
      };
    },
  );
  assert.equal(drafts, 2);
  assert.deepEqual(
    result.questions.map((q) => q.quote),
    [a, b],
  );
});

test("a direct English item needs both a student-only solution and an independent source check", async () => {
  const quote = "An architect designs buildings.";
  const docs = [
    { title: "English.pdf", pages: [{ locator: "1", text: quote }] },
  ];
  const bank = { count: 1, english: true };
  for (const blindKey of [0, 1, 3]) {
    let sourceChecks = 0;
    const result = await buildBank(
      { bank, message: "Prepare a test" },
      docs,
      [],
      {
        signal: new AbortController().signal,
        deadline: Date.now() + 60000,
        setStage() {},
      },
      async (name, system, data) => {
        if (name === "study") return { notes };
        if (name === "draft")
          return {
            questions: [
              {
                source: 1,
                prompt: "Who designs buildings?",
                options: ["An architect", "A waiter", "A doctor", "A musician"],
                correct: 1,
              },
            ],
          };
        const item = data.questions[0];
        assert.equal(item.correct, undefined);
        if (!item.quote) {
          assert.equal(item.options[2], "An architect");
          return {
            checks: [
              { index: 1, correct: blindKey, reason: "Independent answer." },
            ],
          };
        }
        sourceChecks++;
        assert.equal(item.options[3], "An architect");
        return {
          checks: [{ ...correct, correct: 4, index: 1, reason: quote }],
        };
      },
    );
    assert.equal(sourceChecks, blindKey === 3 ? 1 : 0);
    assert.equal(result.questions.length, sourceChecks);
  }
});
