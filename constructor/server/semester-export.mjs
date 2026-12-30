import { semesterCaptions } from "../shared/semester-columns.mjs";
import ExcelJS from "exceljs";
import {
  SEMESTER_MARKS,
  SEMESTER_ABSENCE_HEADERS,
  SEMESTER_GRADE_TOTALS as markKinds,
  semesterLabel,
  semesterMarkLabel,
  semesterPersonHours,
  semesterSummary,
} from "../shared/semester-sheet.mjs";

const fill = (argb) => ({
  type: "pattern",
  pattern: "solid",
  fgColor: { argb },
});
const headerFill = fill("FFE5F1ED");
const summaryFill = fill("FFF2F6F4");
const line = { style: "thin", color: { argb: "FFB5C5BD" } };
const formula = (cell, expression, result) => {
  cell.value = { formula: expression, result: result ?? "" };
};
const formatDate = (date) => (date ? date.split("-").reverse().join(".") : "");

const a4 = {
  paperSize: 9,
  fitToPage: true,
  fitToWidth: 1,
  horizontalCentered: true,
  margins: {
    top: 0.3, bottom: 0.38, left: 0.28, right: 0.28,
    header: 0.12, footer: 0.16,
  },
};

// Excel repeats the entire rotated header on automatic page breaks. Prefer
// a single portrait register for a normal roster, then a two-page register
// for larger groups. Excel fits the final printable area to the printer.
function registerLayout(report, lastRow, lastColumn) {
  let width = 0;
  for (let c = 1; c <= lastColumn; c++) width += report.getColumn(c).width;
  let height = 0;
  for (let r = 1; r <= lastRow; r++) height += report.getRow(r).height ?? 15;
  // A4 with the margins above leaves about 555 × 793 pt. At 80% scale
  // that is ~130 Excel column units (5.25 pt each) by 990 row points.
  const portrait = width <= 130 && height > 640;
  const pages = height <= (portrait ? 990 : 680) ? 1 : 2;
  return {
    ...a4,
    orientation: portrait ? "portrait" : "landscape",
    fitToHeight: pages,
    // Even on a single page Excel reserves space for repeated titles.
    ...(pages === 2 && { printTitlesRow: "6:7" }),
    printArea: `A1:${report.getColumn(lastColumn).letter}${lastRow}`,
  };
}

function printCaption(title) {
  const lines = [""];
  for (const word of title.split(/\s+/u)) {
    const last = lines.at(-1);
    if (last && last.length + word.length + 1 > 32) lines.push(word);
    else lines[lines.length - 1] = last ? last + " " + word : word;
  }
  return lines;
}

function labeledCell(report, row, from, to, value, centered = false) {
  if (from < to) report.mergeCells(row, from, row, to);
  const cell = report.getCell(row, from);
  cell.value = value;
  cell.font = { name: "Arial", size: 10, bold: true };
  cell.alignment = {
    vertical: "middle",
    horizontal: centered ? "center" : "left",
    wrapText: true,
  };
  return cell;
}

function styleHeader(row) {
  row.height = 42;
  row.eachCell((cell) => {
    cell.font = {
      name: "Arial",
      size: 10,
      bold: true,
      color: { argb: "FF15382C" },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: "center",
      wrapText: true,
    };
    cell.fill = headerFill;
    cell.border = { top: line, left: line, right: line, bottom: line };
  });
}
function styleBody(sheet, begin, end, rows, columns) {
  for (let r = begin; r <= end; r++) {
    const row = sheet.getRow(r);
    row.height = rows[r - begin] ?? 22;
    for (let c = 1; c <= columns; c++) {
      const cell = row.getCell(c);
      cell.font = { name: "Arial", size: 10 };
      cell.alignment = {
        vertical: "middle",
        horizontal: c < 3 ? "left" : "center",
        wrapText: c < 3,
      };
      if (r % 2 === 0) cell.fill = summaryFill;
      cell.border = {
        bottom: line,
        right: line,
        ...(c === 1 && { left: line }),
      };
    }
  }
}

