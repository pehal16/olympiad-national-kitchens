import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import test from "node:test";
import ExcelJS from "exceljs";
import { createApp, API } from "../server/index.mjs";
import { exportSemesterWorkbook } from "../server/semester-export.mjs";
import { inspectSemesterWorkbook } from "../server/semester-import.mjs";
import { semesterTransfer } from "../server/semester-transfer.mjs";
import { missingForPublication } from "../shared/sheet-completion.mjs";
import {
  blankSemester,
  currentSemesterPeriod,
  readSemesterPaste,
  semesterLabel,
  semesterPersonHours,
  semesterSummary,
} from "../shared/semester-sheet.mjs";
import curriculum from "../shared/semester-curriculum.json" with { type: "json" };
import {
  semesterTemplate,
  semesterTemplateOptions,
  withSemesterPlan,
} from "../server/semester-template.mjs";

const example = {
  ...blankSemester("2026/27"),
  group: "1-ПРИМЕР-24",
  course: "3",
  start: "2026-09-01",
  end: "2026-12-29",
  hours: 30,
  plannedHours: 612,
  subjects: ["Математика", "История", "МДК 01.01 Практика"],
  students: [
    {
      name: "Проверочная А.И.",
      marks: ["5", "4", "зачт."],
      excused: 0,
      unexcused: 0,
    },
    {
      name: "Синтетический В.Д.",
      marks: ["3", "2", "н/я"],
      excused: 3,
      unexcused: 0,
    },
    {
      name: "Учебная М.Г.",
      marks: ["4", "осв.", "зачт."],
      excused: 0,
      unexcused: 3,
    },
  ],
};

test("semester metrics track explicit grades, missing results, and known attendance independently", () => {
  const result = semesterSummary(example);
  assert.equal(result.groupPassRate, 2 / 3);
  assert.equal(result.groupQualityRate, 2 / 3);
  assert.equal(result.grades.average, 18 / 5);
  assert.equal(result.failingStudents, 1);
  assert.equal(result.reviewStudents, 1);
  assert.equal(result.subjects[1].passRate, 1 / 2);
  assert.equal(result.subjects[1].qualityRate, 1 / 2);
  assert.equal(result.subjects[2].average, null);
  assert.equal(result.attendanceRate, 1 - 6 / 90);
  assert.equal(semesterPersonHours(example), 1836);
  assert.equal(
    semesterSummary({ ...example, hours: null }).attendanceRate,
    null,
  );
  const draft = structuredClone(example);
  draft.students[0].marks[0] = "";
  draft.students[0].unexcused = null;
  draft.students[0].excused = 15;
  const partial = semesterSummary(draft);
  assert.equal(partial.gradedRows, 2);
  assert.equal(partial.groupPassRate, 1 / 2);
  assert.equal(partial.groupQualityRate, 1 / 2);
  assert.equal(partial.attendanceRows, 2);
  assert.equal(partial.attendanceRate, 1 - 6 / 60);
  assert.equal(partial.students[0].missed, null);
  assert.equal(semesterSummary({ ...example, hours: 1 }).attendanceRate, null);
  assert.deepEqual(
    readSemesterPaste("5\t\tосв.\r\nн/а\tзачтено\t3\r\n", 2, 3),
    [
      ["5", "", "осв."],
      ["н/а", "зачт.", "3"],
    ],
  );
  assert.throws(() => readSemesterPaste("4\t6", 1, 2), /значение/u);
  assert.throws(() => readSemesterPaste("4\t5", 1, 1), /диапазон/iu);
});

