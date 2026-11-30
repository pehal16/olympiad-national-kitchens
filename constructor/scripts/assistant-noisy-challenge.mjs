import { asked, work } from "./assistant-noisy-cases.mjs";

const ecology = {
  title: "Лесные экосистемы",
  profile: "test",
  state: "draft",
  instruction: "Составь 8 вопросов по лесным экосистемам.",
  groups: [
    { title: "Лесные экосистемы", topic: "лесным экосистемам", count: 8, format: "test" },
  ],
};

export const challenge = [
  work("indirect", "Соберите мне опросник про метаморфические породы; пусть будет девять заданий с одним ответом.", "метаморфические породы", 9, {profile:"test"}),
  work("typo", "сделаи 13 вопрсов по вязкости расплавов", "вязкости расплавов", 13),
  work("compose-with-export", "Короткая проверка по сопротивлению материалов, 7 вопросов, а готовую работу пришли файлом Word.", "сопротивлению материалов", 7, {profile:"test",exportFormat:"docx"}),
  asked("one-vs-separate", "Нужны две отдельные проверочные работы: «Луна» — 3 вопроса о фазах Луны; «Солнце» — 5 вопросов о солнечной активности.", {
    action: "create", state: "plan", works: 2,
    groups: [
      { topic:"фазах Луны",count:3,format:"test" },
      { topic:"солнечной активности",count:5,format:"test" },
    ],
  }),
  asked("mixed", "Два интерактивных задания на соответствие по условным знакам карты и шесть вопросов по масштабу карты. Объедини всё в одну работу.", {
    action: "create", state: "plan", works: 1,
    groups: [
      { topic:"условным знакам карты",count:2,format:"interactive" },
      { topic:"масштабу карты",count:6,format:"test" },
    ],
  }),
  work("word-order", "О SQL JOIN дайте восемнадцать коротких вопросов с вариантами. Памятка не требуется.", "SQL JOIN", 18),
  work("number-distractor", "Два факта о 1895 годе оставь в учебной части; для проверки нужно ровно 7 вопросов о первых сеансах кино.", "первых сеансах кино", 7),
  work("clarification", "На тему «социальные роли подростка».", "социальные роли подростка", 9, {context:{clarification:{
    kind:"work",instruction:"Подготовь контрольную на 9 вопросов.",question:"По какой теме подготовить работу?",replies:[],
  }}}),
  work("revision", "Тема прежняя: оставь ровно пятнадцать вопросов. Нужна версия в формате Word.", "лесным экосистемам",15,{profile:"test",exportFormat:"docx",mode:"revise",context:{previousWork:ecology}}),
  asked("request-for-advice", "Как в тесте посчитать процент верных ответов? Пока ничего не переделывай.", {action:"chat"}, {previousWork:ecology}),
  asked("document", "Хотелось бы памятку по работе в Word в виде HTML-страницы. Тест создавать не надо.", {action:"artifact",format:"html"}),
  work("code-switch", "Пара минут на завершение урока. Нужен мини-quiz по круговороту углерода на 6 вопросов.", "круговороту углерода",6,{profile:"test"}),
];
