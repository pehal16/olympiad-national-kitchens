import curriculum from "./semester-curriculum.json" with { type: "json" };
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
    const modules = new Map();
    for (const row of all) {
      // A module in an exam title also occurs on assessment sheets without the exam prefix.
      const module = row.title.match(/(?:^|\s)(ПМ\.?\s*\d{1,2})\s+(.+)$/iu);
      if (module) {
        const id = key(module[1]);
        const title = module[1] + " " + module[2];
        modules.set(
          id,
          modules.has(id) && modules.get(id) !== title ? null : title,
        );
      }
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
    return {
      rows,
      all,
      lookup,
      modules,
      plannedHours: plan.plannedHours?.[index] ?? null,
      semester: (plan.course - 1) * 2 + index + 1,
    };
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
  const match = plan?.lookup.get(key(subject));
  return match?.hours
    ? { hours: match.hours, semester: plan.semester, title: match.title }
    : null;
}

// Preserve the compact source if several expanded names exceed the storage limit.
// Display and Word export still expand it in full.
export function storedSubject(year, row) {
  const full = reportSubject(year, row);
  return full.length <= 400 ? full : row.subject;
}

// This is a display projection for previously saved rows. No tariff, grouping
// override or original subject is changed when a report is opened or printed.
export function reportSubject(year, row) {
  const subject = row.subject.trim();
  if (!subject) return "";
  const plan = reportPlan(year, row.group, row.term);
  const resolve = (value) => {
    const id = key(value);
    if (plan?.lookup.has(id)) return plan.lookup.get(id)?.title;
    return plan?.modules.get(id);
  };
  const match = resolve(subject);
  if (match) return match;
  // Older hour records can have the full name only in the annual title.
  const saved = row.title?.trim();
  const code = saved?.match(prefix)?.[0];
  if (code && key(code) === key(subject) && saved.length > code.length)
    return saved;
  // A combined assessment can contain several bare indices. Never split a
  // manually written name at commas or rewrite only part of an ambiguous list.
  const parts = subject.split(/(\s*[,;+]\s*)/u);
  if (
    parts.length > 1 &&
    parts.every((s, i) => i % 2 || (s.match(prefix)?.[0] === s && resolve(s)))
  )
    return parts.map((s, i) => (i % 2 ? s : resolve(s))).join("");
  return subject;
}
