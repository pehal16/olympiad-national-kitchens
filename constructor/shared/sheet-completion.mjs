import { hasSheetTemplate, moduleExamSubject } from "./grade-sheet.mjs";
import { hasFullStudentName } from "./grade-roster.mjs";

export function missingForPublication(kind, sheet) {
  const missing = [];
  if (!sheet.group.trim()) missing.push("группа");
  if (!sheet.specialty.trim()) missing.push("специальность");
  if (!sheet.subjects.length || sheet.subjects.some((s) => !s.trim())) missing.push("дисциплины");
  if (kind === "semester") {
    if (!sheet.year || !sheet.course) missing.push("учебный год и курс");
    if (!sheet.start || !sheet.end) missing.push("даты семестра");
    if (!sheet.curator.trim()) missing.push("куратор");
    if (sheet.hours == null) missing.push("проведённые часы");
    if (!sheet.students.length) missing.push("студенты");
    if (sheet.students.some((s) => !s.name.trim() || s.marks.length !== sheet.subjects.length || s.marks.some((m) => !m)))
      missing.push("имена и результаты по всем дисциплинам");
    if (sheet.students.some((s) => s.excused == null || s.unexcused == null))
      missing.push("пропуски (при отсутствии укажите 0)");
  } else {
    if (!sheet.date) missing.push("дата аттестации");
    if (!sheet.teachers.length || sheet.teachers.some((t) => !t.trim())) missing.push("преподаватель или комиссия");
    if (!sheet.rows.length) missing.push("студенты");
    if (sheet.rows.some((r) => !r.name.trim() || !r.grade)) missing.push("оценки или статусы всех студентов");
    if (!hasSheetTemplate(sheet.type, sheet.subjects)) missing.push("вид бланка");
    if (sheet.type.startsWith("complex-") && sheet.subjects.length < 2) missing.push("состав комплексной аттестации");
    if (moduleExamSubject(sheet)) {
      if (!sheet.chair?.trim() || !sheet.deputy?.trim()) missing.push("председатель и заместитель");
      if (sheet.rows.some((r) => !hasFullStudentName(r.name) || (/^[2-5]$/.test(r.grade) && !r.competency)))
        missing.push("полные ФИО и итоги освоения");
    } else if (["exam", "complex-exam"].includes(sheet.type) &&
        sheet.rows.some((r) => /^[2-5]$/.test(r.grade) && !r.ticket.trim())) missing.push("номера билетов");
  }
  return missing;
}
