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
  readWorkBrief,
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

test("a semantic brief keeps quoted topics and exact counts in the native plan", () => {
  const input = {
    message: "Первый курс путается в строении клетки. К паре бы семнадцать коротких карточек с выбором ответа.",
  };
  const group = {
    topicQuote: "строении клетки",
    countQuote: "семнадцать",
    workTitleQuote: "",
    format: "test",
  };
  const brief = (change) => readWorkBrief({ profile: "test", groups: [{ ...group, ...change }] }, input);
  const result = brief({});
  assert.equal(result?.profile, "test");
  assert.deepEqual(result.plan.groups.map(({ topic, count }) => ({ topic, count })), [
    { topic: "строении клетки", count: 17 },
  ]);
  assert.equal(brief({ topicQuote: "фотосинтезе" }), null);
  assert.equal(brief({ countQuote: "пятнадцать" }), null);
  assert.equal(brief({ countQuote: "" })?.plan.groups[0].count, 17);
  assert.equal(brief({ topicQuote: "клет" }), null);
  assert.equal(
    readWorkBrief({ profile: "test", groups: [{ ...group, countQuote: "2" }] }, {
      message: "К занятию для 2 курса нужен материал о строении клетки.",
    }),
    null,
  );
  assert.equal(
    readWorkBrief({ profile: "test", groups: [group] }, {
      message: "Объясни, как самому написать семнадцать карточек о строении клетки.",
    }),
    null,
  );
});

test("one grounded item quantity fills an omitted count, but multiple amounts do not", () => {
  const group = { topicQuote: "По строению клетки", countQuote: "", workTitleQuote: "", format: "test" };
  const model = { profile: "test", groups: [group] };
  const result = readWorkBrief(model, {
    message: "Хочится к концу пары проверачку. По строению клетки, пять пунктов, в каждом выберают один правельный вариант.",
  });
  assert.equal(result?.plan.groups[0]?.topic, "строению клетки");
  assert.equal(result?.plan.groups[0]?.count, 5);
  assert.equal(readWorkBrief(model, {
    message: "По строению клетки, пять пунктов и ещё семь заданий.",
  }), null);
  assert.equal(readWorkBrief({ ...model, groups: [{ ...group, countQuote: "один" }] }, {
    message: "По строению клетки, пять пунктов, в каждом выбирают один правильный вариант.",
  }), null);
});

test("answer-option and work-variant counts are not question counts", () => {
  const group = { topicQuote: "строению клетки", countQuote: "", workTitleQuote: "", format: "test" };
  const model = { profile: "test", groups: [group] };
  const input = { message: "К занятию пригодится проверка по строению клетки. В каждом вопросе 4 варианта, один правильный вариант." };
  assert.equal(readWorkBrief(model, input)?.plan.groups[0].count, 10);
  for (const countQuote of ["4", "один"]) {
    assert.equal(readWorkBrief({ ...model, groups: [{ ...group, countQuote }] }, input), null);
  }
  assert.equal(readWorkBrief({ ...model, groups: [{ ...group, countQuote: "2" }] }, {
    message: "К занятию пригодятся 2 варианта теста по строению клетки.",
  }), null);
});

test("a referenced subject and the number of items survive sentence boundaries", () => {
  const cases = [
    ["Подготовила урок про отрицательные числа. Под него нужен один тест из пяти вопросов.", "отрицательные числа", "пяти", "отрицательные числа", 5],
    ["Нужны задания для самопроверки по растворимости. Всего восемь вопросов.", "по растворимости.", "", "растворимости", 8],
    ["По средствам наблюдения, пожалуйста, накидай 7 коротких вопросов.", "По средствам наблюдения, пожалуйста, накидай", "7", "средствам наблюдения", 7],
    ["Можеш сделать 3 упражнения по классификации организмов?", "классификации организмов?", "3", "классификации организмов", 3],
  ];
  for (const [message, topicQuote, countQuote, topic, count] of cases) {
    const result = readWorkBrief({ profile: "test", groups: [{ topicQuote, countQuote, format: "test", workTitleQuote: "" }] }, { message });
    assert.equal(result?.plan.groups[0].topic, topic, message);
    assert.equal(result?.plan.groups[0].count, count, message);
  }
});

test("a semantic brief uses the current reply and keeps attachment names out of search queries", () => {
  const group = { topicQuote: "дробях", countQuote: "семь", format: "test", workTitleQuote: "" };
  const revised = readWorkBrief({ profile: "test", groups: [group] }, {
    message: "Передумал, семь карточек.",
    clarification: { instruction: "О дробях сделайте восемь карточек.", replies: [] },
  });
  assert.equal(revised?.plan.groups[0].count, 7);
  const title = "Закрытая лекция о дробях.txt";
  const attached = readWorkBrief({ profile: "test", groups: [{ ...group, topicQuote: title, countQuote: "" }] }, {
    message: "К завтрашнему занятию пригодится проверка по этому материалу.", attachments: [{ title }],
  });
  assert.equal(attached?.plan.groups[0]?.topic, title);
  assert.equal(attached.plan.groups[0].query, "");
});

test("an exact modification can also request a separately phrased export", () => {
  const previousWork = {
    state: "draft",
    action: "create",
    profile: "test",
    title: "Контрольная по лесным экосистемам",
    groups: [{
      title: "Лесные экосистемы",
      topic: "лесным экосистемам",
      count: 12,
      format: "test",
    }],
  };
  assert.deepEqual(explicitIntent({
    message: "Тема прежняя: оставь ровно пятнадцать вопросов. Нужна версия в формате Word.",
    previousWork,
  }), { action: "artifact", format: "docx" });
});
