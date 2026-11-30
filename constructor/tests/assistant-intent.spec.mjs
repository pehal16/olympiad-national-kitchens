import assert from "node:assert/strict";
import test from "node:test";
import {
  developmentIntents,
  holdoutIntents,
} from "../scripts/assistant-intent-cases.mjs";
import {
  explicitIntent,
  intentRequest,
  readIntent,
} from "../shared/assistant-intent.mjs";

test("unambiguous teacher commands preserve the request, formats, negations and target", () => {
  for (const fixture of [...developmentIntents, ...holdoutIntents]) {
    const actual = explicitIntent(fixture.input);
    if (fixture.fast || actual)
      assert.deepEqual(actual, fixture.expected, fixture.input.message);
  }
});

test("the routing corpus has independent development and held-out examples", () => {
  assert.equal(developmentIntents.length, 40);
  assert.equal(holdoutIntents.length, 40);
  assert.equal(
    new Set(
      [...developmentIntents, ...holdoutIntents].map(
        ({ input }) => input.message,
      ),
    ).size,
    80,
  );
});

test("strict residual routing enforces the same boundaries as direct routing", () => {
  for (const fixture of [...developmentIntents, ...holdoutIntents]) {
    const normalized = readIntent(
      {
        exportFormat: "",
        includeImage: false,
        reviseImage: false,
        ...fixture.expected,
      },
      fixture.input,
    );
    assert.deepEqual(normalized, fixture.expected, fixture.input.message);
  }
  assert.equal(
    readIntent({ action: "publish" }, { message: "Опубликуй." }),
    null,
  );
  assert.equal(
    readIntent(
      { action: "artifact", format: "exe" },
      { message: "Нужен материал." },
    ),
    null,
  );
  assert.equal(
    readIntent(
      { action: "image", reviseImage: "yes" },
      { message: "Нужен материал." },
    ),
    null,
  );
  assert.deepEqual(
    readIntent(
      { action: "artifact", format: "html" },
      { message: "Составь экзамен по физике. Не делай HTML." },
    ),
    { action: "create", format: "" },
  );
  assert.deepEqual(
    readIntent(
      { action: "artifact", format: "html", includeImage: true },
      { message: "Готовлюсь к уроку, нужен файл HTML без рисунков." },
    ),
    { action: "artifact", format: "html" },
  );
  assert.deepEqual(
    readIntent(
      { action: "create", exportFormat: "md", projectId: "untrusted" },
      { message: "Я хочу учебную работу про механику." },
    ),
    { action: "create", format: "" },
  );
  assert.deepEqual(
    explicitIntent({ message: "Составь тест по основам Word и HTML." }),
    { action: "create", format: "" },
  );
  assert.deepEqual(
    explicitIntent({ message: "Составь тест по работе в Word." }),
    { action: "create", format: "" },
  );
  assert.deepEqual(
    readIntent(
      { action: "image", reviseImage: true },
      { message: "Замени фон." },
    ),
    { action: "chat", format: "" },
  );
});

test("the model router receives limited context and compact result metadata", () => {
  const request = intentRequest(
    {
      message: "Теперь сократи раздел",
      history: Array.from({ length: 30 }, (_, i) => ({
        role: "user",
        text: (i < 22 ? "expired" : "recent").repeat(200),
      })),
      attachments: [
        { title: "Памятка.txt", excerpts: [{ text: "privateAttachment" }] },
      ],
      previousArtifact: {
        format: "html",
        title: "Памятка",
        sections: ["privateArtifact"],
      },
      previousPicture: { bytes: "privateImage" },
      previousWork: {
        state: "draft",
        title: "Обыкновенные дроби",
        instruction: "Составь три вопроса",
        groups: [{ title: "Дроби", topic: "дроби", format: "test", count: 3 }],
        answers: ["privateAnswerKey"],
      },
      clarification: {
        kind: "work",
        instruction: "Подготовь 3 вопроса.",
        question: "По какой теме?",
        replies: [],
      },
      imageScope: { owner: "privateOwner" },
    },
    "fixture-model",
  );
  assert.equal(request.format.additionalProperties, false);
  const context = JSON.parse(request.prompt);
  assert.equal(context.history.length, 8);
  assert.ok(context.history.every(({ text }) => text.length <= 1000));
  assert.equal(context.previousPicture, true);
  assert.equal(context.previousArtifact.format, "html");
  assert.equal(context.previousWork.groups[0].count, 3);
  assert.equal(context.clarification.question, "По какой теме?");
  assert.doesNotMatch(request.prompt, /private|expired/);
});
