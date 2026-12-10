import ExcelJS from "exceljs";
import { semesterSummary } from "../shared/semester-sheet.mjs";

const fill = (argb) => ({
  type: "pattern",
  pattern: "solid",
  fgColor: { argb },
});
const headerFill = fill("FFE5F1ED");
const summaryFill = fill("FFF2F6F4");
const markKinds = ["5", "4", "3", "2"];
const formula = (cell, expression, result) => {
  cell.value = { formula: expression, result: result ?? "" };
};
const formatDate = (date) => (date ? date.split("-").reverse().join(".") : "");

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
    cell.border = { bottom: { style: "thin", color: { argb: "FFB5CDC2" } } };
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
    }
  }
}

export async function exportSemesterWorkbook(sheet) {
  const book = new ExcelJS.Workbook();
  book.creator = "Горловский колледж технологий и сервиса";
  book.calcProperties.fullCalcOnLoad = true;
  const report = book.addWorksheet("Ведомость");
  const summary = book.addWorksheet("Показатели");
  const counts = semesterSummary(sheet);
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

  report.views = [{ state: "frozen", xSplit: 2, ySplit: 7 }];
  report.pageSetup = {
    orientation: "landscape",
    paperSize: fixed > 17 ? 8 : 9,
    fitToPage: true,
    fitToWidth: fixed > 26 ? 2 : 1,
    fitToHeight: 0,
    printTitlesRow: "1:7",
    printTitlesColumn: "A:B",
    margins: {
      top: 0.35,
      bottom: 0.35,
      left: 0.28,
      right: 0.28,
      header: 0.15,
      footer: 0.15,
    },
  };
  const title = "СВОДНАЯ ВЕДОМОСТЬ УСПЕВАЕМОСТИ И ПОСЕЩАЕМОСТИ";
  report.mergeCells(1, 1, 1, Math.min(7, totalCols));
  report.getCell("A1").value = title;
  report.getCell("A1").font = {
    name: "Arial",
    size: 14,
    bold: true,
    color: { argb: "FF15382C" },
  };
  report.getCell("A1").alignment = { vertical: "middle", wrapText: true };
  report.getRow(1).height = 30;
  const details = [
    [`Группа: ${sheet.group}`, `Учебный год: ${sheet.year}`],
    [`${sheet.term}-й семестр`, sheet.course ? `Курс: ${sheet.course}` : ""],
    [
      sheet.specialty ? `Специальность: ${sheet.specialty}` : "",
      sheet.start ? `Начало: ${formatDate(sheet.start)}` : "",
    ],
    [
      sheet.curator ? `Куратор: ${sheet.curator}` : "",
      sheet.hours !== null ? `Проведено часов: ${sheet.hours}` : "",
    ],
    [sheet.end ? `Конец: ${formatDate(sheet.end)}` : "", ""],
  ];
  details.forEach(([left, right], i) => {
    const row = i + 2;
    report.mergeCells(row, 1, row, 2);
    report.mergeCells(row, 3, row, Math.min(7, totalCols));
    for (const [col, text] of [
      [1, left],
      [3, right],
    ]) {
      const cell = report.getCell(row, col);
      cell.value = text;
      cell.font = { name: "Arial", size: 10 };
      cell.alignment = { vertical: "middle", wrapText: true };
    }
    report.getRow(row).height = i >= 2 ? 32 : 20;
  });
  report.getRow(7).values = [
    "№",
    "Ф.И.О. студента",
    ...sheet.subjects,
    ...markKinds.map((mark) => "Кол-во «" + mark + "»"),
    "Средний балл",
    "Уваж., ч",
    "Неув., ч",
    "Всего пропусков, ч",
    "Все предметы сданы",
    "Все предметы на 4–5 или зачтены",
  ];
  report.getColumn(1).width = 6;
  report.getColumn(2).width = 31;
  const subjectWidths = sheet.subjects.map((title) =>
    Math.max(15, Math.min(34, Math.ceil(title.length / 6))),
  );
  for (let c = 3; c <= totalCols; c++)
    report.getColumn(c).width = subjectWidths[c - 3] ?? 12;
  styleHeader(report.getRow(7));
  report.getRow(7).height = Math.max(
    50,
    Math.min(
      260,
      14 *
        Math.max(
          ...sheet.subjects.map((title, i) =>
            Math.ceil(title.length / (subjectWidths[i] - 3)),
          ),
        ),
    ),
  );

  const attendanceNotes = [];
  sheet.students.forEach((student, i) => {
    const r = first + i,
      stats = counts.students[i];
    const range = `${gradesFirst}${r}:${gradesLast}${r}`;
    const cell = (offset) => report.getCell(r, fixed + offset);
    report.getRow(r).values = [
      i + 1,
      student.name,
      ...student.marks.map((mark) =>
        /^[2-5]$/u.test(mark) ? Number(mark) : mark || null,
      ),
    ];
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
    cell(6).value = student.excused;
    cell(7).value = student.unexcused;
    const hoursRange = `${letter(6)}${r}:${letter(7)}${r}`;
    formula(
      cell(8),
      `IF(COUNT(${hoursRange})=2,SUM(${hoursRange}),"")`,
      stats.missed,
    );
    const pass = [3, 4, 5].map((mark) => `${countCols[mark]}${r}`).join("+");
    formula(
      cell(9),
      `IF(AND(COUNTBLANK(${range})=0,${pass}+COUNTIF(${range},"зачт.")>0,${countCols["2"]}${r}+COUNTIF(${range},"н/*")=0),1,0)`,
      Number(stats.complete),
    );
    formula(
      cell(10),
      `IF(AND(${letter(9)}${r}=1,${countCols["3"]}${r}=0,${countCols["4"]}${r}+${countCols["5"]}${r}>0),1,0)`,
      Number(stats.strong),
    );
    if (sheet.hours > 0 && stats.missed > sheet.hours) attendanceNotes.push(r);
  });
  styleBody(
    report,
    first,
    last,
    sheet.students.map((student) =>
      Math.max(22, 14 * Math.ceil(student.name.length / 28)),
    ),
    totalCols,
  );
  report.autoFilter = { from: "A7", to: `${letter(10)}${last}` };
  report.getCell(last + 2, 2).value = "Куратор ________________________";
  report.getCell(last + 3, 2).value =
    "Заведующий отделением ________________________";
  report.pageSetup.printArea = `A1:${letter(10)}${last + 3}`;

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
      `IF(COUNTBLANK(${groupRange})>0,"",B3/B2)`,
      counts.groupPassRate,
      "0.0%",
    ],
    [
      "Качество знаний в группе",
      `IF(COUNTBLANK(${groupRange})>0,"",SUM(${absenceRange(10)})/B2)`,
      counts.groupQualityRate,
      "0.0%",
    ],
    ["Пустых оценок", `COUNTBLANK(${groupRange})`, counts.grades.counts[""]],
    [
      "Посещаемость",
      "IF(OR(B8<=0,COUNT(" +
        totalRange +
        ")<>B2,MAX(" +
        totalRange +
        ')>B8),"",1-SUM(' +
        totalRange +
        ")/(B8*B2))",
      counts.attendanceRate,
      "0.0%",
    ],
    ["Проведено часов на студента", null, sheet.hours],
    [
      "Пропущено по уважительной причине",
      `IF(COUNT(${absenceRange(6)})=0,"",SUM(${absenceRange(6)}))`,
      sheet.students.some((row) => row.excused !== null)
        ? counts.excused
        : null,
    ],
    [
      "Пропущено по неуважительной причине",
      `IF(COUNT(${absenceRange(7)})=0,"",SUM(${absenceRange(7)}))`,
      sheet.students.some((row) => row.unexcused !== null)
        ? counts.unexcused
        : null,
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
  rows.forEach(([label, expression, result, format], i) => {
    const r = i + 2;
    summary.getCell(r, 1).value = label;
    const cell = summary.getCell(r, 2);
    if (expression) formula(cell, expression, result);
    else cell.value = result;
    if (format) cell.numFmt = format;
  });
  summary.getCell("A11").value =
    "Групповые проценты появляются после заполнения всех оценок. Качество группы учитывает студентов без «3» и с хотя бы одной оценкой «4» или «5».";
  summary.getCell("A12").value = attendanceNotes.length
    ? "Проверьте часы: в ведомости есть пропуски сверх проведённых часов."
    : "Посещаемость рассчитывается при заполнении обеих граф пропусков у всех студентов. Два нуля означают отсутствие пропусков.";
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
    "н/а",
    "н/я",
    "н/д",
    "осв.",
    "Пусто",
    "Средний балл",
    "Успеваемость",
    "Доля «4» и «5»",
  ];
  summary.getColumn(1).width = 44;
  for (let c = 2; c <= 15; c++) summary.getColumn(c).width = c <= 12 ? 10 : 16;
  styleHeader(summary.getRow(14));
  sheet.subjects.forEach((title, i) => {
    const r = i + 15;
    const result = counts.subjects[i];
    const col = report.getColumn(i + 3).letter;
    const range = `${reference}${col}${first}:${col}${last}`;
    summary.getCell(r, 1).value = title;
    [...markKinds, "зачт.", "н/зач.", "н/а", "н/я", "н/д", "осв."].forEach(
      (mark, j) =>
        formula(
          summary.getCell(r, j + 2),
          `COUNTIF(${range},${/^[2-5]$/u.test(mark) ? mark : '"' + mark + '"'})`,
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
    sheet.subjects.map((title) => (title.length > 55 ? 40 : 25)),
    15,
  );
  summary.views = [{ state: "frozen", xSplit: 1, ySplit: 14 }];
  summary.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    printTitlesRow: "14:14",
  };
  return Buffer.from(await book.xlsx.writeBuffer());
}
