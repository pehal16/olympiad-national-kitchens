import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import {
  hasFullStudentName,
  rosterInitials,
  rosterNameKey,
} from "../shared/grade-roster.mjs";
import {
  academicDate,
  blankSemester,
  MAX_SEMESTER_STUDENTS,
  MAX_SEMESTER_SUBJECTS,
  MAX_SEMESTER_SUBJECT_TITLE,
  semesterMark,
  semesterStudent,
  semesterYear,
} from "../shared/semester-sheet.mjs";
import { fail } from "./util.mjs";

export const semesterFileLimit = 5 * 1024 * 1024;
const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim();
const isNameHeading = (text) =>
  /^ф\.?\s*и\.?\s*о\.?(?:$|\s+(?:студент|обуч|учащ))|^фамилия\b|^фамилия(?:[\s,]|$)/iu.test(
    text,
  );
const isCountHeading = (text) =>
  /^(?:кол[-. ]?во|количество|всего|пропуск|пропущен|примечани|средн|н\/а|результат|проп[. ])|^["«][2-5н]|^[2-5]$/iu.test(
    text,
  );
const excusedHeading = /^(?:по уважительной причине|уважительными?|уваж\.)/iu;
const unexcusedHeading =
  /^(?:без уважительной причины|по неуважительной|неуваж\.|неув\.)/iu;
const nameCell = (text) =>
  !/^(?:всего|кол-во|количество|итоги|средний балл|успеваемость|качество знаний)(?=$|\s|[:.])/iu.test(
    text,
  ) &&
  !!rosterInitials(text) &&
  (/\./u.test(text) || hasFullStudentName(text));
const numeric = (value) => {
  if (value === null || value === undefined || !/^\d{1,5}$/u.test(clean(value)))
    return null;
  return Number(value);
};
const cellText = (cell) =>
  cell.isMerged && cell.master.address !== cell.address ? "" : clean(cell.text);

function assertWorkbookZip(bytes) {
  let total = 0,
    entries = 0,
    workbook = false,
    allowed = true;
  try {
    unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        entries++;
        total += originalSize;
        if (name === "xl/workbook.xml") workbook = true;
        if (/^xl\/(?:vbaProject|externalLinks|embeddings)/iu.test(name))
          allowed = false;
        return false;
      },
    });
  } catch {
    fail(
      false,
      "Файл не удалось прочитать. Сохраните его ещё раз в формате .xlsx.",
    );
  }
  fail(
    workbook && allowed,
    "Выберите обычный .xlsx без макросов, вложений и внешних связей.",
  );
  fail(
    entries <= 400 && total <= 32 * 1024 * 1024,
    "Распакованная книга слишком велика.",
  );
}

