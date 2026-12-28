import curriculum from "./semester-curriculum.json" with { type: "json" };
import { hoursLine } from "./teacher-reports.mjs";
import { groupKey } from "./grade-roster.mjs";

// Match only within a specific group, intake, academic year and term.
// Codes like "МДК 01.02" and "МДК.01.02" refer to the same plan row.
const key = (text) =>
  text
    .toUpperCase()
    .replaceAll("Ё", "Е")
    .replace(/[\s.*№–—-]+/gu, "");
const prefix =
  /^(?:экзамен\s+по\s+)?[а-яё]{1,6}\.?\s*\d{1,2}(?:\.\d{1,2})*[а-яё]?\*?(?=\s|$)/iu;
const nameOnly = (title) => title.replace(prefix, "").trim();
const planYear = Number(curriculum.academicYear.slice(0, 4));
const groups = new Map();
for (const plan of curriculum.plans) {
  const terms = plan.semesters.map((rows, index) => {
    const all = [...rows, ...(plan.reportOnly?.[index] ?? [])];
    const lookup = new Map();
    for (const row of all) {
      const code = row.title.match(prefix)?.[0];
      const names = [row.title, nameOnly(row.title), code];
      if (code?.toUpperCase().startsWith("ЭКЗАМЕН ПО ПМ"))
        names.push(code.replace(/экзамен\s+по/iu, "Экзамен"));
      for (const alias of names) {
        if (!alias) continue;
        const id = key(alias);
        // A name shared by two modules (e.g. "Учебная практика") needs a code.
        if (lookup.has(id) && lookup.get(id) !== row) lookup.set(id, null);
        else lookup.set(id, row);
      }
    }
    return { rows, all, lookup, plannedHours: plan.plannedHours?.[index] ?? null, semester: (plan.course - 1) * 2 + index + 1 };
  });
  for (const group of plan.groups) groups.set(groupKey(group), terms);
}
export function reportPlan(year, group, term) {
  return year === planYear
    ? groups.get(groupKey(group))?.[term - 1]
    : undefined;
}
export function tariffHint(year, group, term, subject) {
  const plan = reportPlan(year, group, term);
  if (!plan) return null;
  const match = plan.lookup.get(key(subject));
  return match?.hours
    ? { hours: match.hours, semester: plan.semester, title: match.title }
    : null;
}
export function newReportHours(year, term, group, title) {
  // Use one title for year-end grouping even if a teacher entered just the code.
  const match = tariffHint(year, group, term, title);
  const row = hoursLine(term, group, match?.title ?? title);
  if (/^Э[.]\s*\d+\s+Экзамен/iu.test(row.title)) row.category = "ЭКЗАМЕН";
  return withPlanTariff(year, row);
}
export function rowTariff(year, row) {
  if (row.category && row.category !== "ЭКЗАМЕН") return null;
  const candidate = tariffHint(year, row.group, row.term, row.subject);
  if (
    row.category === "ЭКЗАМЕН" &&
    !candidate?.title.toLowerCase().includes("экзамен")
  )
    return null;
  return candidate;
}
export function withPlanTariff(year, row) {
  // Pre-existing numeric values (including zero) belong to the teacher.
  const manual =
    row.tariffSource === "manual" ||
    (row.tariffSource == null && row.tariff != null);
  return manual
    ? { ...row, tariffSource: "manual" }
    : {
        ...row,
        tariffSource: "plan",
        tariff: rowTariff(year, row)?.hours ?? null,
      };
}