test("Н/А is a recorded non-numeric result in paste, semester transfer and the Excel round trip", async () => {
  const accepted = [
    "Н/А", "н/а", "Н / А", "Н.А.", "не аттестован", "не аттестована", "неаттестация",
  ];
  assert.deepEqual(
    readSemesterPaste(accepted.join("\t"), 1, accepted.length),
    [accepted.map(() => "н/а")],
  );
  assert.throws(() => readSemesterPaste("н", 1, 1), /значение/u);
  const draft = structuredClone(example);
  draft.students[0].marks[0] = "";
  const { students, review } = semesterTransfer(draft, [{
    type: "exam",
    subjects: [draft.subjects[0]],
    rows: [{ name: draft.students[0].name, grade: "unattested" }],
  }]);
  assert.deepEqual(review.changes, [{ r: 0, col: 0, mark: "н/а" }]);
  draft.students = students;
  const stats = semesterSummary(draft);
  assert.equal(stats.grades.counts[""], 0);
  assert.equal(stats.subjects[0].counts["н/а"], 1);
  assert.equal(stats.subjects[0].passRate, 2 / 3);
  assert.equal(stats.subjects[0].average, 3.5);
  assert.equal(stats.groupPassRate, 1 / 3);
  assert.equal(stats.students[0].average, 4);
  const buffer = await exportSemesterWorkbook(draft);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer);
  const sheet = book.getWorksheet("Ведомость");
  assert.equal(sheet.getCell("C8").value, "Н/А");
  assert.ok(sheet.getCell("C8").dataValidation.formulae[0].includes("Н/А"));
  assert.equal(sheet.getCell("C16").result, 1);
  assert.equal(book.getWorksheet("Показатели").getCell("H15").result, 1);
  const inspected = await inspectSemesterWorkbook(buffer);
  assert.equal(inspected.tabs[0].draft.students[0].marks[0], "н/а");
});

test("blank rows stay blank while completed students and individual subjects contribute to the Excel results", async () => {
  const draft = structuredClone(example);
  draft.students[0].marks = ["", "", ""];
  draft.students[0].unexcused = null;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await exportSemesterWorkbook(draft));
  const page = book.getWorksheet("Ведомость");
  const totals = book.getWorksheet("Показатели");
  assert.equal(page.getCell("C8").value, null);
  assert.equal(page.getCell("N8").result, undefined);
  assert.match(page.getCell("N8").formula, /^IF\(COUNTBLANK\(C8:E8\)>0,"",/u);
  assert.equal(page.getCell("N9").result, 0);
  assert.equal(page.getCell("N10").result, 1);
  assert.equal(totals.getCell("B2").result, 3);
  assert.equal(totals.getCell("H4").formula, "COUNT('Ведомость'!N8:N10)");
  assert.equal(totals.getCell("H4").result, 2);
  assert.match(totals.getCell("B4").formula, /B3\/H4/u);
  assert.equal(totals.getCell("B4").result, 0.5);
  assert.equal(totals.getCell("B5").result, 0.5);
  assert.equal(totals.getCell("B6").result, 3);
  assert.equal(totals.getCell("H5").formula, "COUNT('Ведомость'!M8:M10)");
  assert.equal(totals.getCell("H5").result, 0);
  assert.match(totals.getCell("B7").formula, /B8\*H5/u);
  assert.equal(totals.getCell("B7").result, undefined);
  assert.match(page.getCell("A19").text, /2 из 3/u);
  assert.equal(page.getCell("E19").result, 0.5);
  assert.equal(page.getCell("E20").result, 0.5);

  // No complete student row yet, but individual marks must still be useful.
  draft.students[1].marks = ["3", "", ""];
  draft.students[2].marks = ["5", "", ""];
  const stats = semesterSummary(draft);
  assert.equal(stats.gradedRows, 0);
  assert.equal(stats.groupPassRate, null);
  assert.equal(stats.groupQualityRate, null);
  assert.equal(stats.grades.average, 4);
  assert.equal(stats.subjects[0].passRate, 1);
  assert.equal(stats.subjects[0].qualityRate, 0.5);
  const early = new ExcelJS.Workbook();
  await early.xlsx.load(await exportSemesterWorkbook(draft));
  const summary = early.getWorksheet("Показатели");
  assert.equal(summary.getCell("H4").result, 0);
  assert.equal(summary.getCell("B4").result, undefined);
  assert.equal(summary.getCell("B5").result, undefined);
  assert.equal(summary.getCell("B13").result, 4);
  assert.equal(early.getWorksheet("Ведомость").getCell("J11").result, 4);
  assert.equal(summary.getCell("N15").result, 1);
  assert.equal(summary.getCell("O15").result, 0.5);
  assert.equal(summary.getCell("N16").result, undefined);
  assert.match(early.getWorksheet("Ведомость").getCell("A19").text, /0 из 3/u);
});

