import test from "node:test";
import assert from "node:assert/strict";
import catalog from "../shared/grade-assessment-catalog.json" with { type: "json" };
import { SHEET_TYPES } from "../shared/grade-sheet.mjs";
import { inspectRoster, readTickets } from "../shared/grade-roster.mjs";
import { validateSheet, sheetDocx } from "../server/grade-sheets.mjs";
import curriculum from "../shared/semester-curriculum.json" with { type: "json" };
import { unzipSync, strFromU8 } from "fflate";
import { load } from "cheerio";
import { blankSheet } from "../shared/grade-sheet.mjs";

test("1-ТД-24 semester 5 prints ОП.10 alone as a differentiated credit", () => {
  const group = "1-ТД-24";
  const plan = catalog.plans.find((p) => p.groups.includes(group));
  const entries = plan.entries.filter((e) => e.semester === 5 &&
    e.subjects.some((s) => s.code === "ОП.10"));
  const title = "ОП.10 Документационное обеспечение управления";
  assert.equal(entries.length, 1);
  const [entry] = entries;
  assert.equal(entry.type, "differentiated");
  const subjects = entry.subjects.map((s) => s.code + " " + s.title);
  assert.deepEqual(subjects, [title]);
  const term = curriculum.plans.find((p) => p.groups.includes(group)).semesters[0];
  assert.deepEqual(term.find((s) => s.title === title), { title, kind: entry.type, hours: 36 });
  const sheet = validateSheet({ ...blankSheet("Преподаватель"), group, type: entry.type,
    specialty: plan.specialty, subjects, assessmentKey: "differentiated:5:ОП.10",
    rows: [{name: "Тестов А. А.", grade: "5", ticket: ""}] });
  const xml = strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]);
  const printed = load(xml, {xml:true})("w\\:t").text();
  assert.match(printed, /Документационное обеспечение управления/u);
  assert.doesNotMatch(printed, /СГ\.02|Иностранный язык|комплексного дифференцированного/iu);
  assert.match(printed, /5 \(отлично\)/u);
});

test("the college catalog contains distinct groups and printable assessment selections", () => {
  const keys = new Set(SHEET_TYPES.map(([key]) => key));
  const groups = new Set();
  for (const plan of catalog.plans) {
    assert.ok(plan.entries.length);
    assert.ok(plan.specialty);
    for (const group of plan.groups) {
      assert.ok(!groups.has(group), "Duplicate group " + group);
      groups.add(group);
    }
    const seen = new Set();
    for (const option of plan.entries) {
      assert.ok(keys.has(option.type));
      assert.ok(
        option.semester === null ||
          (Number.isInteger(option.semester) && option.semester > 0),
      );
      assert.ok(
        option.subjects.every((subject) => subject.code && subject.title),
      );
      const key = [
        option.type,
        option.semester,
        ...option.subjects.map((subject) => subject.code),
      ].join(":");
      assert.ok(
        !seen.has(key),
        "Duplicate entry " + plan.groups[0] + " " + key,
      );
      seen.add(key);
      const subjects = option.subjects.map(
        ({ code, title }) => code + " " + title,
      );
      assert.deepEqual(
        validateSheet({
          ...blankSheet(),
          type: option.type,
          assessmentKey: key,
          specialty: plan.specialty,
          subjects,
        }).subjects,
        subjects,
      );
    }
  }
  const lookup = (group) =>
    catalog.plans.find((plan) => plan.groups.includes(group))?.entries;
  const credit = lookup("1-ПК-23").find(
    (e) => e.type === "complex-credit" && e.semester === 2,
  );
  assert.deepEqual(
    credit.subjects.map((subject) => subject.code),
    ["МДК.01.01", "МДК.01.02", "УП.01"],
  );
  assert.ok(
    lookup("1-ТИК-25").some(
      (e) =>
        e.semester === 4 &&
        e.type === "exam" &&
        e.subjects[0].code === "МДК.01.02",
    ),
  );
  assert.ok(lookup("Действующая группа") === undefined);
});

test("pasted plain text, numbered lists and spreadsheet columns preserve roster order", () => {
  const expected = ["Иванов Иван Иванович", "Петрова Анна Сергеевна"];
  for (const input of [
    expected.join(", "),
    expected.join(" "),
    expected.join("    "),
    "1. " + expected[0] + " 2. " + expected[1],
    "№\tОценка\tФИО\n1\t5\t" + expected[0] + "\n2\t4\t" + expected[1],
    "Оценка\tОтчество\tИмя\tФамилия\n5\tИванович\tИван\tИванов\n4\tСергеевна\tАнна\tПетрова",
    "Иванов\nИван\nИванович\nПетрова\nАнна\nСергеевна",
  ]) {
    assert.deepEqual(inspectRoster(input), {
      names: expected,
      skipped: [],
      duplicates: [],
    });
  }
  assert.deepEqual(inspectRoster("Иванов И.И.; Петрова А.С.").names, [
    "Иванов И.И.",
    "Петрова А.С.",
  ]);
  assert.deepEqual(inspectRoster(expected[0] + "\nНеразобранный 123").skipped, [
    "Неразобранный 123",
  ]);
  assert.equal(
    inspectRoster(expected[0] + "\n" + expected[0].toLowerCase()).duplicates
      .length,
    1,
  );
});

test("ticket paste distinguishes the exam ticket column from ordinal and grade fields", () => {
  const pasted = inspectRoster(
    "№ п/п\tФИО\tОценка\t№ варианта, билета\r\n1\tИванов Иван\t5\t№ 007А\r\n2\tПетрова Анна\t4\t",
  );
  assert.deepEqual(pasted.names, ["Иванов Иван", "Петрова Анна"]);
  assert.deepEqual(pasted.tickets, ["№ 007А", ""]);
  assert.equal(
    inspectRoster("№\tФИО\tОценка\n1\tИванов Иван\t5").tickets,
    undefined,
  );
  assert.deepEqual(readTickets("Номер билета\r\n№ 007А\r\n\r\n12/2\r\n", 3), [
    "007А",
    "",
    "12/2",
  ]);
  assert.deepEqual(readTickets("007А\t—\t12/2", 3), ["007А", "", "12/2"]);
  assert.throws(() => readTickets("007А\n12", 3), /студентов: 3/u);
  assert.throws(() => readTickets("007А\nоценка\n12", 3), /строке 2/u);
});
