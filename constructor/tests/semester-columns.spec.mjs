import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { blankSemester, semesterStudent } from "../shared/semester-sheet.mjs";
import { blankSheet } from "../shared/grade-sheet.mjs";
import { reportPlan } from "../shared/report-tariff.mjs";
import {
  columnFromPlan,
  placeColumn,
  semesterCaptions,
} from "../shared/semester-columns.mjs";
import { withSemesterPlan } from "../server/semester-template.mjs";
import { validateSemesterSheet } from "../server/semester-sheets.mjs";
import { validateSheet } from "../server/grade-sheets.mjs";
import { exportSemesterWorkbook } from "../server/semester-export.mjs";

const group = "1-ПКД-23";
const plan = reportPlan(2026, group, 1);
const planned = plan.rows.find((row) => row.kind === "exam" && row.hours);
const original = {
  ...blankSemester("2026/27"),
  group,
  subjects: [planned.title],
  students: [{ ...semesterStudent("Примеров Е.В.", 1), marks: ["5"] }],
};
const save = (sheet) => withSemesterPlan(validateSemesterSheet(sheet));

test("legacy semester headers keep the official print form and receive editable plan defaults", () => {
  const sheet = save(original);
  assert.equal(sheet.plannedHours, plan.plannedHours);
  assert.deepEqual(semesterCaptions(sheet), original.subjects);
  assert.deepEqual(sheet.subjectDetails[0], {
    activity: "Экзамен",
    print: false,
    hours: planned.hours,
    planTitle: planned.title,
  });
  const manual = { ...sheet, manualPlannedHours: true };
  for (const plannedHours of [0, null, 394]) {
    const after = save({ ...manual, plannedHours });
    assert.equal(save(after).plannedHours, plannedHours);
    assert.equal(
      save({ ...after, manualPlannedHours: false }).plannedHours,
      plan.plannedHours,
    );
  }
});

test("same-title columns retain separate marks, activities, and optional print text on both Excel sheets", async () => {
  const sheet = save(original);
  const details = {
    ...sheet.subjectDetails[0],
    activity: "Открытый урок",
    print: true,
    hours: 7,
  };
  const edited = save({
    ...sheet,
    ...placeColumn(sheet, 0, "Практика", details),
  });
  const result = save({
    ...edited,
    ...placeColumn(edited, 1, "Практика", columnFromPlan(null)),
  });
  assert.deepEqual(result.students[0].marks, ["5", ""]);
  assert.deepEqual(result.subjectDetails[0], details);
  assert.deepEqual(semesterCaptions(result), [
    "Практика (Открытый урок · 7 ч)",
    "Практика",
  ]);
  assert.deepEqual(original.students[0].marks, ["5"]);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await exportSemesterWorkbook(result));
  const page = workbook.getWorksheet("Ведомость");
  assert.equal(page.getCell("C7").value, semesterCaptions(result)[0]);
  assert.equal(page.getCell("C8").value, 5);
  assert.equal(page.getCell("D7").value, "Практика");
  assert.equal(page.getCell("D8").value, null);
  assert.equal(
    workbook.getWorksheet("Показатели").getCell("A15").value,
    semesterCaptions(result)[0],
  );
});

test("manual columns work without a curriculum and reject invalid or misaligned details", () => {
  const sheet = save({ ...original, group: "Учебная группа" });
  assert.deepEqual(sheet.subjectDetails, [columnFromPlan(null)]);
  assert.throws(
    () => save({ ...sheet, subjectDetails: [] }),
    /количество граф/,
  );
  for (const fields of [
    { hours: -1 },
    { hours: 1.5 },
    { hours: 10001 },
    { activity: "а".repeat(101) },
    { print: "false" },
  ]) {
    assert.throws(() =>
      save({
        ...sheet,
        subjectDetails: [{ ...columnFromPlan(null), ...fields }],
      }),
    );
  }
});

test("custom assessment subjects and specialty survive validation without losing grades", () => {
  const sheet = {
    ...blankSheet(),
    group,
    specialty: "Своё название",
    manualSpecialty: true,
    subjects: ["Второй предмет", "Первый предмет"],
    type: "complex-exam",
    rows: [{ name: "Примеров Е.В.", ticket: "4", grade: "5" }],
  };
  const result = validateSheet(validateSheet(sheet));
  assert.equal(result.manualSpecialty, true);
  assert.equal(result.specialty, sheet.specialty);
  assert.deepEqual(result.subjects, sheet.subjects);
  assert.deepEqual(result.rows, sheet.rows);
});