test("group and individual means omit statuses and blanks, including after edits to an existing group", async () => {
  const sample = structuredClone(example);
  const [first, second, third] = sample.students;
  first.marks = ["", "н/а", "зачт."];
  second.marks = ["осв.", "", "н/я"];
  third.marks = ["н/д", "н/зач.", ""];
  assert.equal(semesterSummary(sample).grades.average, null);
  const empty = new ExcelJS.Workbook();
  await empty.xlsx.load(await exportSemesterWorkbook(sample));
  const report = empty.getWorksheet("Ведомость");
  assert.equal(report.getCell("J11").result, undefined);
  assert.match(report.getCell("J11").formula, /Показатели/u);
  assert.equal(report.getCell("J8").result, undefined);
  first.marks[0] = "2";
  second.marks = ["5", "5", "5"];
  const filled = semesterSummary(sample);
  assert.equal(filled.grades.average, 17 / 4);
  assert.deepEqual(filled.students.map(s => s.average), [2, 5, null]);
  sample.students.splice(1, 1);
  const saved = new ExcelJS.Workbook();
  await saved.xlsx.load(await exportSemesterWorkbook(sample));
  assert.equal(saved.getWorksheet("Ведомость").getCell("J10").result, 2);
  assert.equal(saved.getWorksheet("Показатели").getCell("B13").result, 2);
});

test("Excel export uses a printable register and leaves both attendance columns empty", async () => {
  const buffer = await exportSemesterWorkbook(example);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer);
  const sheet = book.getWorksheet("Ведомость");
  assert.equal(sheet.views[0].xSplit, 2);
  assert.equal(sheet.views[0].ySplit || 0, 0);
  assert.equal(sheet.getCell("C8").dataValidation.type, "list");
  assert.ok(sheet.getCell("E10").dataValidation.formulae[0].includes("н/зач."));
  assert.equal(sheet.getCell("F8").dataValidation, undefined);
  assert.equal(sheet.getCell("C8").value, 5);
  assert.equal(sheet.getCell("F8").formula, "COUNTIF(C8:E8,5)");
  assert.equal(sheet.getCell("F8").result, 1);
  assert.equal(sheet.getCell("J8").result, 4.5);
  assert.equal(sheet.getCell("A1").value, "ВЕДОМОСТЬ");
  assert.equal(sheet.getCell("A2").value, "о посещаемости и успеваемости");
  assert.equal(sheet.getCell("F3").value, "5-й семестр");
  assert.match(
    sheet.getCell("F5").text,
    /Плановых часов на студента: 612 · Человеко-часы группы: 1836/u,
  );
  assert.equal(sheet.getCell("C7").alignment.textRotation, 90);
  assert.equal(sheet.getCell("K8").value, null);
  assert.equal(sheet.getCell("L9").value, null);
  assert.equal(sheet.getCell("M8").result, undefined);
  assert.equal(sheet.pageSetup.paperSize, 9);
  assert.equal(sheet.pageSetup.orientation, "landscape");
  assert.equal(sheet.pageSetup.fitToWidth, 1);
  assert.equal(sheet.pageSetup.fitToHeight, 1);
  assert.equal(sheet.pageSetup.printTitlesRow, undefined);
  assert.ok(sheet.getColumn("N").hidden);
  assert.equal(sheet.getCell("A11").value, "Средний балл группы");
  assert.match(sheet.getCell("J11").formula, /ISNUMBER\('Показатели'!B13\)/u);
  assert.equal(sheet.getCell("J11").result, 18 / 5);
  assert.equal(sheet.getCell("J11").numFmt, "0.00");
  assert.equal(sheet.getCell("J8").result, 4.5);
  assert.equal(sheet.getCell("J9").result, 2.5);
  assert.equal(sheet.getCell("J10").result, 4);
  assert.equal(sheet.getCell("A12").value, "Количество «5»");
  const totals = book.getWorksheet("Показатели");
  assert.equal(totals.views[0].ySplit || 0, 0);
  assert.equal(totals.getCell("B4").result, 2 / 3);
  assert.equal(totals.getCell("H4").result, 3);
  assert.equal(sheet.getCell("A19").text, "Успеваемость группы, %");
  assert.match(totals.getCell("B4").formula, /COUNTBLANK/u);
  assert.equal(totals.getCell("B7").result, undefined);
  assert.equal(totals.getCell("B9").result, undefined);
  assert.equal(totals.getCell("B10").result, undefined);
  assert.equal(totals.getCell("B13").result, 18 / 5);
  assert.equal(totals.getCell("O15").result, 2 / 3);
  assert.equal(totals.getCell("H2").value, 612);
  assert.equal(totals.getCell("H3").formula, "B2*H2");
  assert.equal(totals.getCell("H3").result, 1836);
  const result = await inspectSemesterWorkbook(buffer);
  assert.deepEqual(result.tabs[0].draft, {
    ...example,
    students: example.students.map((row) => ({
      ...row,
      excused: null,
      unexcused: null,
    })),
  });
});

