import assert from "node:assert/strict";
import test from "node:test";
import {
  continueWork,
  resolveWorkPlan,
  workQuestionsRequest,
} from "../shared/assistant-work.mjs";

const firstRequest = "Подготовь 3 вопроса для зачёта.";
const group = {
  title: "Сравнение дробей",
  topic: "сравнение обыкновенных дробей",
  format: "test",
  count: 3,
  workTitle: "Зачёт по дробям",
};
const previousWork = {
  state: "draft",
  action: "create",
  instruction: firstRequest,
  profile: "test",
  title: group.workTitle,
  maxScore: 4,
  groups: [group],
};

test("a count for an assessment without a topic asks only for the topic, then keeps the count", () => {
  const input = { instruction: firstRequest, replies: [], lectures: [] };
  assert.deepEqual(resolveWorkPlan(null, input), {
    state: "clarify",
    question: "По какой теме подготовить работу?",
  });

  const plan = resolveWorkPlan(null, {
    ...input,
    replies: ["По сравнению обыкновенных дробей, для первого курса."],
  });
  assert.equal(plan.state, "plan");
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].count, 3);
  assert.match(plan.groups[0].topic, /сравнению обыкновенных дробей/iu);
});

test("a same-topic correction preserves the group and grading while changing the question count", () => {
  const message =
    "Та же тема. Теперь сделай два вопроса вместо трёх и сохрани в Word для студентов без ответов.";
  const result = continueWork({ message, previousWork });
  assert.equal(result.action, "create");
  assert.equal(result.workContinuation.mode, "revise");
  assert.equal(result.instruction, message);
  const input = {
    instruction: message,
    replies: [],
    previousWork,
    workContinuation: result.workContinuation,
  };
  const plan = resolveWorkPlan({ state: "clarify", question: "Какая тема?" }, input);
  assert.equal(plan.state, "plan");
  assert.equal(plan.groups[0].count, 2);
  assert.equal(plan.groups[0].topic, group.topic);
  assert.equal(plan.maxScore, 4);
  const request = JSON.parse(
    workQuestionsRequest(input, plan.groups[0], [], "fixture-model").prompt,
  );
  assert.equal(request.instruction, message);
  assert.equal(request.priorInstruction, firstRequest);
});

test("short additions create only the new questions and respect the chosen project", () => {
  const message = "Добавь туда ещё два вопроса.";
  const drafts = continueWork({ message, previousWork });
  assert.equal(drafts.action, "create");
  assert.equal(drafts.workContinuation.mode, "append");
  assert.equal(drafts.workContinuation.groups[0].count, 2);
  assert.equal(drafts.workContinuation.groups[0].topic, group.topic);

  const saved = {
    ...previousWork,
    state: "saved",
    projectId: "own-project",
    roundId: "own-round",
  };
  const result = continueWork({ message, previousWork: saved });
  assert.equal(result.action, "add");
  assert.equal(result.projectId, "own-project");
  assert.equal(result.roundId, "own-round");
  assert.equal(
    continueWork({ message, previousWork: saved, currentProjectId: "other" }),
    null,
  );
});

test("a new full request and an answer to clarification are interpreted independently", () => {
  assert.equal(
    continueWork({ message: "Сделай 8 вопросов по химии.", previousWork }),
    null,
  );
  assert.equal(
    continueWork({
      message: "8",
      previousWork,
      clarification: { instruction: "Другая тема" },
    }),
    null,
  );
  const another = continueWork({
    message: "Сделай такой же тест по пропорциям.",
    previousWork,
  });
  assert.equal(another.workContinuation.mode, "repeat");
  assert.equal(another.workContinuation.groups[0].count, 3);
  assert.equal(another.workContinuation.groups[0].topic, "пропорциям");
});