function metadata(sheet, headerRow, issues, fileYear) {
  const top = [];
  for (let i = 1; i < headerRow; i++)
    sheet.getRow(i).eachCell((cell) => {
      const text = cellText(cell);
      if (text) top.push(...text.split(" · "));
    });
  const text = top.join(" ");
  const headerYear = semesterYear(
    text.match(/\b20\d{2}\s*[/–—-]\s*(?:20\d{2}|\d{2})\b/u)?.[0],
  );
  const year = headerYear || fileYear;
  if (headerYear && fileYear && headerYear !== fileYear)
    issues.push(
      "Учебный год в заголовке листа отличается от года в названии файла.",
    );
  const foundDates = [
    ...text.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/gu),
  ];
  let dates = foundDates.map(([, day, month, year]) =>
    academicDate(
      year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0"),
    ),
  );
  const [start, end] = dates;
  const yearMismatch =
    year &&
    dates.some(
      (date) =>
        !date ||
        ![year.slice(0, 4), "20" + year.slice(-2)].includes(date.slice(0, 4)),
    );
  if (yearMismatch || (dates.length >= 2 && (!start || !end || start > end))) {
    issues.push(
      "Даты в заголовке противоречат друг другу или учебному году. Укажите правильный период.",
    );
    dates = [];
  }
  const termTagPattern =
    /(?:^|\s)(1[0-2]|[1-9]|I{1,2})\s*[-–]?\s*[йя]?\s*(?:семестр|см)(?=\s|$|[).,])/iu;
  const headingTerm = top
    .map((part) => part.match(termTagPattern)?.[1])
    .find(Boolean);
  const tabTerm =
    sheet.name.match(termTagPattern)?.[1] ||
    sheet.name.match(/\(([12])\)$/u)?.[1];
  const termTag = tabTerm || headingTerm;
  const termNumber = Number(termTag) || (/^II$/iu.test(termTag ?? "") ? 2 : 1);
  const term = termNumber % 2 === 0 ? 2 : 1;
  if (!termTag)
    issues.push(
      "Семестр не указан однозначно. Проверьте номер семестра перед сохранением.",
    );
  if (term === 2 && dates[0] && Number(dates[0].slice(5, 7)) >= 8) {
    issues.push(
      "Дата начала похожа на первый семестр. Проверьте период второго семестра.",
    );
    dates = [];
  }
  const tagged = (label) =>
    top
      .find((entry) => entry.startsWith(label + ": "))
      ?.slice(label.length + 2) ?? "";
  const labeledDate = (label) => {
    const value = tagged(label).match(/^(\d{1,2})\.(\d{1,2})\.(20\d{2})$/u);
    return value
      ? academicDate(
          value[3] +
            "-" +
            value[2].padStart(2, "0") +
            "-" +
            value[1].padStart(2, "0"),
        )
      : "";
  };
  const namedPeriod = tagged("Начало") || tagged("Конец");
  const group =
    tagged("Группа") ||
    text.match(
      /группа\s*[:№]?\s*((?:\d+[–-])?[\p{L}]{1,9}[–-]\d{2}[\p{L}]?)/iu,
    )?.[1] ||
    "";
  return {
    ...blankSemester(year),
    group,
    term,
    course:
      text.match(/курс\s*[:№]?\s*([1-6])(?:\s|$)/iu)?.[1] ||
      (termNumber > 2 ? String(Math.ceil(termNumber / 2)) : ""),
    specialty: tagged("Специальность").slice(0, 200),
    curator: tagged("Куратор").slice(0, 160),
    hours: numeric(tagged("Проведено часов")),
    plannedHours: numeric(tagged("Плановых часов на студента")),
    start: namedPeriod
      ? dates.length
        ? labeledDate("Начало")
        : ""
      : dates[0] || "",
    end: namedPeriod
      ? dates.length
        ? labeledDate("Конец")
        : ""
      : dates[1] || "",
  };
}