test("semester Excel keeps the register and indicators within two or three A4 pages", async () => {
  const plan = curriculum.plans.find((item) => item.groups.includes("2-ТД-26"));
  const titles = plan.semesters[0].map((subject) => subject.title);
  for (const [subjects, count, orientation, pages, area, totals] of [
    [titles, 26, "portrait", 1, "A1:Q46", "A1:O21"],
    [[...titles, ...titles], 33, "landscape", 2, "A1:X53", "A1:O28"],
  ]) {
    const students = Array.from({ length: count }, (_, i) => ({
      ...example.students[i % 3],
      marks: subjects.map((_, j) => ["5", "н/зач.", "н/а", ""][j % 4]),
    }));
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await exportSemesterWorkbook({
      ...example, group: "2-ТД-26", term: 1, subjects, students,
    }));
    const [register, summary] = book.worksheets;
    for (const sheet of [register, summary]) {
      assert.equal(sheet.pageSetup.fitToPage, true);
      assert.equal(sheet.pageSetup.fitToWidth, 1);
      assert.equal(sheet.pageSetup.paperSize, 9);
      assert.equal(sheet.pageSetup.printTitlesColumn, undefined);
    }
    assert.equal(register.pageSetup.orientation, orientation);
    assert.equal(register.pageSetup.fitToHeight, pages);
    assert.equal(register.pageSetup.printTitlesRow, pages === 1 ? undefined : "6:7");
    assert.equal(register.pageSetup.printArea, area);
    assert.equal(register.getCell(7 + count, 2).text, students.at(-1).name);
    assert.equal(register.getCell(8 + count, 1).text, "Средний балл группы");
    assert.match(register.getCell(20 + count, 1).text, /Заведующий отделением/u);
    assert.equal(summary.pageSetup.fitToHeight, 1);
    assert.equal(summary.pageSetup.printArea, totals);
    assert.equal(summary.getCell(14 + subjects.length, 1).text, subjects.at(-1));
  }
});

