import assert from "node:assert/strict";
import test from "node:test";
import { load } from "cheerio";
import { strFromU8, unzipSync } from "fflate";
import { readLectures } from "../server/assistant-documents.mjs";
import {
  artifactDownload,
  artifactFromWork,
  artifactIntent,
  artifactRequest,
  readArtifact,
} from "../shared/assistant-artifact.mjs";

const example = {
  format: "html",
  title: "Краткий обзор & практика",
  summary: "Как сравнить два подхода перед самостоятельной работой.",
  sections: [
    {
      heading: "Сравнение подходов",
      paragraphs: ["Сопоставьте цель, исходные данные и ожидаемый результат."],
      bullets: ["Отметьте допущения.", "Сформулируйте вывод."],
      table: {
        headers: ["Подход", "Условие"],
        rows: [
          ["Первый", "Исходные данные известны"],
          ["Второй", "Условие требует уточнения"],
        ],
      },
    },
  ],
};

test("routes explicit documents and preserves the previous format during revision", () => {
  for (const [message, format] of [
    ["Сделай HTML-файл по теме дробей", "html"],
    ["Подготовь тест из 5 вопросов в HTML.", "html"],
    ["Структурируй документ из вложения", "docx"],
    ["Подготовь из DOCX простую HTML-страницу", "html"],
    ["Экспортируй конспект в Markdown", "md"],
    ["Составь тест по HTML", ""],
    ["В приложенном PDF есть таблица. Объясни, что она означает.", ""],
    ["Как сделать HTML-страницу?", ""],
    ["Сделай тест из файла source.docx", ""],
  ])
    assert.equal(artifactIntent({ message }), format, message);
  assert.equal(
    artifactIntent({
      message: "Добавь таблицу в этот документ",
      previousArtifact: example,
    }),
    "html",
  );
  assert.equal(
    artifactIntent({
      message: "Добавь второй вопрос к работе",
      previousArtifact: example,
    }),
    "",
  );
});

test("requests one approved document format with the teacher's defaults and prior revision", () => {
  const teacherRules = "Старайся приводить короткие примеры.";
  const input = {
    message: "Сократи документ",
    history: [{ role: "user", text: "Предыдущая просьба" }],
    attachments: [{ title: "Лекция", excerpts: [{ text: "Данные" }] }],
    teacherRules,
    previousArtifact: example,
  };
  const request = artifactRequest(input, "model");
  assert.deepEqual(request.format.properties.format.enum, ["html"]);
  const data = JSON.parse(request.prompt);
  assert.deepEqual(data.materials, input.attachments);
  assert.deepEqual(data.previousArtifact, example);
  assert.equal(data.teacherRules, teacherRules);
});

test("validates rectangular tables and bounds the persisted UTF-8 result", () => {
  assert.deepEqual(readArtifact(example), example);
  assert.equal(readArtifact({ ...example, format: "exe" }), null);
  const [section] = example.sections;
  assert.equal(
    readArtifact({
      ...example,
      sections: [
        { ...section, table: { ...section.table, rows: [["Short row"]] } },
      ],
    }),
    null,
  );
  assert.equal(
    readArtifact({
      ...example,
      sections: [
        {
          heading: "Раздел",
          paragraphs: Array(8).fill("я".repeat(1600)),
          bullets: [],
        },
      ],
    }),
    null,
  );
  assert.equal(
    readArtifact({
      ...example,
      sections: [{ heading: "Раздел", paragraphs: [], bullets: [] }],
    }),
    null,
  );
});

