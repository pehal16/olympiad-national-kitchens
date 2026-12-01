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

test("a grounded topic loses only the surrounding work request", () => {
  const cases = [
    [
      "Короткая проверка по сопротивлению материалов, 7 вопросов, а готовую работу пришли файлом Word.",
      "КОРОТКАЯ ПРОВЕРКА ПО СОПРОТИВЛЕНИЮ МАТЕРИАЛОВ",
      "сопротивлению материалов",
    ],
    [
      "Короткая проверка по сопротивлению материалов, 7 вопросов, а готовую работу пришли файлом Word.",
      "Короткая проверка по сопротивлению материалов, 7 вопросов, а готовую работу пришли файлом Word.",
      "сопротивлению материалов",
    ],
    [
      "Мне нужна небольшая проверочная работа по теме «Дроби и десятичные числа», всего 7 вопросов.",
      "Мне нужна небольшая проверочная работа по теме «Дроби и десятичные числа»",
      "Дроби и десятичные числа",
    ],
    [
      "Сделай 7 вопросов по теме Проверка по ГОСТ.",
      "Проверка по ГОСТ",
      "Проверка по ГОСТ",
    ],
    [
      "Сделай 7 вопросов по теме «Проверка по ГОСТ, методика и примеры».",
      "Проверка по ГОСТ, методика и примеры",
      "Проверка по ГОСТ, методика и примеры",
    ],
  ];
  for (const [message, topicQuote, expected] of cases) {
    const brief = readWorkBrief(
      {
        profile: "test",
        groups: [{ topicQuote, countQuote: "7", workTitleQuote: "", format: "test" }],
      },
      { message },
    );
    assert.equal(brief?.plan.groups[0].topic, expected, message);
    assert.equal(brief.plan.groups[0].title, expected, message);
  }
});

test("compound work can request one Word file in ordinary phrasing", () => {
  const requests = [
    "Короткая проверка по сопротивлению материалов, 7 вопросов, а готовую работу пришли файлом Word.",
    "Составь тест по строению клетки и интерактивное задание на соответствие. Всё в одном ворд файле без ключей.",
    "Составь 3 вопроса про дроби и 1 интерактивное задание. Выдай одним Word документом.",
    "Составь три вопроса по дробям и интерактивное задание на соответствие. Сделай один Word-файл.",
  ];
  for (const message of requests) {
    assert.deepEqual(readIntent({ action: "create" }, { message }), {
      action: "create",
      format: "",
      exportFormat: "docx",
    });
  }
  for (const message of [
    "Составь тест по работе в одном Word файле.",
    "Составь тест по теме Word.",
    "Составь тест по числительным. Не надо в одном Word файле.",
    "Составь тест по дробям. Не делай один Word-файл.",
  ]) {
    assert.deepEqual(readIntent({ action: "create", exportFormat: "docx" }, { message }), {
      action: "create",
      format: "",
    });
  }
});

test("a grounded interactive cue keeps the requested exercise method", () => {
  const group = {
    topicQuote: "митозу",
    countQuote: "одно",
    format: "interactive",
    workTitleQuote: "",
  };
  const input = {
    message: "Нужна тренировка. В одном тесте три вопроса по строению клетки и одно задание на парядок по митозу. Сохрани в Word.",
  };
  const questions = {
    topicQuote: "строению клетки",
    countQuote: "три",
    format: "test",
    workTitleQuote: "",
  };
  const brief = (interactive, request = input) =>
    readWorkBrief({ profile: "test", groups: [questions, interactive] }, request)?.plan.groups[1];
  assert.equal(brief({ ...group, typeQuote: "на парядок" })?.directions, "на порядок");
  assert.equal(brief({ ...group, typeQuote: "парядок" })?.directions, "на порядок");
  assert.equal(brief({ ...group, typeQuote: "на классификацию" })?.directions, "");
  assert.equal(brief(group)?.directions, "");
  assert.equal(
    brief(
      { ...group, typeQuote: "классификацию" },
      { message: input.message.replace("на парядок по митозу", "по митозу, не на классификацию") },
    )?.directions,
    "",
  );
});

test("one singular interactive section means one unless its count is explicit", () => {
  const groups = [
    {
      topicQuote: "строению клетки",
      countQuote: "3",
      format: "test",
      workTitleQuote: "",
    },
    {
      topicQuote: "митозу",
      format: "interactive",
      workTitleQuote: "",
      typeQuote: "на парядок",
    },
  ];
  const message =
    "Сделай 3 вопроса по строению клетки и интерактевное заданье на парядок по митозу. Всё в одном ворд файле.";
  const counts = (instruction) =>
    readWorkBrief({ profile: "test", groups }, { message: instruction })?.plan.groups
      .map(({ count }) => count);
  assert.deepEqual(counts(message), [3, 1]);
  assert.deepEqual(
    counts(message.replace("и интерактевное", "и четыре интерактевное")),
    [3, 4],
  );
  assert.equal(
    counts(message.replace("и интерактевное", "и 90 интерактевное")),
    undefined,
  );
});
