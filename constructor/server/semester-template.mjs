import curriculum from "../shared/semester-curriculum.json" with { type: "json" };
import { groupKey } from "../shared/grade-roster.mjs";
import {
  blankSemester,
  currentSemesterPeriod,
  semesterCourse,
  semesterStudent,
} from "../shared/semester-sheet.mjs";
import {
  availableRosterGroups,
  preferredGradeRoster,
} from "./grade-rosters.mjs";

const alias = new Map(
  curriculum.plans.flatMap((plan) =>
    plan.groups.map((group) => [groupKey(group), plan]),
  ),
);

const findPlan = (group, year) =>
  year === curriculum.academicYear ? alias.get(groupKey(group)) : undefined;

export function withSemesterPlan(sheet) {
  const plan = findPlan(sheet.group, sheet.year);
  return {
    ...sheet,
    course: sheet.manualCourse && sheet.course ? sheet.course : plan
      ? String(plan.course)
      : sheet.course || semesterCourse(sheet.group, sheet.year),
    plannedHours:
      plan?.plannedHours?.[sheet.term - 1] ?? sheet.plannedHours ?? null,
  };
}

export function semesterTemplateOptions(store, userId, date) {
  const period = currentSemesterPeriod(date);
  const groupNames = [
    ...curriculum.plans.flatMap((plan) => plan.groups),
    ...availableRosterGroups(store, userId),
  ].map((group) => (groupKey(group) === "ТИК26" ? "1-ТИК-26" : group));
  const groups = [
    ...new Map(groupNames.map((group) => [groupKey(group), group])).values(),
  ].sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));
  return { ...period, groups };
}

export function semesterTemplate(store, userId, requestedGroup, term, date) {
  const { year } = currentSemesterPeriod(date);
  const key = groupKey(requestedGroup);
  const plan = findPlan(requestedGroup, year);
  const direct = preferredGradeRoster(store, userId, requestedGroup);
  const sharedBeautyRoster = /^1?ТИК26$/u.test(key)
    ? preferredGradeRoster(
        store,
        userId,
        key.startsWith("1") ? "ТИК-26" : "1-ТИК-26",
      )
    : undefined;
  const roster = direct ?? sharedBeautyRoster;
  const subgroups =
    !roster && key === "1ПК24"
      ? ["1-ПК-24а", "1-ПК-24б"].map((group) =>
          preferredGradeRoster(store, userId, group),
        )
      : [];
  const names =
    roster?.names ??
    (subgroups.length && subgroups.every((record) => record?.names.length)
      ? subgroups.flatMap((record) => record.names)
      : []);
  const columns = plan?.semesters[term - 1] ?? [];
  const group =
    direct?.group ??
    plan?.groups.find((label) => groupKey(label) === key) ??
    requestedGroup;
  return {
    draft: withSemesterPlan({
      ...blankSemester(year),
      group,
      term,
      course: plan ? String(plan.course) : "",
      specialty: plan?.specialty ?? "",
      subjects: columns.map((column) => column.title),
      students: names.map((name) => semesterStudent(name, columns.length)),
    }),
    forms: columns.map((column) => column.kind),
    source: plan
      ? {
          title: plan.source,
          url: plan.url || curriculum.sourceUrl,
          coverage: plan.coverage,
        }
      : null,
  };
}
