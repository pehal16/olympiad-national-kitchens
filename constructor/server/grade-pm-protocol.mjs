import {
  MODULE_OUTCOMES,
  gradeLabel,
  numberWords,
  sheetSummary,
  shortName,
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

function moduleLines(text, widthOf) {
  const tokens = text.trim().split(/\s+/u);
  for (const size of [13, 12, 11, 10, 9]) {
    const lines = [];
    let line = "";
    for (const token of tokens) {
      const proposed = line ? line + " " + token : token;
      if (line && widthOf(proposed) * size > 462) {
        lines.push(line);
        line = token;
      } else {
        line = proposed;
      }
    }
    lines.push(line);
    if (
      lines.length <= 3 &&
      lines.every((value) => widthOf(value) * size <= 462)
    )
      return { size, lines };
  }
  fail(false, "Название профессионального модуля не помещается в протокол.");
}

export function moduleProtocol(sheet, subject, measured, widthOf, months) {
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
    const statement =
      subject +
      (sheet.group ? " (группа " + sheet.group + ")" : "") +
      " и постановила:";
    const { lines, size } = moduleLines(statement, widthOf);
    for (const [index, line] of lines.entries())
      put(
        0,
        line,
        [85.1, [472.3, 453.8, 435.2][index], 463],
        size,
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
      put(page, row.name, [123, y, 191], 12, "ФИО студента", {
        shorthand: shortName(row.name),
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
    if (rows.length) {
      const { admitted, counts, absent } = sheetSummary({ rows });
      put(1, numberWords(admitted), [157, admittedY + 2, 171], 12, "Допущено");
      const totals = [
        ["5", 468, admittedY, 72],
        ["4", 137, otherY, 177],
        ["3", 457, otherY, 82],
        ["2", 223, poorY, 125],
      ];
      for (const [mark, x, y, width] of totals) {
        if (counts[mark])
          put(
            1,
            numberWords(counts[mark]),
            [x, y + 2, width],
            12,
            "Итоги экзамена",
          );
      }
      if (absent.length) {
        const count = numberWords(absent.length);
        const text = count + ", " + absent.map(shortName).join(", ");
        put(
          1,
          widthOf(text) * 9 <= 442 ? text : count,
          [87, absentY + 2, 442],
          12,
          "Не сдавали",
        );
      }
    }
    if (sheet.date) {
      const [year, month, day] = sheet.date.split("-");
      fail(year.startsWith("20"), "В бланке указан год в формате 20__.");
      put(1, String(Number(day)), [91, dateY + 2, 29], 12, "День", {
        align: "center",
      });
      put(1, months[Number(month) - 1], [126, dateY + 2, 104], 12, "Месяц", {
        align: "center",
      });
      put(1, year.slice(2), [236, dateY + 2, 23], 12, "Год", {
        align: "center",
      });
    }
    parts.push({ pages, extended });
  }
  return parts;
}
