import { reportSubject } from "./report-plan.mjs";
import { rosterInitials, groupKey } from "./grade-roster.mjs";
import { isUnattestedMark } from "./grade-sheet.mjs";
export const months = [
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
];
export const special = ["ЭКЗАМЕН", "ПА", "ГИА", "Консультации"];
export const formats = {
  term: "Часы за семестр",
  year: "Часы за год",
  grades: "Успеваемость",
};
export const periodMonths = (term) =>
  term === 1 ? months.slice(0, 4) : months.slice(4);
export const fullYear = (year) => year + "-" + (year + 1);
export const display = (value) =>
  value == null ? "" : String(value).replace(".", ",");
const sum = (values) =>
  Math.round(values.reduce((n, x) => n + (x ?? 0), 0) * 100) / 100;
const add = (values) => (values.some((x) => x != null) ? sum(values) : null);
export function hoursLine(term, group = "", title = "") {
  return {
    term,
    group,
    subject: title,
    title,
    category:
      special.find(
        (name) =>
          title.toUpperCase() === name.toUpperCase() ||
          title.toUpperCase().startsWith(name.toUpperCase() + " "),
      ) || "",
    tariff: null,
    removed: "",
    replacement: "",
    months: periodMonths(term).map(() => [null, null, null]),
  };
}
export function gradesLine(term, group = "", title = "", students = []) {
  const classified = students.map(({ name, grade }) => ({
    name,
    grade: grade === "unattested" || isUnattestedMark(grade) ? "н/а" : grade,
  }));
  const counts = ["2", "3", "4", "5", "н/а"].map(
    (mark) => classified.filter((s) => s.grade === mark).length,
  );
  return {
    term,
    group,
    subject: title,
    total: students.length,
    counts,
    absent: classified
      .filter((s) => s.grade === "н/а")
      .map((s) => rosterInitials(s.name) || s.name)
      .join(", "),
  };
}
export function results(row, year) {
  const [two, three, four, five, na] = row.counts;
  const quality = four + five,
    pass = quality + three;
  const recorded = sum(row.counts);
  // Official percentages use the class size. While it is unknown, show a
  // provisional calculation without writing an invented size into the form.
  const base = row.total || recorded;
  const pct = (n) =>
    recorded && recorded <= base ? display(Math.round((1000 * n) / base) / 10) : "";
  const pair = (n) => [recorded ? n : "", pct(n)];
  return {
    recorded,
    missing: row.total ? row.total - recorded : 0,
    quality: pct(quality),
    pass: pct(pass),
    cells: [
      row.group,
      row.total || "",
      reportSubject(year, row),
      ...pair(two),
      ...pair(three),
      ...pair(four),
      ...pair(five),
      ...pair(quality),
      ...pair(na),
      row.absent,
      ...pair(pass),
    ],
  };
}
export function loadTotals(records) {
  const total = (i) => add(records.flatMap((r) => r.months.map((m) => m[i])));
  const tariff = add(records.map((r) => r.tariff)),
    actual = total(0),
    removed = total(1),
    replacement = total(2);
  return {
    tariff,
    actual,
    removed,
    replacement,
    difference:
      tariff == null ||
      actual == null ||
      records.some(
        (r) => r.tariff == null || r.months.every((m) => m[0] == null),
      )
        ? null
        : sum([actual, -tariff, removed, -replacement]),
  };
}
// A blank line is not evidence of zero hours. An explicitly entered zero is.
export function annualTotal(records) {
  if (
    ![1, 2].every((t) => records.some((r) => r.term === t)) ||
    records.some((r) => r.months.every((m) => m[0] == null))
  )
    return null;
  return loadTotals(records).actual;
}
function buckets(list, key) {
  const result = new Map();
  for (const row of list) {
    const name = key(row);
    if (!result.has(name)) result.set(name, []);
    result.get(name).push(row);
  }
  return result;
}
const norm = (s) => s.trim().replace(/\s+/gu, " ").toUpperCase();
export function annualRows(records, year) {
  const hours = records.map((row) => {
    const subject = reportSubject(year, row);
    const title = !row.title || row.title === row.subject
      ? subject
      : reportSubject(year, { ...row, subject: row.title });
    return { ...row, subject, title };
  });
  const items = buckets(
    hours,
    (row) => row.category || norm(row.title || row.subject),
  );
  const totals = loadTotals(hours);
  const byTitle = [
    ...[...items.keys()].filter((k) => !special.includes(k)),
    ...special,
  ].map((key) => {
    const records = items.get(key) || [],
      first = records[0];
    const data = loadTotals(records);
    const note = (field, index) =>
      records
        .map((r) => {
          const count = add(r.months.map((m) => m[index]));
          return [display(count), r[field]].filter(Boolean).join(" ");
        })
        .filter(Boolean)
        .join(", ");
    return [
      first?.category || first?.title || first?.subject || key,
      display(data.tariff),
      note("removed", 1),
      note("replacement", 2),
      display(data.actual),
    ];
  });
  const groupMap = buckets(hours, (row) =>
    JSON.stringify([
      groupKey(row.group),
      norm(row.subject),
      row.category,
      norm(row.title || row.subject),
    ]),
  );
  const monthValues = (records) =>
    months.map((_, i) =>
      add(
        records
          .filter((r) => r.term === (i < 4 ? 1 : 2))
          .map((r) => r.months[i < 4 ? i : i - 4][0]),
      ),
    );
  const detail = [...groupMap.values()].map((list) => [
    list[0].group,
    list[0].subject,
    ...monthValues(list).map(display),
    display(loadTotals(list).actual),
  ]);
  return [
    {
      rows: byTitle,
      footer: [
        "ИТОГО",
        ...["tariff", "removed", "replacement", "actual"].map((k) =>
          display(totals[k]),
        ),
      ],
    },
    {
      rows: detail,
      footer: [
        "ИТОГО",
        "",
        ...monthValues(hours).map(display),
        display(totals.actual),
      ],
    },
  ];
}
export function reportTables(book, mode, term) {
  if (mode === "year") return annualRows(book.hours, book.year);
  if (mode === "grades")
    return [
      {
        rows: book.grades
          .filter((r) => r.term === term)
          .map((r) => results(r, book.year).cells),
      },
    ];
  const records = book.hours.filter((r) => r.term === term);
  const totals = loadTotals(records);
  return [
    {
      rows: records.map((r) => [
        r.group,
        reportSubject(book.year, r),
        display(r.tariff),
        ...r.months.flat().map(display),
        display(loadTotals([r]).actual),
      ]),
      footer: [
        "Всего:",
        display(totals.tariff),
        ...periodMonths(term).flatMap((_, i) =>
          [0, 1, 2].map((j) =>
            display(add(records.map((r) => r.months[i][j]))),
          ),
        ),
        display(totals.actual),
      ],
    },
  ];
}
export function reviewReport(book, mode, term) {
  const rows = (mode === "grades" ? book.grades : book.hours).filter(
    (r) => mode === "year" || r.term === term,
  );
  const errors = [], warnings = [];
  if (!rows.length) return { errors: ["Добавьте хотя бы одну строку."], warnings };
  const incomplete = mode === "grades" ? warnings : errors;
  if (!book.teacher.trim()) incomplete.push("Укажите ФИО преподавателя.");
  for (const [i, r] of rows.entries()) {
    const label = (r.group || "Строка " + (i + 1)) + " " + reportSubject(book.year, r);
    if (!r.subject.trim() || (!r.group.trim() && !r.category))
      incomplete.push("Заполните группу и предмет в строке " + (i + 1) + ".");
    if (mode === "grades") {
      const { recorded, missing } = results(r);
      if (missing < 0) errors.push(label + " — лишних оценок " + -missing + ".");
      else if (!r.total) warnings.push(label + " — укажите численность группы.");
      else if (missing) warnings.push(label + " — учтено " + recorded + " из " + r.total + ".");
    } else if (r.months.some(([fact, , sub]) => sub > (fact ?? 0)))
      errors.push(
        label + " — часы по замене превышают фактически проведённые.",
      );
  }
  return { errors, warnings };
}

export function problems(book, mode, term) {
  return reviewReport(book, mode, term).errors;
}
