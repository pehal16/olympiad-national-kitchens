const previousWork = {
  title: "Сравнение обыкновенных дробей",
  profile: "test",
  state: "draft",
  instruction:
    "Составь 3 вопроса по сравнению обыкновенных дробей для первого курса.",
  groups: [
    {
      title: "Сравнение обыкновенных дробей",
      topic: "сравнению обыкновенных дробей",
      format: "test",
      count: 3,
    },
  ],
};
const workClarification = {
  kind: "work",
  instruction: "Подготовь 5 вопросов для зачёта.",
  question: "По какой теме подготовить работу?",
  replies: [],
};

export function asked(category, message, expected, context) {
  return { category, input: { message, ...context }, expected };
}

export function work(category, message, topic, count, options = {}) {
  const { context, profile, exportFormat, mode } = options;
  return asked(
    category,
    message,
    {
      action: "create",
      state: "plan",
      ...(profile ? { profile } : {}),
      ...(exportFormat !== undefined ? { exportFormat } : {}),
      ...(mode ? { mode } : {}),
      groups: [{ topic, count, format: "test" }],
      works: 1,
    },
    context,
  );
}

export const development = [
  work(
    "count-last",
    "сделай мне тестирование по простым французским формам нарезки 10 тестов",
    "простым французским формам нарезки",
    10,
    { profile: "test" },
  ),
  work(
    "spelled-count",
    "Собери двенадцать вопросов по римскому праву.",
    "римскому праву",
    12,
  ),
  work(
    "spelled-count",
    "Составь пятнадцать вопросов по электрическим цепям.",
    "электрическим цепям",
    15,
  ),
  work(
    "typo",
    "Саставь восемь вапросов по клеточному делению.",
    "клеточному делению",
    8,
  ),
  work("typo", "падготовь 7 вапросов по ГИС-технологиям", "ГИС-технологиям", 7),
  work(
    "indirect",
    "Для входной диагностики нужны семь вопросов с выбором ответа по кислотам и основаниям.",
    "кислотам и основаниям",
    7,
  ),
  work(
    "word-order",
    "По средневековым городам сделайте, пожалуйста, тест на девять вопросов.",
    "средневековым городам",
    9,
    { profile: "test" },
  ),
  work(
    "word-order",
    "Тема — «Реформы Петра I». Собери проверочную на 12 вопросов с вариантами.",
    "Реформы Петра I",
    12,
    { profile: "test" },
  ),
  work(
    "compose-with-export",
    "Сделай тест по HTML5 на 6 вопросов и сохрани его в Word.",
    "HTML5",
    6,
    { profile: "test", exportFormat: "docx" },
  ),
  asked(
    "mixed",
    "Составь 5 тестов по мясу, 10 тестов по тесту и 2 интерактивных задания по супам.",
    {
      action: "create",
      state: "plan",
      works: 1,
      groups: [
        { topic: "мясу", count: 5, format: "test" },
        { topic: "тесту", count: 10, format: "test" },
        { topic: "супам", count: 2, format: "interactive" },
      ],
    },
  ),
  asked("clarification", "Подготовь 6 вопросов для зачёта.", {
    action: "create",
    state: "clarify",
  }),
  work("clarification", "По строению атома.", "строению атома", 5, {
    context: { clarification: workClarification },
  }),
  work(
    "revision",
    "Та же тема. Теперь сделай два вопроса вместо трёх и сохрани в Word для студентов без ответов.",
    "сравнению обыкновенных дробей",
    2,
    {
      profile: "test",
      exportFormat: "docx",
      mode: "revise",
      context: { previousWork },
    },
  ),
  asked(
    "request-for-advice",
    "Не составляй тест. Как проверять качество заданий?",
    { action: "chat" },
  ),
  asked(
    "request-for-advice",
    "Можно рассказать, как самому собрать тест в кабинете?",
    { action: "chat" },
  ),
  asked(
    "request-for-advice",
    "Для темы «Сети» чем отличается тест от зачёта?",
    { action: "chat" },
  ),
  asked(
    "separate-request",
    "Как определить площадь прямоугольника?",
    { action: "chat" },
    { history: [{ role: "assistant", text: workClarification.question }] },
  ),
  asked("document", "Нужна памятка в Word по человеческому слуху.", {
    action: "artifact",
    format: "docx",
  }),
  asked("diagram", "Построй график по данным. Январь: 3; Февраль: 5.", {
    action: "diagram",
  }),
  work(
    "code-switch",
    "Нужен quiz по термодинамике на 6 вопросов.",
    "термодинамике",
    6,
    { profile: "test" },
  ),
];