function readStudentTab(sheet, fileYear) {
  let header;
  for (let r = 1; r <= Math.min(20, sheet.rowCount) && !header; r++) {
    sheet.getRow(r).eachCell((cell) => {
      if (!header && isNameHeading(cellText(cell))) header = cell;
    });
  }
  if (!header) return null;
  const headerRow = Number(header.row);
  const nameColumn = Number(header.col);
  const start = [];
  for (let r = headerRow + 1; r <= sheet.rowCount; r++) {
    if (nameCell(cellText(sheet.getCell(r, nameColumn)))) start.push(r);
  }
  if (!start.length || start[0] > headerRow + 12) return null;
  const first = start[0];
  const nextBlock = start.findIndex(
    (row, i) => i > 0 && row - start[i - 1] > 4,
  );
  const studentRows = nextBlock < 0 ? start : start.slice(0, nextBlock);
  fail(
    studentRows.length <= MAX_SEMESTER_STUDENTS,
    "На листе больше 200 студентов.",
  );
  const issues = [];
  const draft = metadata(sheet, headerRow, issues, fileYear);
  let reviewCount = 0;
  const warn = (message) => {
    reviewCount++;
    if (issues.length < 45) issues.push(message);
  };
  if (
    nextBlock >= 0 &&
    start
      .slice(nextBlock)
      .some(
        (row) =>
          (nameColumn > 1 &&
            /^\d{1,3}\.?$/u.test(
              cellText(sheet.getCell(row, nameColumn - 1)),
            )) ||
          Array.from({ length: sheet.columnCount - nameColumn }, (_, i) =>
            sheet.getCell(row, nameColumn + i + 1),
          ).some((cell) => !cell.formula && !!semesterMark(cellText(cell))),
      )
  )
    warn(
      "Ниже списка найден отдельный блок строк с именами. Проверьте его в исходном файле.",
    );
  const subjects = [];
  let excused,
    unexcused,
    totalColumn,
    countsStarted = false;
  for (let c = nameColumn + 1; c <= sheet.columnCount; c++) {
    const parts = [];
    for (let r = headerRow; r < first; r++) {
      const text = cellText(sheet.getCell(r, c));
      if (text) parts.push(text);
    }
    const caption = parts.at(-1) || "";
    if (excusedHeading.test(caption)) {
      excused = c;
      continue;
    }
    if (unexcusedHeading.test(caption)) {
      unexcused = c;
      continue;
    }
    if (
      parts.some((text) =>
        /пропущено|пропуск.*ч/u.test(text.toLocaleLowerCase("ru")),
      )
    )
      totalColumn = c;
    if (parts.some(isCountHeading)) {
      countsStarted = true;
      continue;
    }
    if (countsStarted || parts.some(isNameHeading)) continue;
    let subject = /^(?:дисциплины|учебные дисциплины)$/iu.test(caption)
      ? ""
      : caption;
    if (
      !subject &&
      studentRows.some((r) => {
        const cell = sheet.getCell(r, c);
        return !cell.formula && !!semesterMark(cellText(cell));
      })
    ) {
      const label = sheet.getCell(first, c).address.replace(/\d+$/u, "");
      subject = `Графа ${label} — уточните дисциплину`;
      warn(`У столбца ${label} с оценками отсутствует название дисциплины.`);
    }
    if (subject.length > MAX_SEMESTER_SUBJECT_TITLE) {
      warn(
        `Проверьте длинное название в столбце ${sheet.getColumn(c).letter}.`,
      );
    }
    if (subject)
      subjects.push({
        column: c,
        title: subject.slice(0, MAX_SEMESTER_SUBJECT_TITLE),
      });
  }
  if (!subjects.length) return null;
  fail(
    subjects.length <= MAX_SEMESTER_SUBJECTS,
    "На листе больше 60 дисциплин.",
  );
  draft.subjects = subjects.map(({ title }) => title);
  const duplicates = new Set();
  const used = new Set();
  draft.students = studentRows.map((r) => {
    const student = semesterStudent(
      cellText(sheet.getCell(r, nameColumn)).slice(0, 160),
      subjects.length,
    );
    const key = rosterNameKey(student.name);
    if (used.has(key)) duplicates.add(r);
    used.add(key);
    student.marks = subjects.map(({ column }) => {
      const cell = sheet.getCell(r, column);
      const value = semesterMark(cellText(cell));
      if (
        cell.formula ||
        value === null ||
        (cell.value && typeof cell.value === "object" && "error" in cell.value)
      ) {
        warn(
          `${cell.address} — проверьте исходную оценку. Ячейка оставлена пустой.`,
        );
        return "";
      }
      return value;
    });
    const readHours = (column) => {
      if (!column) return null;
      const cell = sheet.getCell(r, column);
      const value = numeric(cell.formula ? cell.result : cellText(cell));
      if (value === null && cellText(cell))
        warn(`${cell.address} — проверьте часы пропусков.`);
      return value;
    };
    student.excused = readHours(excused);
    student.unexcused = readHours(unexcused);
    const oldTotal = readHours(totalColumn);
    if (
      oldTotal !== null &&
      (student.excused === null ||
        student.unexcused === null ||
        oldTotal !== student.excused + student.unexcused)
    ) {
      warn(
        `Строка ${r} — проверьте итог пропусков и распределение по причинам.`,
      );
    }
    return student;
  });
  if (duplicates.size)
    warn("Есть повторяющиеся имена. Проверьте соответствующие строки.");
  return { kind: "students", name: sheet.name, draft, issues, reviewCount };
}

