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
export const COLLEGE =
  "ГОСУДАРСТВЕННОЕ БЮДЖЕТНОЕ ПРОФЕССИОНАЛЬНОЕ ОБРАЗОВАТЕЛЬНОЕ УЧРЕЖДЕНИЕ «ГОРЛОВСКИЙ КОЛЛЕДЖ ТЕХНОЛОГИЙ И СЕРВИСА»";
export const GRADE_WORDS = {
  5: "отлично",
  4: "хорошо",
  3: "удовлетворительно",
  2: "неудовлетворительно",
  pass: "зачтено",
  fail: "не зачтено",
  absent: "не явился",
  excluded: "не допущен",
};
export function gradeLabel(value) {
  return /^[2-5]$/u.test(value)
    ? `${value} (${GRADE_WORDS[value]})`
    : GRADE_WORDS[value] || "";
}
export function gradeOptions(type) {
  const keys = type === "credit" ? ["pass", "fail"] : ["5", "4", "3", "2"];
  return [
    ["", "—"],
    ...keys.map((key) => [key, gradeLabel(key)]),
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
    teachers: [teacher],
    date: "",
    initials: true,
    rows: [],
  };
}
export function readRoster(text) {
  const lines = String(text)
    .replace(/^\uFEFF/u, "")
    .split(/\r?\n/u)
    .filter((line) => line.trim());
  if (!lines.length || lines.length > 200)
    throw Error("Вставьте от 1 до 200 строк списка.");
  const names = lines.map((line) => {
    const cells = line
      .trim()
      .split(/\t|;/u)
      .map((cell) => cell.trim());
    if (/^\d+[.)]?$/u.test(cells[0]) && cells.length > 1) cells.shift();
    const name = cells[0]
      .replace(/^\d+[.)]?\s+/u, "")
      .replace(/\s+/gu, " ")
      .trim();
    if (!name || name.length > 160 || !/\p{L}/u.test(name))
      throw Error(
        "Проверьте ФИО в списке. Каждый студент должен быть на отдельной строке.",
      );
    return name;
  });
  if (
    new Set(names.map((name) => name.toLocaleLowerCase("ru"))).size !==
    names.length
  )
    throw Error("В списке есть одинаковые ФИО. Уточните их перед добавлением.");
  return names;
}
export function readGrades(text, type) {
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
  return String(text)
    .replace(/\r/gu, "")
    .trim()
    .split(/\n|\t/u)
    .map((cell, index) => {
      const value = cell.trim().toLocaleLowerCase("ru");
      const grade = aliases[value] || value;
      if (!allowed.has(grade))
        throw Error(`Неизвестная оценка в строке ${index + 1}.`);
      return grade;
    });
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
    absent: sheet.rows
      .filter((row) => row.grade === "absent")
      .map((row) => row.name),
  };
}
