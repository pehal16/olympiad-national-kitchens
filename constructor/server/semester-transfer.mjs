import {
  groupKey,
  hasFullStudentName,
  rosterInitials,
  rosterNameKey,
} from "../shared/grade-roster.mjs";
import {
  currentSemesterPeriod,
  semesterMark,
} from "../shared/semester-sheet.mjs";
import { gradeWords } from "../shared/grade-sheet.mjs";

export const canonicalGroup = (value) =>
  groupKey(value).replace(/^ТИК26$/u, "1ТИК26");
export const period = (kind, sheet) =>
  kind === "semester"
    ? { year: sheet.year, term: sheet.term }
    : currentSemesterPeriod(new Date(sheet.date + "T12:00:00Z"));

function uniqueNames(rows) {
  const result = new Map();
  for (const [index, row] of rows.entries()) {
    const key = rosterNameKey(rosterInitials(row.name));
    if (key) result.set(key, result.has(key) ? null : index);
  }
  return result;
}
function subjectParts(value) {
  const title = rosterNameKey(value).replace(/ё/gu, "е").replace(/\*/gu, "");
  const match = title.match(
    /^([а-яa-z]{1,6})[. ]*(\d{2}(?:\.\d{2})*)[. ]*(.*)$/u,
  );
  return {
    code: match ? match[1] + match[2] : "",
    title: (match?.[3] ?? title).trim(),
  };
}
function subjectIndex(subjects, sheet) {
  // A single joint grade cannot be inferred to apply to each constituent discipline.
  if (sheet.subjects.length !== 1 || sheet.type.startsWith("complex-"))
    return -1;
  const source = subjectParts(sheet.subjects[0]);
  const candidates = [];
  for (const [index, subject] of subjects.entries()) {
    const target = subjectParts(subject);
    if (source.code && target.code && source.code !== target.code) continue;
    if (
      source.title && target.title
        ? source.title === target.title
        : source.code && source.code === target.code
    )
      candidates.push(index);
  }
  return candidates.length === 1 ? candidates[0] : -1;
}

export function semesterTransfer(target, sources) {
  const people = uniqueNames(target.students);
  const cells = new Map();
  const issues = [];
  const changes = [];
  for (const source of sources) {
    const col = subjectIndex(target.subjects, source);
    if (col < 0) {
      issues.push({
        source: source.id,
        reason:
          source.subjects.length > 1
            ? "Комплексная оценка — проверьте вручную"
            : "Нет однозначной графы дисциплины",
      });
      continue;
    }
    const names = uniqueNames(source.rows);
    for (const row of source.rows) {
      const student = rosterInitials(row.name);
      const key = rosterNameKey(student);
      const r = people.get(key);
      const dest = target.students[r];
      if (
        !dest ||
        names.get(key) == null ||
        (hasFullStudentName(dest.name) &&
          hasFullStudentName(row.name) &&
          rosterNameKey(dest.name) !== rosterNameKey(row.name))
      ) {
        issues.push({
          source: source.id,
          student: student || "ФИО не распознано",
          reason: "Нет однозначного совпадения по ФИО",
        });
        continue;
      }
      const mark = semesterMark(gradeWords(row.grade));
      const id = r + ":" + col;
      if (!cells.has(id))
        cells.set(id, { r, col, marks: new Set(), identities: new Set() });
      cells.get(id).marks.add(mark);
      if (hasFullStudentName(row.name))
        cells.get(id).identities.add(rosterNameKey(row.name));
    }
  }
  const students = structuredClone(target.students);
  let same = 0;
  for (const { r, col, marks, identities } of cells.values()) {
    const old = students[r].marks[col];
    const [mark] = marks;
    if (identities.size > 1) {
      issues.push({
        r,
        col,
        reason: "Разные полные ФИО с одинаковыми инициалами",
      });
    } else if (!mark || marks.size !== 1 || (old && old !== mark)) {
      issues.push({
        r,
        col,
        reason: old
          ? "Уже стоит " + old + ". В источниках — " + [...marks].join(", ")
          : "Разные результаты — " + [...marks].join(", "),
      });
    } else if (!old) {
      students[r].marks[col] = mark;
      changes.push({ r, col, mark });
    } else same++;
  }
  const gaps = target.subjects
    .map((_, col) => ({
      col,
      rows: students.flatMap(({ marks }, r) => (marks[col] ? [] : [r])),
    }))
    .filter((item) => item.rows.length);
  return { students, review: { issues, changes, same, gaps } };
}
