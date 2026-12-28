import { readTickets } from "./grade-roster.mjs";

export { readRoster } from "./grade-roster.mjs";

export const SHEET_TYPES = [
  ["exam", "Экзамен", "ЭКЗАМЕНАЦИОННАЯ ВЕДОМОСТЬ"],
  ["complex-exam", "Комплексный экзамен", "ВЕДОМОСТЬ КОМПЛЕКСНОГО ЭКЗАМЕНА"],
  ["credit", "Зачёт", "ЗАЧЁТНАЯ ВЕДОМОСТЬ"],
  [
    "differentiated",
    "Дифференцированный зачёт",
    "ВЕДОМОСТЬ ДИФФЕРЕНЦИРОВАННОГО ЗАЧЁТА",
  ],
  [
    "complex-credit",
    "Комплексный дифференцированный зачёт (КДЗ)",
    "ВЕДОМОСТЬ КОМПЛЕКСНОГО ДИФФЕРЕНЦИРОВАННОГО ЗАЧЁТА",
  ],
  [
    "qualification",
    "Квалификационный экзамен",
    "ВЕДОМОСТЬ КВАЛИФИКАЦИОННОГО ЭКЗАМЕНА",
  ],
];
export function moduleExamSubject(sheet) {
  if (!["exam", "qualification"].includes(sheet?.type)) return "";
  const subjects = sheet.subjects?.filter((subject) => subject.trim()) ?? [];
  if (subjects.length !== 1) return "";
  const match = subjects[0].match(
    /(?:^|[\s—–])(?=ПМ\.?\s*\d{1,2}(?=\s|$|[.—–]))/iu,
  );
  return match ? subjects[0].slice(match.index + match[0].length).trim() : "";
}
export function hasSheetTemplate(type, subjects) {
  return type === "qualification"
    ? !!moduleExamSubject({ type, subjects })
    : SHEET_TYPES.some(([key]) => key === type);
}
export const MODULE_OUTCOMES = [
  ["", "—"],
  ["mastered", "Освоен"],
  ["not-mastered", "Не освоен"],
];
export const COLLEGE =
  "ГОСУДАРСТВЕННОЕ БЮДЖЕТНОЕ ПРОФЕССИОНАЛЬНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ «ГОРЛОВСКИЙ КОЛЛЕДЖ ТЕХНОЛОГИЙ И СЕРВИСА»";
export const GRADE_WORDS = {
  5: "отлично",
  4: "хорошо",
  3: "удовлетворительно",
  2: "неудовлетворительно",
  pass: "зачтено",
  fail: "не зачтено",
  unattested: "не аттестован",
  absent: "не явился",
  excluded: "не допущен",
};
export function gradeWords(value) {
  return GRADE_WORDS[value] || "";
}
export function gradeLabel(value) {
  if (value === "unattested") return "Н/А";
  return /^[2-5]$/u.test(value)
    ? `${value} (${GRADE_WORDS[value]})`
    : GRADE_WORDS[value] || "";
}
export function gradeOptions(type) {
  const keys = type === "credit" ? ["pass", "fail"] : ["5", "4", "3", "2"];
  return [
    ["", "—"],
    ...keys.map((key) => [key, gradeLabel(key)]),
    ["unattested", "Н/А"],
    ["absent", "Не явился"],
    ["excluded", "Не допущен"],
  ];
}
export function blankSheet(teacher = "") {
  return {
    type: "exam",
    number: "",
    institution: COLLEGE,
    group: "",
    specialty: "",
    subjects: [""],
    assessmentKey: "",
    teachers: [teacher],
    chair: "",
    deputy: "",
    date: "",
    secondDate: "",
    initials: true,
    rows: [],
  };
}
// One spelling rule for an individual cell and for a ticket followed by a mark.
const unattested = /(?:[нhn] *[./\\] *[аa]|не *атт?ест(?:ация|ован[ао]?))\.?/iu;
const unattestedCell = new RegExp("^" + unattested.source + "$", "iu");
const ticketSeparator = new RegExp("\\s+(?=(?:[2-5–—-]|" + unattested.source + ")$)", "iu");
export function isUnattestedMark(value) {
  return unattestedCell.test(String(value ?? "").trim().replace(/\s+/gu, " "));
}