test("the Moscow academic calendar and approved course loads fill both terms separately", () => {
  assert.deepEqual(currentSemesterPeriod(new Date("2026-08-31T20:59:59Z")), {
    year: "2025/26",
    term: 2,
  });
  assert.deepEqual(currentSemesterPeriod(new Date("2026-08-31T21:00:00Z")), {
    year: "2026/27",
    term: 1,
  });
  const date = new Date("2027-01-31T21:00:00Z");
  assert.deepEqual(currentSemesterPeriod(date), { year: "2026/27", term: 2 });
  const records = new Map([
    [
      "grade_roster:college:1ПК24А",
      { group: "1-ПК-24а", names: ["Проверочная А.И."] },
    ],
    [
      "grade_roster:college:1ПК24Б",
      { group: "1-ПК-24б", names: ["Синтетический В.Д."] },
    ],
    [
      "grade_roster:teacher:1ПК24А",
      { group: "1-ПК-24а", names: ["Личный Н.П."] },
    ],
    [
      "grade_roster:college:1ТИК26",
      { group: "1-ТИК-26", names: ["Учебная М.Г."] },
    ],
  ]);
  const store = {
    get: (_, key) => records.get(key),
    list: () => [...records.values()],
  };
  const options = semesterTemplateOptions(store, "teacher", date);
  assert.ok(options.groups.includes("1-ТИК-26"));
  assert.ok(!options.groups.includes("ТИК-26"));
  const first = semesterTemplate(store, "teacher", "1-ПК-24а", 1, date);
  const second = semesterTemplate(store, "teacher", "1-ПК-24а", 2, date);
  assert.equal(first.draft.year, "2026/27");
  assert.equal(first.draft.course, "3");
  const trading = [1, 2].map(
    (term) => semesterTemplate(store, "teacher", "1-ТД-24", term, date).draft,
  );
  assert.deepEqual(trading.map(semesterLabel), ["5-й семестр", "6-й семестр"]);
  assert.deepEqual(
    trading.map((draft) => draft.plannedHours),
    [612, 864],
  );
  assert.deepEqual(
    trading.map((draft) => draft.hours),
    [null, null],
  );
  assert.equal(
    withSemesterPlan({ group: "1-ТД-24", year: "2026/27", term: 2, course: "" })
      .plannedHours,
    864,
  );
  assert.equal(first.draft.students[0].name, "Проверочная А.И.");
  assert.equal(
    first.draft.students[0].marks.length,
    first.draft.subjects.length,
  );
  assert.ok(first.draft.students[0].marks.every((value) => value === ""));
  assert.match(first.draft.subjects[0], /^ОП\.03 /u);
  assert.equal(first.forms[0], "semester");
  assert.ok(
    first.draft.subjects.some((title) => title.startsWith("Экзамен по ПМ.03")),
  );
  assert.ok(
    second.draft.subjects.some((title) => title.startsWith("Экзамен по ПМ.04")),
  );
  assert.ok(
    !second.draft.subjects.some((title) =>
      title.startsWith("Экзамен по ПМ.03"),
    ),
  );
  assert.equal(
    semesterTemplate(store, "teacher", "1-ПК-24", 1, date).draft.students
      .length,
    2,
  );
  assert.equal(
    semesterTemplate(store, "teacher", "ТИК-26", 1, date).draft.students[0]
      .name,
    "Учебная М.Г.",
  );
  const later = semesterTemplate(
    store,
    "teacher",
    "1-ПК-24а",
    1,
    new Date("2027-09-10T12:00:00Z"),
  );
  assert.equal(later.draft.year, "2027/28");
  assert.equal(later.source, null);
  assert.equal(later.draft.plannedHours, null);
  assert.deepEqual(later.draft.subjects, []);
  assert.equal(curriculum.plans.length, 37);
  assert.ok(
    curriculum.plans.every(
      (plan) =>
        /^[a-f0-9]{64}$/u.test(plan.sha256) &&
        plan.semesters.length === 2 &&
        plan.semesters.every(
          (rows) =>
            rows.length > 0 && rows.every((item) => item.title.length <= 400),
        ),
    ),
  );
});

