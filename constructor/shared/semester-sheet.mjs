import { isUnattestedMark } from "./grade-sheet.mjs";

export const SEMESTER_MARKS = [
  "",
  "5",
  "4",
  "3",
  "2",
  "зачт.",
  "н/зач.",
  "н/а",
  "н/я",
  "н/д",
  "осв.",
];
export const MAX_SEMESTER_STUDENTS = 200;
export const MAX_SEMESTER_SUBJECTS = 60;
export const MAX_SEMESTER_SUBJECT_TITLE = 400;
export const SEMESTER_GRADE_TOTALS = ["5", "4", "3", "2"];
export const SEMESTER_ABSENCE_HEADERS = [
  "По уважительной причине, ч",
  "Без уважительной причины, ч",
  "Всего пропусков, ч",
];

const moscowCalendar = new Intl.DateTimeFormat("en", {
  timeZone: "Europe/Moscow",
  year: "numeric",
  month: "numeric",
});

export function currentSemesterPeriod(date = new Date()) {
  const parts = Object.fromEntries(
    moscowCalendar.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  const month = Number(parts.month);
  const start = Number(parts.year) - Number(month < 9);
  return {
    year: start + "/" + String(start + 1).slice(-2),
    term: month >= 2 && month <= 8 ? 2 : 1,
  };
}

const aliases = new Map([
  ["отлично", "5"],
  ["хорошо", "4"],
  ["удовлетворительно", "3"],
  ["неудовлетворительно", "2"],
  ["зачет", "зачт."],
  ["зачтено", "зачт."],
  ["зач", "зачт."],
  ["зачт", "зачт."],
  ["не зачтено", "н/зач."],
  ["н/з", "н/зач."],
  ["н/зач", "н/зач."],
  ["неявка", "н/я"],
  ["не явился", "н/я"],
  ["не явилась", "н/я"],
  ["не допущен", "н/д"],
  ["не допущена", "н/д"],
  ["осв", "осв."],
  ["освобожден", "осв."],
  ["освобождена", "осв."],
]);
export function semesterMark(value) {
  const text = String(value ?? "")
    .toLocaleLowerCase("ru")
    .trim()
    .replace(/ё/gu, "е")
    .replace(/\s*\/\s*/gu, "/")
    .replace(/\s+/gu, " ");
  if (/^[-–—]+$/u.test(text)) return "";
  if (SEMESTER_MARKS.includes(text)) return text;
  if (isUnattestedMark(text)) return "н/а";
  return aliases.get(text.replace(/\.$/u, "")) ?? null;
}

// Keep the existing lower-case status in saved registers and count keys.
export function semesterMarkLabel(mark) {
  return mark === "н/а" ? "Н/А" : mark;
}

export function semesterYear(value) {
  const match = String(value ?? "")
    .trim()
    .match(/^(20\d{2})\s*[/–—-]\s*(20\d{2}|\d{2})$/u);
  if (!match) return "";
  const next = Number(match[1]) + 1;
  return next === Number(match[2]) || next % 100 === Number(match[2])
    ? match[1] + "/" + String(next).slice(-2)
    : "";
}

export function semesterCourse(group, year) {
  const intake = String(group ?? "").match(/[-–—−](\d{2})\p{L}?$/u);
  const academicYear = semesterYear(year);
  if (!intake || !academicYear) return "";
  const course =
    Number(academicYear.slice(0, 4)) - 2000 - Number(intake[1]) + 1;
  return course >= 1 && course <= 6 ? String(course) : "";
}

export function semesterNumber({ group, year, course, term }) {
  const activeCourse = Number(course || semesterCourse(group, year)) || 1;
  return (activeCourse - 1) * 2 + term;
}

export function semesterLabel(sheet) {
  return `${semesterNumber(sheet)}-й семестр`;
}

export function semesterPersonHours(sheet) {
  return typeof sheet.plannedHours === "number"
    ? sheet.plannedHours * sheet.students.length
    : null;
}

export function academicDate(value) {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/u.test(value))
    return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
    ? ""
    : value;
}

export function blankSemester(year = "") {
  return {
    group: "",
    year,
    term: 1,
    course: "",
    specialty: "",
    curator: "",
    start: "",
    end: "",
    hours: null,
    plannedHours: null,
    subjects: [],
    students: [],
  };
}
export function semesterStudent(name, columns) {
  return {
    name,
    marks: Array(columns).fill(""),
    excused: null,
    unexcused: null,
  };
}