test("exports standalone HTML and Markdown with inert model-supplied text", async () => {
  const script = '<script src="https://example.invalid/p.js"></script>';
  const [section] = example.sections;
  const document = {
    ...example,
    sections: [
      {
        ...section,
        paragraphs: [script, "[Ссылка](javascript:noop)", "1. Это текст"],
      },
    ],
  };
  const html = await artifactDownload(document);
  const rawHtml = strFromU8(html.bytes);
  const $ = load(rawHtml);
  assert.equal(html.contentType, "text/html; charset=utf-8");
  assert.equal($("main h1").text(), example.title);
  assert.equal($("main section p").first().text(), script);
  assert.equal($("script,img,iframe,link").length, 0);
  assert.equal($("th[scope=col]").length, 2);
  assert.match(rawHtml, /default-src 'none'/u);
  assert.match(rawHtml, /@media print/u);

  const markdown = await artifactDownload({ ...document, format: "md" });
  const rawMarkdown = strFromU8(markdown.bytes);
  assert.equal(markdown.extension, "md");
  assert.doesNotMatch(rawMarkdown, /<script|\[Ссылка\]\(/u);
  assert.match(rawMarkdown, /&lt;script/u);
  assert.match(rawMarkdown, /\| Подход \| Условие \|/u);
  assert.match(rawMarkdown, /1\\\. Это текст/u);
});

test("exports editable Word paragraphs tables and list numbering that round-trip through lecture import", async () => {
  const exported = await artifactDownload({ ...example, format: "docx" });
  assert.equal(exported.extension, "docx");
  assert.equal(
    exported.contentType,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  const parts = unzipSync(exported.bytes);
  const $ = load(strFromU8(parts["word/document.xml"]), { xml: true });
  assert.equal($("w\\:tbl w\\:tr").length, 3);
  assert.equal($("w\\:numPr").length, 2);
  assert.match(strFromU8(parts["word/styles.xml"]), /styleId="Heading1"/u);
  assert.match(
    strFromU8(parts["word/_rels/document.xml.rels"]),
    /Target="numbering\.xml"/u,
  );
  const [lecture] = await readLectures([
    { originalname: "Пример.docx", buffer: Buffer.from(exported.bytes) },
  ]);
  assert.match(lecture.pages[0].text, /Краткий обзор & практика/u);
  assert.match(lecture.pages[0].text, /Исходные данные известны/u);
});

test("Word shows all parts of a mixed draft without pre-solving practice tasks", async () => {
  const work = {
    title: "Контрольная и практикум",
    groups: [
      {
        title: "Проверка",
        questions: [
          {
            type: "single_choice",
            prompt: "Выберите условное обозначение.",
            items: [
              "Первая метка",
              "Вторая метка",
              "Третья метка",
              "Четвёртая метка",
            ],
            answer: [2],
          },
        ],
      },
      {
        title: "Практикум",
        questions: [
          {
            type: "ordering",
            prompt: "Восстановите порядок действий.",
            items: ["Открыть схему", "Отметить узлы", "Проверить связи"],
            answer: [0, 1, 2],
          },
          {
            type: "matching",
            prompt: "Соотнесите карточки с обозначениями.",
            items: ["Карточка первая", "Карточка вторая", "Карточка третья"],
            targets: ["Точка", "Линия", "Контур"],
            answer: [0, 1, 2],
          },
          {
            type: "classification",
            prompt: "Сгруппируйте геометрические фигуры.",
            items: ["Квадрат", "Ромб", "Круг"],
            targets: ["Многоугольники", "Кривые"],
            answer: [0, 0, 1],
          },
          {
            type: "ordering",
            prompt: "Расположите этапы проверки.",
            items: [
              "Записать результат",
              "Найти исходные данные",
              "Выполнить расчёт",
            ],
            answer: [1, 2, 0],
          },
        ],
      },
    ],
  };
  const student = artifactFromWork(work, "docx", { includeKeys: false });
  const teacher = artifactFromWork(work, "docx");
  assert.deepEqual(teacher.sections.slice(0, -1), student.sections);
  const xml = strFromU8(
    unzipSync((await artifactDownload(student)).bytes)["word/document.xml"],
  );
  for (const expected of [
    "А) Первая метка · Б) Вторая метка · В) Третья метка · Г) Четвёртая метка",
    "Запишите буквы в нужном порядке. А) Отметить узлы · Б) Проверить связи · В) Открыть схему",
    "А) Карточка первая · Б) Карточка вторая · В) Карточка третья",
    "Сопоставьте каждую букву с номером. 1) Линия · 2) Контур · 3) Точка",
    "Укажите номер категории для каждой буквы. 1) Многоугольники · 2) Кривые",
    "А) Записать результат · Б) Найти исходные данные · В) Выполнить расчёт",
  ]) {
    assert.ok(xml.includes(expected), expected);
  }
  for (const { questions } of work.groups) {
    for (const { prompt } of questions) assert.ok(xml.includes(prompt), prompt);
  }
  assert.doesNotMatch(xml, /Ключи для преподавателя|→/u);
  const teacherXml = strFromU8(
    unzipSync((await artifactDownload(teacher)).bytes)["word/document.xml"],
  );
  for (const expected of [
    "Ключи для преподавателя",
    "1. В · 2. В → А → Б · 3. А → 3, Б → 1, В → 2 · 4. А → 1, Б → 1, В → 2",
    "5. Б → В → А",
  ]) {
    assert.ok(teacherXml.includes(expected), expected);
  }
});
