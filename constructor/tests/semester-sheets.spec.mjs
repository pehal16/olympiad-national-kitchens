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
import {
  blankSemester,
  readSemesterPaste,
  semesterSummary,
} from "../shared/semester-sheet.mjs";

const example = {
  ...blankSemester("2026/27"),
  group: "1-ПРИМЕР-26",
  course: "1",
  start: "2026-09-01",
  end: "2026-12-29",
  hours: 30,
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
  const draft = structuredClone(example);
  draft.students[0].marks[0] = "";
  draft.students[0].unexcused = null;
  assert.equal(semesterSummary(draft).groupPassRate, null);
  assert.equal(semesterSummary(draft).attendanceRate, null);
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

test("Excel export reopens with live formulas, cached metrics, and an exact student round trip", async () => {
  const buffer = await exportSemesterWorkbook(example);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(buffer);
  const sheet = book.getWorksheet("Ведомость");
  assert.equal(sheet.getCell("C8").value, 5);
  assert.equal(sheet.getCell("F8").formula, "COUNTIF(C8:E8,5)");
  assert.equal(sheet.getCell("F8").result, 1);
  assert.equal(sheet.getCell("J8").result, 4.5);
  assert.equal(sheet.getCell("M8").result, 0);
  const totals = book.getWorksheet("Показатели");
  assert.equal(totals.getCell("B4").result, 2 / 3);
  assert.match(totals.getCell("B4").formula, /COUNTBLANK/u);
  assert.equal(totals.getCell("B7").result, 1 - 6 / 90);
  assert.equal(totals.getCell("B13").result, 18 / 5);
  assert.equal(totals.getCell("O15").result, 2 / 3);
  const result = await inspectSemesterWorkbook(buffer);
  assert.deepEqual(result.tabs[0].draft, example);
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
});
