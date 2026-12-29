import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  guide,
  wantsCollege,
  canVisit,
  profileFor,
  profiles,
  pageExample,
  automaticEffort,
  sheetRequest,
  marksRequest,
  requestedSubject,
} from "../shared/companion.mjs";
import {
  createLibrary,
  searchCollege,
} from "../ops/windows-assistant/college-library.mjs";
import { readEvidence } from "../shared/assistant-evidence.mjs";

import { planAnswer } from "../server/assistant-plan.mjs";

const user = { role: "teacher", permissions: {} };
test("the guide uses the current screen and never grants an administrative permission", () => {
  assert.equal(
    guide("Как здесь изменить предмет?", "semester-sheets", user).target,
    "semester-sheets",
  );
  assert.equal(
    guide("Где готовые ведомости других групп?", "projects", user).target,
    "shared-sheets",
  );
  assert.equal(
    guide("Где посмотреть состояние системы?", "projects", user).target,
    "",
  );
  assert.equal(canVisit("system", { role: "owner" }), true);
  assert.ok(!canVisit("people", user));
  assert.equal(
    guide("Как пригласить коллегу?", "help", {
      ...user,
      permissions: { inviteTeachers: true },
    }).target,
    "people",
  );
  assert.equal(
    guide("Как вводить часы за год?", "help", user).target,
    "teacher-reports",
  );
  assert.equal(
    guide("Как открыть отчёт?", "projects", user).target,
    "teacher-reports",
  );
  assert.equal(
    guide("Что можно сделать на этой странице?", "scholarships", user).target,
    "scholarships",
  );
});
test("conversation and generation requests stay with the model under each profession", () => {
  assert.equal(Object.keys(profiles).length, 4);
  for (const p of Object.values(profiles))
    for (const q of [p.example, p.task]) {
      assert.equal(guide(q, "semester-sheets", user), null, q);
      assert.equal(wantsCollege(q), false, q);
    }
  for (const q of [
    "Как провести урок по культуре сервиса?",
    "Что я могу приготовить из тыквы?",
    "Как работает банк?",
    "Как сделать тесто для пиццы?",
  ])
    assert.equal(guide(q, "projects", user), null, q);
  assert.equal(profileFor("__proto__").name, "Поварёнок");
  assert.equal(
    wantsCollege(
      "Сколько минут длится академический час в колледже по режиму занятий?",
    ),
    true,
  );
  assert.equal(wantsCollege("Найди положение о стипендиях"), true);
  assert.equal(wantsCollege("А кто отвечает за это?", true), true);
  assert.equal(
    wantsCollege("Составь тест по режиму занятий в колледже."),
    false,
  );
});
test("each teacher shortcut gives the relevant action without a model round trip", () => {
  for (const [view, target] of Object.entries({
    "grade-sheets": "grade-sheets",
    "semester-sheets": "semester-sheets",
    "teacher-reports": "teacher-reports",
    "shared-sheets": "shared-sheets",
    scholarships: "scholarships",
    builder: "projects",
    results: "projects",
    people: "people",
    materials: "bank",
    settings: "settings",
  })) {
    const question = pageExample(view, "seller");
    assert.equal(wantsCollege(question), false, view);
    const tip = guide(question, view, { role: "owner" });
    assert.equal(tip?.target, target, question);
    assert.ok(!tip.reason);
  }
  assert.match(
    guide("Где сменить пароль?", "help", user).text,
    /Изменить пароль/,
  );
  assert.match(
    guide("Как прикрепить файл?", "chat", user).text,
    /Прикрепить файлы/,
  );
  assert.match(
    guide("А как её распечатать?", "projects", user, "semester-sheets").text,
    /Excel/,
  );
  assert.match(
    guide("Как изменить предмет?", "semester-sheets", user).text,
    /карандаш/,
  );
  assert.equal(
    guide("Как пригласить преподавателя?", "chat", {
      role: "teacher",
      permissions: { resetTeachers: true },
    }).target,
    "",
  );
  assert.equal(
    guide(
      "Почему в отчёте по успеваемости разное число студентов?",
      "projects",
      user,
    ).reason,
    true,
  );
  assert.equal(
    guide("Где семестровая ведамость?", "projects", user).target,
    "semester-sheets",
  );
});
test("questions and generation stay separate from commands and local mark entry", () => {
  for (const q of [
    "Как проводить оценку качества услуг?",
    "Как приготовить тесто для пиццы?",
    "Как объяснить технику безопасности на кухне?",
    "Составь 5 заданий по физике",
  ]) {
    assert.equal(guide(q, "grade-sheets", user), null, q);
    assert.equal(wantsCollege(q, true), false, q);
  }
  assert.equal(wantsCollege("А почему не поднимается тесто?", true), false);
  assert.equal(automaticEffort("Сравни два метода и объясни"), "deep");
  assert.equal(automaticEffort("Выдели главное", true), "deep");
  assert.equal(automaticEffort("Что такое пар?"), "standard");
  assert.equal(
    sheetRequest("Как сделать экзаменационную ведомость?", "chat"),
    "",
  );
  assert.equal(
    sheetRequest(
      "Подготовь семестровую ведомость для 1-ПКД-23 за 2 семестр",
      "chat",
    ),
    "semester-sheets",
  );
  assert.equal(
    sheetRequest("Сделай список на стипендию", "chat"),
    "scholarships",
  );
  assert.equal(
    sheetRequest("Создай ведомость экзамена", "semester-sheets"),
    "grade-sheets",
  );
  assert.equal(
    sheetRequest("Вставь оценки 5 4 3 Н/А", "semester-sheets"),
    "semester-sheets",
  );
  assert.equal(
    sheetRequest("Подготовь ведомость экзамена по ОП 11 для 1-ПКД-23", "chat"),
    "grade-sheets",
  );
  assert.equal(sheetRequest("Открой готовую ведомость", "chat"), "");
  assert.equal(marksRequest("Билеты и оценки: 1 5"), "both");
  assert.equal(marksRequest("Оценки за год у всей группы"), "");
  const choices = [
    { key: "op", subjects: ["ОП.11 Технология приготовления блюд"] },
    { key: "mdk", subjects: ["МДК.01.02 Машины и аппараты"] },
  ];
  assert.equal(requestedSubject("Экзамен по ОП11", choices), "op");
  assert.equal(requestedSubject("по МДК 01.02", choices), "mdk");
  assert.equal(requestedSubject("ОП.11 и МДК.01.02", choices), "");
  assert.equal(requestedSubject("ОП.110", choices), "");
});
test("teaching hours use one specific subject, group, year and term from the official plan", () => {
  const first = planAnswer("Сколько часов по ОП.11?");
  assert.match(first.text, /Укажите группу/);
  const answer = planAnswer("1-ПКД-23", first.planQuery);
  assert.equal(answer.navigate, "teacher-reports");
  assert.match(answer.text, /36 ч. \(18 пар\)/);
  assert.match(
    planAnswer("Сколько всего часов на ОП 11 в группе 1пкд23?").text,
    /36 ч/,
  );
  assert.match(
    planAnswer("А во втором семестре?", answer.planQuery).text,
    /нет однозначного/,
  );
  assert.match(
    planAnswer("Сколько часов на ОП 11 в группе 1пкд23 в 5 семестре?").text,
    /нет 5-го семестра/,
  );
  assert.match(
    planAnswer("Сколько часов на ОП.11 у 1-ПКД-23 в 2025/26?").text,
    /только на/,
  );
  assert.match(
    planAnswer("Сколько часов на ОП.11 и ОП.10 у 1-ПКД-23?").text,
    /одну дисциплину/,
  );
  assert.equal(
    planAnswer("Сколько часов я отработал по ОП 11 в 1-ПКД-23?"),
    null,
  );
  assert.equal(
    planAnswer("Составь тест по ОП 11 для 1-ПКД-23 на два часа"),
    null,
  );
});
test("local index keeps the cited PDF page, OCR flags, and never executes search syntax", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "library-check-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, "library.sqlite");
  assert.equal(searchCollege({ query: "стипендия" }, file), null);
  const db = new DatabaseSync(file);
  createLibrary(db);
  db.prepare("INSERT INTO docs VALUES(?,?,?,?)").run(
    "a",
    "Режим занятий",
    "/netcat_files/1/example.pdf",
    1,
  );
  db.prepare("INSERT INTO passages VALUES(?,?,?,?)").run(
    "В учебном примере академический час длится сорок пять минут.",
    "a",
    3,
    1,
  );
  db.close();
  const result = searchCollege(
    { query: "Сколько длится академический час по режиму занятий?" },
    file,
  );
  const piece = result.sources[0].excerpts[0];
  assert.equal(
    piece.url,
    "https://gorlkts.gosuslugi.ru/netcat_files/1/example.pdf#page=3",
  );
  assert.match(piece.locator, /распознано/);
  const quote = "В учебном примере академический час длится сорок пять минут.";
  assert.equal(
    readEvidence(
      {
        status: "supported",
        claims: [{ sourceId: "D1.1", quote, statement: quote }],
      },
      { message: "Режим занятий", attachments: result.sources },
    ).citations[0].url,
    piece.url,
  );
  assert.equal(
    readEvidence(
      {
        status: "supported",
        claims: [
          {
            sourceId: "D1.1",
            quote: "Нет такой цитаты в настоящем источнике",
            statement: "Нет такой цитаты в настоящем источнике",
          },
        ],
      },
      { message: "Режим занятий", attachments: result.sources },
    ).citations.length,
    0,
  );
  assert.equal(
    searchCollege({ query: '") OR *', prior: [] }, file).sources.length,
    0,
  );
  assert.equal(
    searchCollege({ query: "А подробнее?", prior: ["a"] }, file).sources[0].id,
    "a",
  );
});
