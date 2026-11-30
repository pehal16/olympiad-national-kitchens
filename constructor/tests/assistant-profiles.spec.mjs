import assert from "node:assert/strict";
import test from "node:test";
import {
  isNewWorkRequest,
  readWorkPlan,
  readWorkResult,
  resolveWorkPlan,
  workPlanRequest,
  workProfile,
  workQuestionsRequest,
} from "../shared/assistant-work.mjs";
import { assistantRounds } from "../shared/authoring.js";

test("work profiles recognize creation nouns and retain references for contextual routing", () => {
  assert.equal(workProfile("Составь итоговый экзамен по алгебре"), "exam");
  assert.equal(workProfile("Сделай олимпиаду по арифметике"), "olympiad");
  assert.equal(workProfile("Собери учебный квест по логике"), "quest");
  assert.equal(workProfile("Создай тест по истории олимпиад"), "test");
  assert.equal(workProfile("Составь план подготовки к экзамену"), "");
  assert.equal(workProfile("Сделай таблицу про олимпиаду"), "");
  assert.equal(isNewWorkRequest("Собери учебный квест по логике", true), true);
  assert.equal(isNewWorkRequest("Собери квест по этой теме", true), false);
  assert.equal(isNewWorkRequest("Собери квест", true), false);
  assert.equal(
    isNewWorkRequest("Подготовь три вопроса к текущему экзамену"),
    false,
  );
});

test("an explicit uniform olympiad keeps round and task counts even if the model plan disagrees", () => {
  const instruction =
    "Составь олимпиаду по арифметике: 2 тура по 3 тестовых вопроса.";
  const candidate = {
    state: "plan",
    title: "Арифметика",
    groups: [
      { title: "Лишний блок", topic: "Арифметика", count: 7, format: "test" },
    ],
  };
  const plan = resolveWorkPlan(candidate, { instruction });
  assert.equal(plan.profile, "olympiad");
  assert.deepEqual(
    plan.groups.map(({ title, count, format }) => [title, count, format]),
    [
      ["Тур 1", 3, "test"],
      ["Тур 2", 3, "test"],
    ],
  );
  assert.ok(plan.groups.every((group) => group.instructions));
  assert.equal(
    resolveWorkPlan(null, {
      instruction:
        "Составь олимпиаду по арифметике: два тура, в каждом туре 3 тестовых вопроса.",
    }).groups.length,
    2,
  );
  assert.equal(
    resolveWorkPlan(null, {
      instruction: "Составь олимпиаду по арифметике: 3 тура по 20 заданий.",
    }).state,
    "clarify",
  );
});

test("a quest preserves named stations and participant instructions through native rounds", () => {
  const instruction =
    "Собери учебный квест по логике: 2 станции по 1 интерактивному заданию.";
  const groups = [
    {
      title: "Ключ к архиву",
      topic: "Логика",
      count: 1,
      format: "interactive",
      instructions: "Соберите порядок действий, чтобы открыть архив.",
    },
    {
      title: "Маршрут по архиву",
      topic: "Логика",
      count: 1,
      format: "interactive",
      instructions: "Подберите обозначения к залам архива.",
    },
  ];
  const plan = resolveWorkPlan(
    { state: "plan", title: "Архив логики", groups },
    { instruction },
  );
  assert.equal(plan.profile, "quest");
  assert.deepEqual(
    plan.groups.map(({ title, instructions }) => ({ title, instructions })),
    groups.map(({ title, instructions }) => ({ title, instructions })),
  );
  const question = {
    type: "ordering",
    title: "Порядок аргумента",
    prompt: "Расположите этапы логического доказательства.",
    items: ["Условие", "Основные шаги", "Вывод"],
    targets: [],
    answer: [0, 1, 2],
    explanation: "От условия переходят к доказательству и выводу.",
  };
  const body = groups.map(() => ({ questions: [question], reviewed: true }));
  const result = readWorkResult(
    body,
    readWorkPlan(plan),
    groups.map(() => ({ sources: [] })),
  );
  assert.equal(result.profile, "quest");
  const rounds = assistantRounds(result.groups);
  assert.deepEqual(
    rounds.map((round) => round.instructions),
    groups.map((group) => group.instructions),
  );
  assert.ok(
    rounds.every(
      (round) =>
        round.questions.length === 1 &&
        round.questions[0].key.order.length === 3,
    ),
  );
});

test("a count-only clarification preserves an exam profile and teacher rules reach both prompts", () => {
  const original = {
    instruction: "Составь письменный экзамен.",
    teacherRules: "Для первого курса используйте короткие формулировки.",
  };
  assert.equal(resolveWorkPlan(null, original).state, "clarify");
  const input = { ...original, replies: ["По алгебре."], profile: "exam" };
  const request = workPlanRequest(input, "local");
  const group = {
    count: 1,
    topic: "Алгебра",
    itemType: "single_choice",
    format: "test",
  };
  const questions = workQuestionsRequest(input, group, [], "local");
  assert.equal(JSON.parse(request.prompt).profile, "exam");
  assert.equal(JSON.parse(request.prompt).teacherRules, input.teacherRules);
  assert.equal(JSON.parse(questions.prompt).teacherRules, input.teacherRules);
});