export function readGrades(text, type, expected) {
  const aliases = {
    зачтено: "pass",
    зачет: "pass",
    зачёт: "pass",
    "не зачтено": "fail",
    незачет: "fail",
    незачёт: "fail",
    "н/я": "absent",
    "не явился": "absent",
    "не явилась": "absent",
    "не допущен": "excluded",
    "не допущена": "excluded",
  };
  const allowed = new Set(gradeOptions(type).map(([key]) => key));
  const cells = String(text)
    .replace(/^\uFEFF/u, "")
    .split(/\r\n|[\r\n\t]/u);
  // Spreadsheet copies can end in a newline. Empty student positions stay intact.
  if (
    cells.at(-1) === "" &&
    (expected === undefined || cells.length === expected + 1)
  )
    cells.pop();
  if (expected !== undefined && cells.length !== expected)
    throw Error(
      `Вставлено оценок ${cells.length}, а студентов ${expected}. Количество должно совпадать.`,
    );
  return cells.map((cell, index) => {
    const value = cell.trim().toLocaleLowerCase("ru");
    if (isUnattestedMark(value)) return "unattested";
    const grade = /^[-–—]$/u.test(value) ? "" : aliases[value] || value;
    if (!allowed.has(grade))
      throw Error(`Неизвестная оценка в строке ${index + 1}.`);
    return grade;
  });
}
export function readTicketGrades(text, type, expected) {
  const rows = text.replace(/^\uFEFF/u, "").split(/\r\n|[\n\r]/u);
  if (
    /^(?:(?:№|номер)\s*)?билет(?:а)?\s*[\t;,]\s*оценка$/iu.test(rows[0].trim())
  )
    rows.shift();
  if (rows.length === expected + 1 && rows.at(-1) === "") rows.pop();
  const tickets = [];
  const grades = [];
  for (const [index, row] of rows.entries()) {
    const cells = /[\t;,]/u.test(row)
      ? row.split(/[\t;,]/u)
      : row.trim().split(ticketSeparator);
    if (row.trim() && cells.length !== 2)
      throw Error(
        "В строке " +
          (index + 1) +
          " укажите билет и оценку. Для пропуска поставьте тире.",
      );
    tickets.push(cells[0] || "");
    grades.push(cells[1] || "");
  }
  return {
    tickets: readTickets(tickets.join("\n"), expected),
    grades: readGrades(grades.join("\n"), type, expected),
  };
}
export function shortName(name) {
  const [surname, ...parts] = name.trim().split(/\s+/u);
  return [
    surname,
    parts
      .map((part) => (/^[\p{L}]+$/u.test(part) ? part[0] + "." : part))
      .join(" "),
  ]
    .filter(Boolean)
    .join(" ");
}
export function numberWords(number) {
  const units = [
    "ноль",
    "один",
    "два",
    "три",
    "четыре",
    "пять",
    "шесть",
    "семь",
    "восемь",
    "девять",
  ];
  const teens = [
    "десять",
    "одиннадцать",
    "двенадцать",
    "тринадцать",
    "четырнадцать",
    "пятнадцать",
    "шестнадцать",
    "семнадцать",
    "восемнадцать",
    "девятнадцать",
  ];
  const tens = [
    "",
    "",
    "двадцать",
    "тридцать",
    "сорок",
    "пятьдесят",
    "шестьдесят",
    "семьдесят",
    "восемьдесят",
    "девяносто",
  ];
  const hundreds = ["", "сто", "двести"];
  const remainder = number % 100;
  return [
    hundreds[Math.floor(number / 100)],
    remainder < 10
      ? remainder || !number
        ? units[remainder]
        : ""
      : remainder < 20
        ? teens[remainder - 10]
        : [
            tens[Math.floor(remainder / 10)],
            remainder % 10 ? units[remainder % 10] : "",
          ]
            .filter(Boolean)
            .join(" "),
  ]
    .filter(Boolean)
    .join(" ");
}
export function sheetSummary(sheet) {
  const counts = Object.fromEntries(
    Object.keys(GRADE_WORDS).map((key) => [key, 0]),
  );
  for (const row of sheet.rows) if (row.grade) counts[row.grade]++;
  return {
    counts,
    admitted: sheet.rows.length - counts.excluded,
    missing: sheet.rows.filter((row) => !row.grade).length,
    // The printed footer combines both statuses. Keep the original marks for transfers.
    absent: sheet.rows
      .filter((row) => row.grade === "absent" || row.grade === "unattested")
      .map((row) => row.name),
  };
}