test("legacy workbooks retain cells by position and flag contradictory dates and cached totals", async () => {
  const book = new ExcelJS.Workbook();
  const marks = book.addWorksheet("2 семестр");
  marks.getCell("B1").value = "Ведомость о посещаемости и успеваемости";
  marks.getCell("B3").value =
    "Группа 1-ПРИМЕР-26 курс 1 с 01.09.2026 по 31.12.2025 2026–2027";
  marks.mergeCells("C5:E11");
  marks.getCell("C5").value = "Ф.И.О. студента";
  marks.getCell("F6").value = "Один предмет";
  marks.getCell("H6").value = "Кол-во 5";
  marks.getCell("J6").value = "по уважительной причине";
  marks.getCell("K6").value = "без уважительной причины";
  marks.getCell("C12").value = "Проверочная Л.В.";
  marks.getCell("F12").value = { formula: "2+2", result: 4 };
  marks.getCell("G12").value = 5;
  marks.getCell("H12").value = 1;
  marks.getCell("J12").value = 0;
  const aggregate = book.addWorksheet("Итоги");
  aggregate.getCell("D2").value = "Дисциплина";
  aggregate.getCell("E2").value = "Учебные достижения обучающихся";
  aggregate.getCell("B11").value = "Пример-26";
  aggregate.getCell("C11").value = 5;
  aggregate.getCell("D11").value = "Учебная дисциплина";
  aggregate.getCell("E11").value = 1;
  aggregate.getCell("I11").value = 2;
  aggregate.getCell("K11").value = 1;
  aggregate.getCell("P11").value = 1;
  aggregate.getCell("T11").value = { formula: "5/5*100", result: 100 };
  const { tabs } = await inspectSemesterWorkbook(
    Buffer.from(await book.xlsx.writeBuffer()),
  );
  assert.equal(tabs[0].draft.term, 2);
  assert.equal(tabs[0].draft.start, "");
  assert.deepEqual(tabs[0].draft.students[0].marks, ["", "5"]);
  assert.equal(tabs[0].draft.students[0].excused, 0);
  assert.equal(tabs[0].draft.students[0].unexcused, null);
  assert.match(tabs[0].issues.join(" "), /F12/u);
  assert.equal(tabs[1].kind, "aggregate");
  assert.equal(tabs[1].rows[0].passRate, 0.6);
  assert.equal(tabs[1].rows[0].qualityRate, 0.6);
  assert.equal(tabs[1].rows[0].issues.length, 1);
});