export async function exportSemesterWorkbook(sheet) {
  const book = new ExcelJS.Workbook();
  book.creator = "Горловский колледж технологий и сервиса";
  book.calcProperties.fullCalcOnLoad = true;
  const report = book.addWorksheet("Ведомость");
  const summary = book.addWorksheet("Показатели");
  const counts = semesterSummary({
    ...sheet,
    students: sheet.students.map((student) => ({
      ...student,
      excused: null,
      unexcused: null,
    })),
  });
  const personHours = semesterPersonHours(sheet);
  const first = 8;
  const last = first + sheet.students.length - 1;
  const fixed = 2 + sheet.subjects.length;
  const gradesFirst = report.getColumn(3).letter;
  const gradesLast = report.getColumn(fixed).letter;
  const countCols = Object.fromEntries(
    markKinds.map((mark, i) => [mark, report.getColumn(fixed + 1 + i).letter]),
  );
  const letter = (index) => report.getColumn(fixed + index).letter;
  const totalCols = fixed + 10;
  const printCols = fixed + 8;
  const headings = semesterCaptions(sheet);
  const captions = headings.map(printCaption);
  const widths = captions.map((lines) =>
    Math.max(6.6, 2.45 * lines.length + 0.8),
  );

  report.views = [{ state: "frozen", xSplit: 2, ySplit: 0 }];
  labeledCell(report, 1, 1, printCols, "ВЕДОМОСТЬ", true).font = {
    name: "Arial",
    size: 16,
    bold: true,
  };
  labeledCell(
    report,
    2,
    1,
    printCols,
    "о посещаемости и успеваемости",
    true,
  ).font = { name: "Arial", size: 12, bold: true };
  report.getRow(1).height = 25;
  report.getRow(2).height = 20;
  labeledCell(report, 3, 1, 2, `Группа: ${sheet.group}`);
  labeledCell(report, 3, 3, 5, `Учебный год: ${sheet.year}`, true);
  labeledCell(report, 3, 6, 8, semesterLabel(sheet), true);
  labeledCell(
    report,
    3,
    9,
    printCols,
    sheet.course ? `Курс: ${sheet.course}` : "",
    true,
  );
  labeledCell(
    report,
    4,
    1,
    6,
    sheet.specialty ? `Специальность: ${sheet.specialty}` : "",
  );
  labeledCell(
    report,
    4,
    7,
    8,
    sheet.start ? `Начало: ${formatDate(sheet.start)}` : "",
  );
  labeledCell(
    report,
    4,
    9,
    printCols,
    sheet.end ? `Конец: ${formatDate(sheet.end)}` : "",
  );
  labeledCell(
    report,
    5,
    1,
    5,
    sheet.curator ? `Куратор: ${sheet.curator}` : "",
  );
  const workload = [];
  if (personHours !== null) {
    workload.push(`Плановых часов на студента: ${sheet.plannedHours}`);
    workload.push(`Человеко-часы группы: ${personHours}`);
  }
  if (sheet.hours !== null) workload.push(`Проведено часов: ${sheet.hours}`);
  const workloadCell = labeledCell(
    report,
    5,
    6,
    printCols,
    workload.join(" · "),
  );
  if (personHours !== null) {
    const planned = `"Плановых часов на студента: "&'Показатели'!H2&" · Человеко-часы группы: "&'Показатели'!H3`;
    const actual =
      sheet.hours === null ? "" : `&" · Проведено часов: "&'Показатели'!B8`;
    formula(workloadCell, planned + actual, workloadCell.text);
  }
  report.getRow(3).height = 28;
  report.getRow(4).height = sheet.specialty?.length > 68 ? 42 : 28;
  report.getRow(5).height = personHours === null ? 28 : 32;
  for (const [from, to, label] of [
    [1, 2, "Список группы"],
    [3, fixed, "Дисциплины, МДК и практики"],
    [fixed + 1, fixed + 5, "Итоги по студенту"],
    [fixed + 6, printCols, "Пропущено занятий, ч"],
  ])
    labeledCell(report, 6, from, to, label, true);
  styleHeader(report.getRow(6));
  report.getRow(6).height = 28;
  report.getRow(7).values = [
    "№ п/п",
    "Ф.И.О. студента",
    ...captions.map((lines) => lines.join("\n")),
    ...markKinds.map((mark) => "Кол-во «" + mark + "»"),
    "Средний балл",
    ...SEMESTER_ABSENCE_HEADERS,
    "Все предметы сданы",
    "Все предметы на 4–5 или зачтены",
  ];
  report.getColumn(1).width = 5;
  report.getColumn(2).width = 25;
  for (let c = 3; c <= totalCols; c++)
    report.getColumn(c).width = widths[c - 3] ?? (c <= fixed + 5 ? 5 : 6);
  styleHeader(report.getRow(7));
  for (let c = 3; c <= printCols; c++) {
    const cell = report.getCell(7, c);
    cell.alignment = {
      ...cell.alignment,
      wrapText: c <= fixed,
      textRotation: 90,
    };
  }
  report.getRow(7).height = 190;
  report.getColumn(fixed + 9).hidden = true;
  report.getColumn(fixed + 10).hidden = true;

  const options = SEMESTER_MARKS.filter(Boolean).map(semesterMarkLabel).join(",");
  sheet.students.forEach((student, i) => {
    const r = first + i,
      stats = counts.students[i];
    const range = `${gradesFirst}${r}:${gradesLast}${r}`;
    const cell = (offset) => report.getCell(r, fixed + offset);
    report.getRow(r).values = [
      i + 1,
      student.name,
      ...student.marks.map((mark) =>
        /^[2-5]$/u.test(mark) ? Number(mark) : semesterMarkLabel(mark) || null,
      ),
    ];
    // Keep dropdowns on grade cells only. Printed headings repeat via pageSetup.
    for (let column = 3; column <= fixed; column++) {
      report.getCell(r, column).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: ['"' + options + '"'],
        showErrorMessage: true,
        errorTitle: "Проверьте оценку",
        error: "Введите число от 2 до 5 или выберите статус из списка.",
      };
    }
    for (const [j, mark] of markKinds.entries())
      formula(cell(j + 1), `COUNTIF(${range},${mark})`, stats.counts[mark]);
    const numericCells = `${letter(1)}${r}:${letter(4)}${r}`;
    const sum = markKinds
      .map((mark) => `${mark}*${countCols[mark]}${r}`)
      .join("+");
    formula(
      cell(5),
      `IF(SUM(${numericCells})=0,"",(${sum})/SUM(${numericCells}))`,
      stats.average,
    );
    cell(5).numFmt = "0.00";
    const hoursRange = `${letter(6)}${r}:${letter(7)}${r}`;
    formula(
      cell(8),
      `IF(COUNT(${hoursRange})=2,SUM(${hoursRange}),"")`,
      stats.missed,
    );
    const pass = [3, 4, 5].map((mark) => `${countCols[mark]}${r}`).join("+");
    // COUNT on this hidden column must include a recorded zero but skip a draft row.
    formula(
      cell(9),
      `IF(COUNTBLANK(${range})>0,"",IF(AND(${pass}+COUNTIF(${range},"зачт.")>0,${countCols["2"]}${r}+COUNTIF(${range},"н/*")=0),1,0))`,
      stats.graded ? Number(stats.complete) : null,
    );
    formula(
      cell(10),
      `IF(AND(${letter(9)}${r}=1,${countCols["3"]}${r}=0,${countCols["4"]}${r}+${countCols["5"]}${r}>0),1,0)`,
      Number(stats.strong),
    );
  });
  styleBody(
    report,
    first,
    last,
    sheet.students.map((student) =>
      Math.max(15, 13 * Math.ceil(student.name.length / 25)),
    ),
    totalCols,
  );
  report.autoFilter = { from: "A7", to: `${letter(8)}${last}` };
  // Reuse the spacer under the student rows. The sheet and the printed register
  // must reflect the same marks, including when only part of the group is graded.
  const groupRow = last + 1;
  styleBody(report, groupRow, groupRow, [18], printCols);
  labeledCell(report, groupRow, 1, 2, "Средний балл группы");
  const groupMean = report.getCell(groupRow, fixed + 5);
  formula(groupMean, `IF(ISNUMBER('Показатели'!B13),'Показатели'!B13,"")`, counts.grades.average);
  groupMean.numFmt = "0.00";
  groupMean.font = { name: "Arial", size: 10, bold: true };
  report.getRow(groupRow).eachCell(cell => { cell.fill = summaryFill; });
  const footer = last + 2;
  for (const [i, mark] of [...markKinds, "н/а"].entries()) {
    const row = footer + i;
    labeledCell(report, row, 1, 2, `Количество «${semesterMarkLabel(mark)}»`);
    sheet.subjects.forEach((_, index) => {
      const col = report.getColumn(index + 3).letter;
      formula(
        report.getCell(row, index + 3),
        `COUNTIF(${col}${first}:${col}${last},${mark === "н/а" ? '"Н/А"' : mark})`,
        counts.subjects[index].counts[mark],
      );
    });
  }
  styleBody(report, footer, footer + 4, [15, 15, 15, 15, 15], printCols);
  for (const offset of [6, 7, 8]) {
    report.mergeCells(footer + offset, 5, footer + offset, 7);
    report.getCell(footer + offset, 5).alignment = { horizontal: "center" };
  }
  labeledCell(report, footer + 6, 1, 4, "Студентов по списку");
  formula(report.getCell(footer + 6, 5), "'Показатели'!B2", counts.total);
  for (const [offset, label] of [[7, "Успеваемость группы"], [8, "Качество знаний"]]) {
    const caption = labeledCell(report, footer + offset, 1, 4, "");
    formula(
      caption,
      `"${label}, %"&IF('Показатели'!H4<'Показатели'!B2," ("&'Показатели'!H4&" из "&'Показатели'!B2&")","")`,
      label + ", %" + (counts.gradedRows < counts.total
        ? ` (${counts.gradedRows} из ${counts.total})` : ""),
    );
  }
  formula(
    report.getCell(footer + 7, 5),
    `IF('Показатели'!B4="","",'Показатели'!B4)`,
    counts.groupPassRate,
  );
  formula(
    report.getCell(footer + 8, 5),
    `IF('Показатели'!B5="","",'Показатели'!B5)`,
    counts.groupQualityRate,
  );
  report.getCell(footer + 7, 5).numFmt = report.getCell(footer + 8, 5).numFmt =
    "0.0%";
  labeledCell(report, footer + 10, 1, 6, "Куратор ________________________");
  labeledCell(
    report,
    footer + 11,
    1,
    8,
    "Заведующий отделением ________________________",
  );
  for (const row of [footer + 5, footer + 9])
    report.getRow(row).height = 8;
  for (const row of [footer + 10, footer + 11]) report.getRow(row).height = 20;
  report.pageSetup = registerLayout(report, footer + 11, printCols);
  report.headerFooter = { oddFooter: "&CСтраница &P из &N" };

  const reference = "'Ведомость'!";
  const groupRange = `${reference}${gradesFirst}${first}:${gradesLast}${last}`;
  const totalRange = `${reference}${letter(8)}${first}:${letter(8)}${last}`;
  const absenceRange = (offset) =>
    `${reference}${letter(offset)}${first}:${letter(offset)}${last}`;
  const rows = [
    ["Студентов", `COUNTA(${reference}B${first}:B${last})`, counts.total],
    ["Все дисциплины сданы", `SUM(${absenceRange(9)})`, counts.passedStudents],
    [
      "Успеваемость группы",
      `IF(COUNTBLANK(${groupRange})>0,IF(H4=0,"",B3/H4),B3/B2)`,
      counts.groupPassRate,
      "0.0%",
    ],
    [
      "Качество знаний в группе",
      `IF(H4=0,"",SUM(${absenceRange(10)})/H4)`,
      counts.groupQualityRate,
      "0.0%",
    ],
    ["Пустых оценок", `COUNTBLANK(${groupRange})`, counts.grades.counts[""]],
    [
      "Посещаемость",
      `IF(OR(B8<=0,H5=0,MAX(${totalRange})>B8),"",1-SUM(${totalRange})/(B8*H5))`,
      counts.attendanceRate,
      "0.0%",
    ],
    ["Проведено часов на студента", null, sheet.hours],
    [
      "Пропущено по уважительной причине",
      `IF(COUNT(${absenceRange(6)})=0,"",SUM(${absenceRange(6)}))`,
      null,
    ],
    [
      "Пропущено по неуважительной причине",
      `IF(COUNT(${absenceRange(7)})=0,"",SUM(${absenceRange(7)}))`,
      null,
    ],
  ];
  summary.getCell("A1").value = "ПОКАЗАТЕЛИ УСПЕВАЕМОСТИ И ПОСЕЩАЕМОСТИ";
  summary.getCell("A1").font = {
    name: "Arial",
    bold: true,
    size: 14,
    color: { argb: "FF15382C" },
  };
  summary.mergeCells("A1:G1");
  summary.getRow(1).height = 24;
  if (personHours !== null) {
    labeledCell(summary, 2, 4, 7, "Плановых часов на студента");
    labeledCell(summary, 3, 4, 7, "Плановые человеко-часы группы");
    summary.getCell("H2").value = sheet.plannedHours;
    formula(summary.getCell("H3"), "B2*H2", personHours);
  }
  labeledCell(summary, 4, 4, 7, "Студентов со всеми оценками");
  formula(summary.getCell("H4"), `COUNT(${absenceRange(9)})`, counts.gradedRows);
  labeledCell(summary, 5, 4, 7, "Студентов с данными о пропусках");
  formula(summary.getCell("H5"), `COUNT(${totalRange})`, counts.attendanceRows);
  rows.forEach(([label, expression, result, format], i) => {
    const r = i + 2;
    summary.getCell(r, 1).value = label;
    const cell = summary.getCell(r, 2);
    if (expression) formula(cell, expression, result);
    else cell.value = result;
    if (format) cell.numFmt = format;
  });
  summary.getCell("A11").value =
    "Успеваемость и качество знаний рассчитаны по студентам с результатами по всем дисциплинам. До заполнения всей группы проценты предварительные.";
  summary.getCell("A12").value =
    "Для посещаемости укажите проведённые часы и обе графы пропусков. Учитываются только заполненные пары. Если пропусков нет, укажите 0.";
  for (const r of [11, 12]) {
    summary.mergeCells(r, 1, r, 9);
    summary.getRow(r).height = 30;
    summary.getCell(r, 1).alignment = { wrapText: true, vertical: "middle" };
  }
  const groupNumerics = markKinds.map(
    (mark) => `COUNTIF(${groupRange},${mark})`,
  );
  const groupCount = groupNumerics.join("+");
  const groupPoints = groupNumerics
    .map((expr, i) => markKinds[i] + "*" + expr)
    .join("+");
  summary.getCell("A13").value = "Средний балл группы";
  formula(
    summary.getCell("B13"),
    `IF(${groupCount}=0,"",(${groupPoints})/(${groupCount}))`,
    counts.grades.average,
  );
  summary.getCell("B13").numFmt = "0.00";
  summary.getRow(14).values = [
    "Дисциплина",
    "5",
    "4",
    "3",
    "2",
    "Зачт.",
    "Н/зач.",
    "Н/А",
    "н/я",
    "н/д",
    "осв.",
    "Пусто",
    "Средний балл",
    "Успеваемость",
    "Доля «4» и «5»",
  ];
  summary.getColumn(1).width = 48;
  for (let c = 2; c <= 15; c++) summary.getColumn(c).width = c <= 12 ? 8 : 15;
  styleHeader(summary.getRow(14));
  headings.forEach((title, i) => {
    const r = i + 15;
    const result = counts.subjects[i];
    const col = report.getColumn(i + 3).letter;
    const range = `${reference}${col}${first}:${col}${last}`;
    summary.getCell(r, 1).value = title;
    [...markKinds, "зачт.", "н/зач.", "н/а", "н/я", "н/д", "осв."].forEach(
      (mark, j) =>
        formula(
          summary.getCell(r, j + 2),
          `COUNTIF(${range},${/^[2-5]$/u.test(mark) ? mark : '"' + semesterMarkLabel(mark) + '"'})`,
          result.counts[mark],
        ),
    );
    formula(summary.getCell(r, 12), `COUNTBLANK(${range})`, result.counts[""]);
    formula(
      summary.getCell(r, 13),
      `IF(SUM(B${r}:E${r})=0,"",(5*B${r}+4*C${r}+3*D${r}+2*E${r})/SUM(B${r}:E${r}))`,
      result.average,
    );
    formula(
      summary.getCell(r, 14),
      `IF(SUM(B${r}:J${r})=0,"",(SUM(B${r}:D${r})+F${r})/SUM(B${r}:J${r}))`,
      result.passRate,
    );
    formula(
      summary.getCell(r, 15),
      `IF(SUM(B${r}:E${r})=0,"",(B${r}+C${r})/SUM(B${r}:E${r}))`,
      result.qualityRate,
    );
    summary.getCell(r, 13).numFmt = "0.00";
    summary.getCell(r, 14).numFmt = summary.getCell(r, 15).numFmt = "0.0%";
  });
  styleBody(
    summary,
    15,
    14 + sheet.subjects.length,
    headings.map((title) => Math.max(25, 14 * Math.ceil(title.length / 42))),
    15,
  );
  for (let r = 15; r <= 14 + sheet.subjects.length; r++)
    summary.getCell(r, 2).alignment = { horizontal: "center", vertical: "middle" };
  summary.views = [{ state: "frozen", xSplit: 1, ySplit: 0 }];
  summary.pageSetup = {
    ...a4,
    orientation: "landscape",
    fitToHeight: 1,
    printArea: `A1:O${14 + sheet.subjects.length}`,
  };
  summary.headerFooter = { oddFooter: "&CСтраница &P из &N" };
  return Buffer.from(await book.xlsx.writeBuffer());
}
