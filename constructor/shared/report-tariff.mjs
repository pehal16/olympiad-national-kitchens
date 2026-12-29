import { hoursLine } from "./teacher-reports.mjs";
import { storedSubject, tariffHint } from "./report-plan.mjs";
export { reportPlan, tariffHint } from "./report-plan.mjs";

export function newReportHours(year, term, group, title) {
  // Use one title for year-end grouping even if a teacher entered just the code.
  const row = hoursLine(
    term,
    group,
    storedSubject(year, { term, group, subject: title }),
  );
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