function readAggregateTab(sheet) {
  let header;
  for (let r = 1; r <= Math.min(12, sheet.rowCount) && !header; r++) {
    sheet.getRow(r).eachCell((cell) => {
      if (!header && /^учебные достижения обучающихся$/iu.test(cellText(cell)))
        header = cell;
    });
  }
  if (!header) return null;
  const base = Number(header.col);
  if (
    base < 4 ||
    !/^дисциплина$/iu.test(
      cellText(sheet.getCell(Number(header.row), base - 1)),
    )
  )
    return null;
  const rows = [];
  for (let r = Number(header.row) + 1; r <= sheet.rowCount; r++) {
    const value = (offset) => {
      const cell = sheet.getCell(r, base + offset);
      return cell.formula ? cell.result : cellText(cell);
    };
    const distribution = [0, 2, 4, 6].map((offset) => numeric(value(offset)));
    const missing = numeric(value(11));
    const size = numeric(value(-2));
    const group = clean(value(-3)).slice(0, 80);
    const subject = clean(value(-1)).slice(0, 180);
    if (
      size === null &&
      !(
        (group || subject) &&
        (distribution.some((x) => x !== null) || missing !== null)
      )
    )
      continue;
    const recorded = distribution.reduce((sum, count) => sum + (count ?? 0), 0);
    const checked = size !== null && recorded + (missing ?? 0) <= size;
    const quality = (distribution[2] ?? 0) + (distribution[3] ?? 0);
    const passed = quality + (distribution[1] ?? 0);
    const qualityRate = checked && size ? quality / size : null;
    const passRate = checked && size ? passed / size : null;
    const issues = [];
    if (size === null) issues.push("Не заполнена численность группы.");
    else if (!checked) issues.push("Сумма превышает списочный состав.");
    else if (recorded + (missing ?? 0) !== size)
      issues.push("Сумма оценок и н/а не совпала со списочным составом.");
    const matchesRate = (offset, calculated) => {
      const source = clean(value(offset));
      if (!source || calculated === null) return true;
      const cell = sheet.getCell(r, base + offset);
      const multiplier =
        typeof value(offset) === "number" && /%/u.test(cell.numFmt) ? 100 : 1;
      const reported =
        multiplier * Number(source.replace(",", ".").replace(/%$/u, ""));
      return (
        Number.isFinite(reported) &&
        Math.abs(reported - 100 * calculated) < 0.51
      );
    };
    if (!matchesRate(9, qualityRate))
      issues.push("Процент качества в файле отличается от пересчёта.");
    if (!matchesRate(15, passRate))
      issues.push("Процент успеваемости в файле отличается от пересчёта.");
    rows.push({
      row: r,
      group,
      subject,
      size,
      distribution,
      missing,
      qualityRate,
      passRate,
      issues,
    });
  }
  return rows.length ? { kind: "aggregate", name: sheet.name, rows } : null;
}

export async function inspectSemesterWorkbook(bytes, filename = "") {
  fail(
    bytes?.length && bytes.length <= semesterFileLimit,
    "Выберите .xlsx размером до 5 МБ.",
  );
  assertWorkbookZip(bytes);
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(bytes);
  } catch {
    fail(false, "Файл не удалось открыть как книгу Excel.");
  }
  fail(
    book.worksheets.length <= 20,
    "В книге должно быть не больше 20 листов.",
  );
  const yearInName = filename.match(
    /(?:^|\s)(20\d{2}|\d{2})\s*[-–—]\s*(20\d{2}|\d{2})(?=\s|\.xlsx$)/iu,
  );
  const firstYear =
    yearInName &&
    (yearInName[1].length === 2 ? "20" + yearInName[1] : yearInName[1]);
  const fileYear = firstYear
    ? semesterYear(firstYear + "/" + yearInName[2])
    : "";
  const tabs = [],
    skipped = [];
  for (const sheet of book.worksheets.filter(
    (tab) => tab.state === "visible",
  )) {
    fail(
      sheet.rowCount <= 1200 && sheet.columnCount <= 160,
      "Проверьте размер листа. Допустимо до 1200 строк и 160 столбцов.",
    );
    const result = readAggregateTab(sheet) || readStudentTab(sheet, fileYear);
    if (result) tabs.push(result);
    else if (sheet.actualRowCount) skipped.push(sheet.name);
  }
  fail(
    tabs.length,
    "Не найдены таблицы с графой «Ф.И.О. студента» или свод с учебными показателями.",
  );
  return { tabs, skipped };
}