export function resultCounts(marks) {
  const counts = Object.fromEntries(SEMESTER_MARKS.map((mark) => [mark, 0]));
  for (const mark of marks) counts[mark]++;
  const numeric = counts["2"] + counts["3"] + counts["4"] + counts["5"];
  const scored = marks.length - counts[""] - counts["осв."];
  const passing = counts["3"] + counts["4"] + counts["5"] + counts["зачт."];
  const quality = counts["4"] + counts["5"];
  return {
    counts,
    numeric,
    scored,
    passing,
    quality,
    average: numeric
      ? (2 * counts["2"] +
          3 * counts["3"] +
          4 * counts["4"] +
          5 * counts["5"]) /
        numeric
      : null,
    passRate: scored ? passing / scored : null,
    qualityRate: numeric ? quality / numeric : null,
  };
}

export function semesterSummary(sheet) {
  let gradedRows = 0,
    passedStudents = 0,
    qualityStudents = 0,
    failingStudents = 0,
    reviewStudents = 0;
  let attendanceRows = 0,
    excused = 0,
    unexcused = 0;
  const students = sheet.students.map((student) => {
    const result = resultCounts(student.marks);
    const { counts, passing, quality } = result;
    const failed = counts["2"] + counts["н/зач."] > 0;
    const review = counts["н/а"] + counts["н/я"] + counts["н/д"] > 0;
    // A recorded failure or Н/А counts in the denominator. A blank does not.
    const graded =
      sheet.subjects.length > 0 &&
      student.marks.length === sheet.subjects.length &&
      !counts[""];
    if (graded) gradedRows++;
    const complete = graded && passing > 0 && !failed && !review;
    const strong = complete && quality > 0 && !counts["3"];
    if (complete) passedStudents++;
    if (strong) qualityStudents++;
    if (failed) failingStudents++;
    if (review || counts[""]) reviewStudents++;
    const attendance =
      Number.isFinite(student.excused) && Number.isFinite(student.unexcused);
    if (attendance) {
      attendanceRows++;
      excused += student.excused;
      unexcused += student.unexcused;
    }
    return {
      ...result,
      graded,
      complete,
      strong,
      failed,
      review,
      missed: attendance ? student.excused + student.unexcused : null,
    };
  });
  const grades = resultCounts(
    sheet.students.flatMap((student) => student.marks),
  );
  const total = sheet.students.length;
  const hoursConsistent =
    sheet.hours > 0 &&
    students.every((row) => row.missed === null || row.missed <= sheet.hours);
  return {
    students,
    grades,
    total,
    gradedRows,
    passedStudents,
    qualityStudents,
    failingStudents,
    reviewStudents,
    groupPassRate: gradedRows ? passedStudents / gradedRows : null,
    groupQualityRate: gradedRows ? qualityStudents / gradedRows : null,
    subjects: sheet.subjects.map((_, index) =>
      resultCounts(sheet.students.map((student) => student.marks[index])),
    ),
    attendanceRows,
    excused: attendanceRows ? excused : null,
    unexcused: attendanceRows ? unexcused : null,
    attendanceRate:
      attendanceRows && hoursConsistent
        ? 1 - (excused + unexcused) / (sheet.hours * attendanceRows)
        : null,
  };
}

export function readSemesterPaste(text, maxRows, maxColumns) {
  if (text.length > 100_000) throw Error("Выберите меньший диапазон.");
  const rows = text.replace(/\r\n?/gu, "\n").split("\n");
  if (rows.at(-1) === "") rows.pop();
  const values = rows.map((row) => row.split(/[\t;]/u));
  if (values.length > maxRows || values.some((row) => row.length > maxColumns))
    throw Error(
      "Диапазон больше свободного места справа или ниже. Добавьте строки или дисциплины.",
    );
  return values.map((row, i) =>
    row.map((entry, j) => {
      const mark = semesterMark(entry);
      if (mark === null)
        throw Error(
          `Проверьте значение в строке ${i + 1}, столбце ${j + 1} вставляемого блока.`,
        );
      return mark;
    }),
  );
}
