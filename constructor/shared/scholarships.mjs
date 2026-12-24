import { semesterMark } from "./semester-sheet.mjs";
import { groupKey } from "./grade-roster.mjs";

export function programType(group, specialty = "") {
  const key = groupKey(group).replace(/^\d+/u, "").replace(/\d.*$/u, "");
  if (/^\d\d\.01\./u.test(specialty) || ["ПК", "ОБ", "ОБМ"].includes(key))
    return "profession";
  if (/^\d\d\.02\./u.test(specialty) || ["ПКД", "ТД", "ТДМ"].includes(key))
    return "specialty";
  return "";
}
export function nextPeriod(year, term) {
  const start = Number(year.slice(0, 4)) + (term === 2 ? 1 : 0);
  return {
    year: start + "/" + String(start + 1).slice(-2),
    term: term === 1 ? 2 : 1,
  };
}
export function newStudent(name = "") {
  return {
    name,
    marks: "",
    academic: "auto",
    orphan: "",
    disability: "",
    note: "",
    autoNote: true,
  };
}
export function suggestion(sheet, row) {
  const tokens = row.marks
    .trim()
    .split(/[\s,;]+/u)
    .map(semesterMark);
  const grades = tokens.filter((x) => /^[2-5]$/u.test(x));
  const incomplete =
    tokens.some((x) => !x) ||
    Boolean(sheet.expected && tokens.length !== sheet.expected);
  let sign = "",
    reason = "",
    note = "";
  if (incomplete) reason = "Проверьте оценки";
  else if (
    tokens.some((x) => ["н/а", "н/д", "н/зач.", "н/я", "2"].includes(x))
  ) {
    reason = "Есть задолженность или особый статус";
    if (tokens.includes("н/а")) note = "н/а";
    if (tokens.includes("2") || tokens.includes("н/зач.") || note) sign = "-";
  } else if (!grades.length) reason = "Нет числовых оценок";
  else if (grades.includes("3") && !sheet.program)
    reason = "Выберите вид программы";
  else {
    sign = grades.includes("3") && sheet.program === "specialty" ? "-" : "+";
    reason =
      sign === "-" ? "Есть тройка по специальности" : "По оценкам за семестр";
    if (grades.every((x) => x === "5")) note = "отличник";
  }
  if (row.orphan === "+" && sheet.course === "1" && sheet.term === 1) {
    sign = "";
    reason = "Первый семестр первого курса. Только социальная по образцу";
    note = "";
  }
  return { sign, reason, note };
}
export function result(sheet, row) {
  const auto = suggestion(sheet, row);
  return {
    academic: row.academic === "auto" ? auto.sign : row.academic,
    note: row.autoNote ? auto.note : row.note,
    reason: auto.reason,
  };
}
