import test from "node:test";
import assert from "node:assert/strict";
import {
  cabinetContext,
  readCabinetResult,
} from "../server/assistant-cabinet.mjs";
import {
  cabinetInput,
  cabinetFormat,
} from "../ops/windows-assistant/openai-cabinet.mjs";
import {
  planMarks,
  assessmentInRequest,
  groupInRequest,
} from "../shared/chef-marks.mjs";

test("chef sends bounded same-thread exchanges only, and requires explicit document selection", () => {
  const messages = Array.from({ length: 10 }, (_, i) => [
    { role: "user", text: "Задача " + i, openai: true, teacher: "hidden" },
    {
      role: "assistant",
      text: "Ответ " + i,
      openai: true,
      projects: [{ id: "hidden" }],
    },
  ]).flat();
  messages.push(
    { role: "user", text: "hidden" },
    { role: "assistant", text: "hidden" },
  );
  const materials = [
    {
      title: "hidden.docx",
      pages: [{ text: "Сила измеряется в ньютонах.", locator: "с. 1" }],
    },
  ];
  const local = { messages, materials };
  const filtered = cabinetContext(local, [], "recent", "Ещё один пример");
  assert.equal(filtered.memory.length, 12);
  assert.equal(filtered.memory[0].text, "Задача 4");
  assert.deepEqual(filtered.documents, []);
  assert.doesNotMatch(cabinetInput("Повтори", filtered), /hidden/u);
  const one = cabinetContext(local, [], "fresh-files", "Пример");
  assert.deepEqual(one.memory, []);
  assert.doesNotMatch(cabinetInput("Дай пример", one), /hidden/u);
  assert.match(one.documents[0], /ньютонах/u);
  assert.equal(cabinetInput("Пример", { ...one, roster: "hidden" }), null);
  assert.equal(cabinetInput("Пример", { ...one, memory: messages }), null);
  assert.equal(cabinetFormat.strict, true);
  assert.throws(() => cabinetContext(local, materials, "recent", "Пример"));
  assert.throws(() =>
    cabinetContext(local, [], "recent", "ФИО студентов и оценки"),
  );
  for (const page of [
    { text: "скан", ocrPage: 1 },
    { text: "я".repeat(60001) },
    { text: "Bearer " + "x".repeat(30) },
  ]) {
    assert.throws(() =>
      cabinetContext(local, [{ pages: [page] }], "recent-files", "Пример"),
    );
  }
});

test("checked drafts have local IDs and keys, no provider commands or malformed assignments", () => {
  const q = {
    type: "matching",
    prompt: "Сопоставьте величину и единицу.",
    items: ["Сила", "Работа"],
    targets: ["Джоуль", "Ньютон"],
    answer: [1, 0],
    points: 2,
    explanation: "Силу измеряют в ньютонах.",
  };
  const result = {
    kind: "exam",
    title: "Физика",
    text: "Работа по физике.",
    sections: [],
    rounds: [{ title: "Величины", minutes: 20, questions: [q] }],
  };
  for (const kind of ["exam", "test", "olympiad"]) {
    const checked = readCabinetResult(
      { ...result, kind, owner: "hidden", id: "hidden" },
      "Составь работу",
    );
    assert.equal(checked.count, 1);
    assert.doesNotMatch(JSON.stringify(checked), /hidden/u);
  }
  for (const change of [
    { answer: [2, 0] },
    { answer: [1, 1] },
    { items: ["сила", "Сила"] },
    { type: "publish" },
    { points: -1 },
  ]) {
    const invalid = structuredClone(result);
    Object.assign(invalid.rounds[0].questions[0], change);
    assert.equal(readCabinetResult(invalid, "Сделай экзамен"), null);
  }
  const doc = readCabinetResult(
    {
      ...result,
      kind: "docx",
      rounds: [],
      sections: [
        { heading: "Величины", paragraphs: ["Сила и работа."], bullets: [] },
      ],
    },
    "Подготовь Word",
  );
  assert.equal(doc.artifact.format, "docx");
  assert.equal(doc.work, undefined);
});

test("helper preserves skipped students, previews replacements, validates tickets and semester columns", () => {
  assert.equal(
    groupInRequest("Создай ведомость 1пкд23", ["1-ПКД-23", "ПКД-23"]),
    "1-ПКД-23",
  );
  assert.equal(groupInRequest("1пкд23 или 1тк24", ["1-ПКД-23", "1-ТК-24"]), "");
  assert.equal(assessmentInRequest("сделай дифзачет"), "differentiated");
  const rows = ["Первый", "Второй", "Третий"].map((name) => ({
    name,
    ticket: "1",
    grade: "3",
  }));
  const args = {
    raw: "Вставь оценки 4 — Н/А",
    rows,
    first: 1,
    type: "exam",
    kind: "grades",
  };
  const { changes, next } = planMarks(args);
  assert.deepEqual(
    changes.map((r) => r.index),
    [1, 3],
  );
  assert.deepEqual(
    next.map((r) => r.grade),
    ["4", "3", "unattested"],
  );
  assert.ok(rows.every((r) => r.grade === "3"));
  assert.deepEqual(
    planMarks({
      ...args,
      first: 2,
      kind: "both",
      raw: "21\t4\n22\t5",
    }).next.map((r) => r.ticket),
    ["1", "21", "22"],
  );
  assert.throws(() => planMarks({ ...args, raw: "5 4 4 5" }));
  assert.throws(() => planMarks({ ...args, raw: "5 7" }));
  const semester = {
    ...args,
    kind: "semester",
    column: 1,
    rows: rows.map((r) => ({ name: r.name, marks: ["3", "4"] })),
    raw: "5\t\tН/А",
  };
  assert.deepEqual(
    planMarks(semester).next.map((r) => r.marks),
    [
      ["3", "5"],
      ["3", "4"],
      ["3", "н/а"],
    ],
  );
  assert.throws(() => planMarks({ ...semester, column: 2 }));
});
