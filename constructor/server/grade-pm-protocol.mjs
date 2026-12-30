import {
  MODULE_OUTCOMES,
  gradeLabel,
  numberWords,
  sheetSummary,
} from "../shared/grade-sheet.mjs";
import { fail } from "./util.mjs";

const firstRows = [
  330.41, 310.97, 291.41, 271.97, 252.41, 232.97, 213.38, 193.94, 174.38,
  154.94, 135.38, 115.94, 96.384, 76.944,
];
const continuationRows = [
  689.74, 670.18, 650.74, 631.18, 611.74, 592.18, 572.71, 553.15, 533.71,
  514.15, 494.71, 475.15,
];
const capacity = firstRows.length + continuationRows.length;
const outcomes = Object.fromEntries(MODULE_OUTCOMES.slice(1));

export const protocolTextSize = 14;

function wrapText(
  text,
  firstWidth,
  widthOf,
  size = protocolTextSize,
  nextWidth = 462,
) {
  const lines = [];
  let line = "";
  const fits = (value) =>
    widthOf(value) * size <= (lines.length ? nextWidth : firstWidth);
  for (const word of text.trim().split(/\s+/u).filter(Boolean)) {
    const proposed = line ? line + " " + word : word;
    if (fits(proposed)) {
      line = proposed;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of word) {
      if (line && !fits(line + character)) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  lines.push(line);
  return lines;
}

export function protocolHeading(sheet, subject, widthOf) {
  const fields = [
    ["Профессия/специальность:", 251, sheet.specialty],
    ["Председатель комиссии:", 237, sheet.chair],
    ["Заместитель председателя:", 251, sheet.deputy],
    ["Члены комиссии:", 194, sheet.teachers.filter(Boolean).join(", ")],
  ].map(([label, x, value]) => ({
    label,
    x,
    lines: wrapText(value || "", 549 - x, widthOf),
  }));
  const statement =
    subject +
    (sheet.group ? " (группа " + sheet.group + ")" : "") +
    " и постановила:";
  const module = wrapText(statement, 462, widthOf);
  // A name a few points wider than the cell should not cost an extra
  // line on every row. Keep 12 pt, allow up to 10% horizontal compression
  // and wrap longer names at full width, identically in PDF and Word.
  const names = sheet.rows.map(({ name }) => {
    const text = name.trim().replace(/\s+/gu, " ");
    if (widthOf(text) * 12 * 0.9 <= 187) return [text];
    return wrapText(text, 187, widthOf, 12, 187);
  });
  const extra = names.reduce((n, lines) => n + (lines.length - 1) * 15, 0);
  const rowHeight = Math.max(
    15,
    Math.min(19.5, Math.floor((600 - extra) / Math.max(1, names.length))),
  );
  return {
    fields,
    module,
    names,
    heights: names.map((lines) => rowHeight + (lines.length - 1) * 15),
    flows:
      sheet.rows.length > capacity ||
      fields.some(({ lines }) => lines.length > 1) ||
      module.length > 3 ||
      names.some((lines) => lines.length > 1),
  };
}

export function protocolStudent(row, index) {
  return [
    String(index + 1),
    row.name,
    gradeLabel(row.grade),
    outcomes[row.competency] || "",
  ];
}

function protocolDates(sheet, months) {
  return [sheet.date, sheet.secondDate].filter(Boolean).map((date) => {
    const [year, month, day] = date.split("-");
    fail(year.startsWith("20"), "В бланке указан год в формате 20__.");
    return [String(Number(day)), months[Number(month) - 1], year.slice(2)];
  });
}

export const formatProtocolDate = ([day, month, year]) =>
  "«" + day + "» " + month + " 20" + year + " г.";

export function placeProtocolDates(dates, y, put) {
  if (!dates.length) return;
  const [day, month, year] = dates[0];
  put(day, [91, y, 29], 12, "День", { align: "center" });
  put(month, [126, y, 104], 12, "Месяц", { align: "center" });
  put(year, [236, y, 23], 12, "Год", { align: "center" });
  if (dates[1])
    put(
      "и " + formatProtocolDate(dates[1]),
      [282, y, 248],
      12,
      "Вторая дата аттестации",
    );
}

export function protocolResults(sheet, months, widthOf) {
  const { rows } = sheet;
  const { admitted, counts, absent } = sheetSummary({ rows });
  const marks = ["5", "4", "3", "2"].map((key) =>
    counts[key] ? numberWords(counts[key]) : "",
  );
  const count = absent.length ? numberWords(absent.length) : "";
  const missing = absent.length ? count + ", " + absent.join(", ") : "";
  return {
    admitted: rows.length ? numberWords(admitted) : "",
    marks,
    missing: widthOf(missing) * 9 <= 442 ? missing : count,
    dates: protocolDates(sheet, months),
  };
}

export function moduleProtocol(sheet, heading, measured, widthOf, months) {
  const parts = [];
  for (
    let offset = 0;
    offset < Math.max(1, sheet.rows.length);
    offset += capacity
  ) {
    const rows = sheet.rows.slice(offset, offset + capacity);
    const extended = rows.length > firstRows.length;
    const pages = [[], []];
    const put = (page, ...args) => {
      const field = measured(...args);
      if (field) pages[page].push(field);
    };
    put(0, sheet.specialty, [251, 660.22, 299], 14, "Профессия/специальность");
    put(0, sheet.chair || "", [237, 631.78, 312], 14, "Председатель комиссии");
    put(
      0,
      sheet.deputy || "",
      [251, 603.22, 298],
      14,
      "Заместитель председателя",
    );
    put(
      0,
      sheet.teachers.filter(Boolean).join(", "),
      [194, 574.63, 355],
      14,
      "Члены комиссии",
    );
    for (const [index, line] of heading.module.entries())
      put(
        0,
        line,
        [85.1, [472.3, 453.8, 435.2][index], 463],
        protocolTextSize,
        "Профессиональный модуль",
      );

    for (const [index, row] of rows.entries()) {
      const page = index < firstRows.length ? 0 : 1;
      const y = page
        ? continuationRows[index - firstRows.length]
        : firstRows[index];
      put(page, String(offset + index + 1), [87, y, 29], 12, "Номер строки", {
        align: "center",
      });
      put(page, row.name, [123, y, 187], 12, "Полные ФИО студента", {
        minScale: 90,
      });
      put(page, gradeLabel(row.grade), [322, y, 109], 12, "Итоговая оценка", {
        align: "center",
      });
      put(
        page,
        outcomes[row.competency] || "",
        [439, y, 110],
        12,
        "Итог освоения",
        { align: "center" },
      );
    }
    const [admittedY, otherY, poorY, absentY, dateY] = extended
      ? [456.43, 427.99, 399.41, 354.89, 204.98]
      : [772.08, 743.5, 714.94, 670.54, 520.51];
    const result = protocolResults({ ...sheet, rows }, months, widthOf);
    put(1, result.admitted, [157, admittedY + 2, 171], 12, "Допущено");
    const totals = [
      [468, admittedY, 72],
      [137, otherY, 177],
      [457, otherY, 82],
      [223, poorY, 125],
    ];
    for (const [i, [x, y, width]] of totals.entries())
      put(1, result.marks[i], [x, y + 2, width], 12, "Итоги экзамена");
    put(1, result.missing, [87, absentY + 2, 442], 12, "Не сдавали");
    placeProtocolDates(result.dates, dateY + 2, (...args) => put(1, ...args));
    parts.push({ pages, extended });
  }
  return parts;
}
