import assessments from "../shared/grade-assessment-catalog.json" with { type: "json" };
import curriculum from "../shared/semester-curriculum.json" with { type: "json" };
import { SHEET_TYPES } from "../shared/grade-sheet.mjs";
import { semesterYear } from "../shared/semester-sheet.mjs";
import { canonicalGroup, period } from "./semester-transfer.mjs";
import { semesterTemplateOptions } from "./semester-template.mjs";
import { fail } from "./util.mjs";

const matches = (key) => (plan) =>
  plan.groups.some((group) => canonicalGroup(group) === key);
const subjectKey = (subjects) =>
  subjects
    .map((s) =>
      s.toLocaleLowerCase("ru").replace(/[\s*]/gu, "").replace(/ё/gu, "е"),
    )
    .sort()
    .join("|");

function remaining(key, year, term, sheets) {
  if (year !== assessments.academicYear || year !== curriculum.academicYear)
    return null;
  const plan = assessments.plans.find(matches(key));
  const course = curriculum.plans.find(matches(key))?.course;
  if (!plan || !course) return null;
  const semester = (course - 1) * 2 + term;
  const scheduled = plan.entries.filter((e) => e.semester === semester);
  const done = new Set(sheets.map((s) => subjectKey(s.subjects)));
  const items = scheduled.flatMap((entry) => {
    const subjects = entry.subjects.map(({ code, title }) =>
      [code, title].filter(Boolean).join(" "),
    );
    if (done.has(subjectKey(subjects))) return [];
    return [
      {
        subject: subjects.join(" / "),
        title: SHEET_TYPES.find(([k]) => k === entry.type)[1],
      },
    ];
  });
  return { semester, items, total: scheduled.length };
}

// This directory contains publication metadata only. It never grants access to marks.
export function groupRegister(
  store,
  user,
  query,
  completed,
  authorized,
  summary,
) {
  const { group = "", year = assessments.academicYear, term = "1" } = query;
  fail(
    typeof group === "string" &&
      group.length <= 80 &&
      (!group || canonicalGroup(group)) &&
      year &&
      semesterYear(year) === year &&
      ["1", "2"].includes(term),
    "Выберите группу, год и семестр.",
  );
  const selected = canonicalGroup(group);
  const groups = new Map();
  const years = new Set([assessments.academicYear, year]);
  function add(name) {
    const key = canonicalGroup(name);
    if (key && !groups.has(key))
      groups.set(key, { name: key === "1ТИК26" ? "1-ТИК-26" : name, count: 0 });
    return groups.get(key);
  }
  const options = semesterTemplateOptions(store, user.id);
  years.add(options.year);
  options.groups.forEach(add);
  const entries = [],
    grades = [];
  for (const kind of ["grade", "semester"]) {
    for (const s of completed(kind)) {
      const when = period(kind, s);
      years.add(when.year);
      const entry = add(s.group);
      if (!entry || when.year !== year || when.term !== Number(term)) continue;
      entry.count++;
      if (canonicalGroup(s.group) !== selected) continue;
      if (kind === "grade") grades.push(s);
      const { title, teacher, subject } = summary(kind, s);
      entries.push({
        kind,
        title,
        teacher,
        subject,
        date: kind === "grade" ? s.date : s.end,
        ...(authorized(user, s, year) ? { id: s.id } : {}),
      });
    }
  }
  const compare = (a, b) => a.localeCompare(b, "ru", { numeric: true });
  return {
    groups: [...groups.values()].sort((a, b) => compare(a.name, b.name)),
    years: [...years].sort().reverse(),
    entries: entries.sort(
      (a, b) =>
        compare(a.kind, b.kind) ||
        compare(a.subject, b.subject) ||
        b.date.localeCompare(a.date),
    ),
    plan: selected ? remaining(selected, year, Number(term), grades) : null,
  };
}
