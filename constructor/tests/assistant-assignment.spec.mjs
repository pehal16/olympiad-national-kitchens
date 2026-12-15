import test from "node:test";
import { reviewChoiceWording } from "../ops/windows-assistant/worker.mjs";
import assert from "node:assert/strict";
import { strFromU8, unzipSync } from "fflate";
import { mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import {
  assignmentIntent,
  creationText,
  assignmentFromWork,
  assignmentDownload,
} from "../server/assistant-assignment.mjs";

const work = {
  title: "Лабораторная работа",
  groups: [
    {
      title: "Задания",
      questions: [
        {
          type: "single_choice",
          maxScore: 4,
          items: ["Час", "Метр", "Грамм"],
          answer: [1],
          prompt: "Выберите единицу длины.",
          explanation: "private rationale",
          evidence: { quote: "private extract" },
        },
        {
          type: "ordering",
          items: ["Начать", "Проверить", "Завершить"],
          answer: [0, 1, 2],
          prompt: "Восстановите порядок.",
        },
        {
          type: "matching",
          items: ["Масса", "Время", "Длина"],
          targets: ["Грамм", "Час", "Метр"],
          answer: [0, 1, 2],
          prompt: "Подберите единицы измерения.",
        },
        {
          type: "classification",
          items: ["Минута", "Час", "Метр"],
          targets: ["Время", "Длина"],
          answer: [0, 0, 1],
          prompt: "Распределите единицы измерения.",
        },
        {
          type: "multiple_choice",
          items: ["Метр", "Килограмм", "Миллиметр"],
          answer: [2, 0],
          prompt: "Выберите все единицы длины.",
        },
      ],
    },
  ],
};
const data = assignmentFromWork(work);

test("existing test downloads, new topics, file formats and inline code stay distinct", () => {
  assert.ok(
    assignmentIntent("Теперь сделай красивый хтмл для прохождения.").existing,
  );
  assert.equal(
    assignmentIntent("А теперь в Ворд без ответов").primary,
    "student",
  );
  assert.equal(
    assignmentIntent("Выгрузи это в Word с ключами.").primary,
    "teacher",
  );
  assert.equal(
    assignmentIntent("Подготовь HTML для студентов без правильных ответов.")
      .primary,
    "score",
  );
  assert.ok(
    !assignmentIntent("Составь 5 заданий по географии в HTML.").existing,
  );
  assert.ok(
    !assignmentIntent("Сделай красивый хтмл с тестом по биологии").existing,
  );
  assert.ok(!assignmentIntent("Напиши HTML-код теста прямо в чате.").create);
  assert.ok(!assignmentIntent("Как оформить тест в Word?").existing);
  assert.ok(
    !assignmentIntent("Составь тест по основам Word и HTML.").formats.length,
  );
  assert.equal(
    creationText("Сделай тест по основам HTML в Word"),
    "Составь тест по основам HTML",
  );
  assert.equal(
    creationText(
      "Сделай красивый HTML документ с прохождением теста по истории из 5 вопросов",
    ),
    "Составь тест по истории из 5 вопросов",
  );
  assert.equal(
    creationText("Составь 5 вопросов по мясу в Word и HTML"),
    "Составь 5 вопросов по мясу",
  );
});

test("separate native Word answer page, student copy and 40-question export without model text limit", async () => {
  const read = async (d, v) =>
    strFromU8(
      unzipSync((await assignmentDownload(d, v)).bytes)["word/document.xml"],
    );
  const student = await read(data, "student"),
    teacher = await read(data, "teacher");
  assert.match(student, /ФИО/);
  assert.match(student, /Группа/);
  assert.match(student, /Ответ  _/);
  assert.doesNotMatch(
    student,
    /Ключи для преподавателя|private|pageBreakBefore/,
  );
  assert.match(teacher, /pageBreakBefore.*Ключи для преподавателя/s);
  assert.match(teacher, /2\.   В → А → Б/);
  assert.match(teacher, /3\.   А → 3, Б → 1, В → 2/);
  for (const q of data.questions)
    assert.ok(student.includes(q.prompt) && teacher.includes(q.prompt));
  const long = structuredClone(work);
  long.groups[0].questions = Array.from({ length: 40 }, (_, i) => ({
    ...work.groups[0].questions[0],
    prompt: "Условие ".repeat(60) + (i + 1) + "?",
  }));
  const forty = assignmentFromWork(long);
  assert.ok((await read(forty, "student")).includes("40?"));
  assert.ok(
    (await assignmentDownload(forty, "quiz")).bytes.toString().includes("40?"),
  );
  long.groups[0].questions.push(work.groups[0].questions[0]);
  assert.equal(assignmentFromWork(long), null);
});

test("downloaded test treats imported text as data, and rejects broken keys", async () => {
  const source = structuredClone(work);
  source.groups[0].questions[0].prompt =
    "</script><img src=x onerror=alert(1)>";
  const output = await assignmentDownload(assignmentFromWork(source), "score");
  const html = output.bytes.toString();
  assert.ok(html.includes("&lt;/script&gt;&lt;img"));
  assert.doesNotMatch(html, /<img|<template>|private (rationale|extract)/u);
  assert.match(html, /script-src 'sha256-/u);
  assert.equal(html.match(/<script>/gu).length, 1);
  source.groups[0].questions[2].answer = [0, 0, 0];
  assert.equal(assignmentFromWork(source), null);
});

test("choice editor sees options without the proposed key and flags a disagreement", async () => {
  const source = {
    ...work.groups[0].questions[0],
    title: "Единица длины",
    items: ["Час", "Метр", "Грамм", "Литр"],
    targets: [],
  };
  const check = (correct) =>
    reviewChoiceWording([source], "Измерения", async ({ messages }) => {
      const request = JSON.parse(messages[1].content);
      assert.deepEqual(request.items[0].options, source.items);
      assert.ok(!("answer" in request.items[0]));
      return JSON.stringify({
        checks: [
          {
            index: 0,
            prompt: "В каких единицах измеряют длину?",
            correct,
            reason: "Длину измеряют в метрах.",
          },
        ],
      });
    });
  const accepted = await check(2);
  assert.equal(accepted.verified, true);
  assert.match(accepted.questions[0].prompt, /измеряют длину/u);
  const mismatch = await check(1);
  assert.equal(mismatch.verified, false);
  assert.deepEqual(mismatch.questions[0], source);
});

const executablePath = process.env.CONSTRUCTOR_CHROMIUM;
test(
  "offline mixed quiz keeps answers, rejects incomplete submissions, scores, reviews and restarts",
  { skip: !executablePath || !existsSync(executablePath) },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "assistant-quiz-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "test.html");
    writeFileSync(file, (await assignmentDownload(data, "quiz")).bytes);
    const browser = await chromium.launch({ executablePath, headless: true });
    t.after(() => browser.close());
    const context = await browser.newContext({
      offline: true,
      viewport: { width: 360, height: 800 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (r) => {
      if (!r.url().startsWith("file:")) errors.push(r.url());
    });
    await page.goto(pathToFileURL(file).href);
    await page.locator("#numbers button").last().click();
    await page.locator("#next").click();
    assert.match(await page.locator("#notice").textContent(), /Задание 1/);
    for (const [i, q] of data.questions.entries()) {
      const card = page.locator("[data-task]").nth(i);
      if (q.type === "single_choice")
        await card.locator("input").first().check();
      else if (q.type === "multiple_choice")
        for (const k of q.answer) await card.locator("input").nth(k).check();
      else {
        for (const [j, n] of q.answer.entries())
          await card
            .locator("select")
            .nth(j)
            .selectOption(
              String(q.type === "ordering" ? q.answer.indexOf(j) : n),
            );
      }
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      );
      await page.locator("#next").click();
    }
    assert.equal(await page.locator("#percent").innerText(), "67%");
    assert.equal(await page.locator("#review article").count(), 5);
    assert.equal(await page.locator("#review .wrong").count(), 1);
    await page.locator("#retry").click();
    assert.equal(await page.locator("input:checked").count(), 0);
    assert.equal(await page.locator("#progress").getAttribute("value"), "0");
    assert.deepEqual(errors, []);
  },
);

const timed = assignmentFromWork({
  title: "Проверочная работа",
  minutes: 30,
  groups: [
    {
      questions: [
        work.groups[0].questions[0],
        {
          type: "long_text",
          prompt: "Почему выбрали эту единицу длины?",
          explanation: "Эталон для проверяющего",
        },
      ],
    },
  ],
});

test("timed worksheet reserves space for written answers and keeps samples out of student files", async () => {
  const xml = async (variant) =>
    strFromU8(
      unzipSync((await assignmentDownload(timed, variant)).bytes)[
        "word/document.xml"
      ],
    );
  const student = await xml("student");
  assert.match(student, /30 мин/);
  assert.match(student, /_{60}/);
  assert.doesNotMatch(student, /Эталон для проверяющего/);
  assert.match(await xml("teacher"), /Эталон для проверяющего/);
  for (const variant of ["quiz", "score"])
    assert.doesNotMatch(
      (await assignmentDownload(timed, variant)).bytes.toString(),
      /Эталон для проверяющего/,
    );
});
test(
  "timed offline test starts on demand, grades only objective questions, handles timeouts and retry",
  { skip: !executablePath || !existsSync(executablePath) },
  async (t) => {
    const browser = await chromium.launch({ executablePath, headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 360, height: 800 },
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.clock.install();
    await page.setContent(
      (await assignmentDownload(timed, "quiz")).bytes.toString(),
    );
    assert.equal(await page.locator("#layout").isVisible(), false);
    await page.locator("#start").click();
    await page.locator("input").nth(1).check();
    await page.locator("#next").click();
    await page.locator("textarea").fill("<b>Мой ответ</b>");
    await page.locator("#next").click();
    assert.equal(await page.locator("#percent").innerText(), "100%");
    assert.match(await page.locator("#result").innerText(), /1 из 1/);
    assert.match(
      await page.locator("#review").innerText(),
      /Проверит преподаватель/,
    );
    assert.equal(await page.locator("#review b").count(), 0);
    await page.locator("#retry").click();
    assert.equal(await page.locator("textarea").inputValue(), "");
    await page.clock.fastForward(1801000);
    assert.match(await page.locator("#stat").innerText(), /Время вышло/);
    assert.equal(await page.locator("#percent").innerText(), "0%");
    assert.deepEqual(errors, []);
  },
);