test("the semester cabinet checks authentication, ownership, revision, file uploads, and export", async (t) => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "constructor-semester-test-"),
  );
  const application = createApp({ storageDir: root });
  const server = application.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await application.close();
    await fs.rm(root, { force: true, recursive: true });
  });
  const owner = await application.service.setup({
    setupCode: application.store.meta("setupSecret"),
    login: "semester-owner",
    name: "Владелец проверки",
    password: "Disposable-semester-test-01",
  });
  const invitation = application.service.invite(
    application.service.authenticate(owner.token),
    { name: "Педагог проверки" },
  );
  const teacher = await application.service.acceptInvite({
    invitation: invitation.invitation,
    login: "semester-teacher",
    password: "Disposable-semester-test-02",
  });
  const base = `http://127.0.0.1:${server.address().port}${API}/semester-sheets`;
  const call = (suffix, session, method = "GET", data, json = true) =>
    fetch(base + suffix, {
      method,
      headers: {
        ...(session && {
          Cookie: "constructor_session=" + session.token,
          "X-CSRF-Token": session.csrf,
        }),
        ...(json && data && { "Content-Type": "application/json" }),
      },
      body: data && json ? JSON.stringify(data) : data,
    });
  assert.equal((await call("")).status, 401);
  const created = await call("", teacher, "POST", example);
  assert.equal(created.status, 201);
  assert.match(created.headers.get("cache-control"), /private.*no-store/u);
  const saved = (await created.json()).data;
  const record = "/" + saved.id;
  assert.equal((await call(record, owner)).status, 404);
  assert.equal(
    (await call(record, teacher, "PUT", { ...saved, revision: 99 })).status,
    409,
  );
  assert.equal(
    (await call(record, teacher, "PUT", { ...saved, hours: -1 })).status,
    400,
  );
  const exported = await call(record + "/xlsx", teacher);
  assert.equal(exported.status, 200);
  const form = new FormData();
  form.append(
    "file",
    new Blob([await exported.arrayBuffer()]),
    "Synthetic.xlsx",
  );
  const inspected = await call("/inspect", teacher, "POST", form, false);
  assert.equal(inspected.status, 200);
  assert.equal((await inspected.json()).data.tabs[0].draft.students.length, 3);
  assert.equal((await (await call("", teacher)).json()).data.length, 1);
  const draft = structuredClone(example);
  draft.students[0].marks[0] = "";
  draft.students[1].excused = null;
  const second = (await (await call("", teacher, "POST", {
    ...draft, label: "Отделение 2", hours: null, start: "", end: "",
  })).json()).data;
  assert.notEqual(second.id, saved.id);
  assert.ok(missingForPublication("semester", second).length);
  const print = await call(`/${second.id}/xlsx?revision=${second.revision}`, teacher);
  assert.equal(print.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await print.arrayBuffer());
  assert.equal(workbook.getWorksheet("Показатели").getCell("B4").result, 0.5);
  const reopened = (await (await call("/" + second.id, teacher)).json()).data;
  assert.ok(!reopened.published);
  assert.equal(reopened.students[0].marks[0], "");
  assert.equal(reopened.hours, null);
  const entries = (await (await call("", teacher)).json()).data;
  assert.equal(entries.length, 2);
  assert.equal(entries.find(s => s.id === second.id).label, "Отделение 2");
  assert.equal((await call("/"+second.id, teacher, "DELETE", { revision: second.revision })).status, 200);
  const version = { revision: saved.revision };
  assert.equal((await call(record, owner, "DELETE", version)).status, 404);
  assert.equal((await call(record, teacher, "DELETE", { revision: 99 })).status, 409);
  assert.equal((await call(record, teacher, "DELETE", version)).status, 200);
  assert.equal((await call(record, teacher)).status, 404);
  assert.equal((await call(record, teacher, "PUT", saved)).status, 404);
  assert.deepEqual((await (await call("", teacher)).json()).data, []);
});

test("same complete group across forms, matching by name preserves existing members",async()=>{
 const {rosterAdditions}=await import("../shared/grade-roster.mjs");
 const {preferredGradeRoster}=await import("../server/grade-rosters.mjs");
 const records=new Map([
  ["grade_roster:college:1ПК24А",{names:["Тестова И.А."],fullNames:["Тестова Ирина Александровна"]}],
  ["grade_roster:college:1ПК24Б",{names:["Учебный Б.В."],fullNames:["Учебный Борис Васильевич"]}],
  ["grade_roster:college:ТИК26",{group:"ТИК-26",names:["Общая А.А."]}],
  ["grade_roster:teacher:1ТИК26",{group:"1-ТИК-26",names:["Личная О.В."]}]
 ]);
 const store={get:(_,id)=>records.get(id)};
 const combined=preferredGradeRoster(store,"teacher","1-пк-24");
 assert.deepEqual(combined.names,["Тестова И.А.","Учебный Б.В."]);
 assert.equal(combined.fullNames.length,2);
 assert.deepEqual(rosterAdditions(["Тестова И. А.","Добавлена Ю.В."],combined.fullNames),["Учебный Борис Васильевич"]);
 assert.deepEqual(rosterAdditions(["Тестова И.А."],["Тестова И.А.","Тестова И.А."]),["Тестова И.А."]);
 assert.deepEqual(rosterAdditions(combined.fullNames,combined.names),[]);
 assert.deepEqual(preferredGradeRoster(store,"teacher","1-ТИК-26").names,["Общая А.А."]);
 records.delete("grade_roster:college:1ПК24Б");
 assert.equal(preferredGradeRoster(store,"teacher","1-ПК-24"),null);
});
