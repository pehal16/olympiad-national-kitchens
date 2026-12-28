import {
  PDFDocument,
  PDFDict,
  PDFObjectCopier,
  PDFName,
  PDFHexString,
  rgb,
  beginText,
  endText,
  setFillingColor,
  setFontAndSize,
  setTextMatrix,
  showText,
} from "pdf-lib";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { load } from "cheerio";
import { blankDocx, blankPdf, glyphs } from "./grade-blank-data.mjs";
import { formLayouts } from "./grade-blank-layout.mjs";
import {
  formatProtocolDate,
  moduleProtocol,
  placeProtocolDates,
  protocolHeading,
  protocolResults,
  protocolRowHeight,
  protocolStudent,
  protocolTextSize,
} from "./grade-pm-protocol.mjs";
import { pmDocx, pmShortPdf, pmLongPdf } from "./grade-pm-data.mjs";
import {
  gradeLabel,
  moduleExamSubject,
  numberWords,
  sheetSummary,
  shortName,
} from "../shared/grade-sheet.mjs";
import { escapeHtml, fail } from "./util.mjs";

const sourceWord = unzipSync(Buffer.from(blankDocx, "base64"));
const documentXml = strFromU8(sourceWord["word/document.xml"]);
let sourcePdf;
const months = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];
const codePattern =
  /^(?:МДК|ОДБ?|ОДП|СГ|ОГСЭ|ЕН|ОП|ПМ|УП|ПП|ЭКВ?)\. ?\d{1,2}(?:\.\d{1,2})?[\p{L}]?(?=\s|$)/iu;
const normalize = (str) => str.normalize("NFC").trim().replace(/\s+/gu, " ");
const metrics = (text) => [...text].map((c) => glyphs[c]);
function wordSize(glyphList) {
  return glyphList.reduce((total, [, width]) => total + width, 0) / 1000;
}

function measured(
  value,
  [x, y, width],
  size,
  label,
  { align, shorthand, minScale = 100 } = {},
) {
  let text = normalize(value);
  if (!text) return null;
  let codes = metrics(text);
  if (shorthand && codes.every(Boolean) && wordSize(codes) * 8 > width) {
    text = shorthand;
    codes = metrics(text);
  }
  fail(codes.every(Boolean), "Проверьте символы в поле «" + label + "».");
  const length = wordSize(codes);
  const fit = width / length;
  const fontSize = Math.floor(Math.min(size, (fit * 100) / minScale) * 2) / 2;
  const scale = Math.min(100, Math.floor((fit / fontSize) * 100));
  const textWidth = (length * fontSize * scale) / 100;
  fail(
    fontSize >= 5.5,
    "Текст не помещается в поле «" +
      label +
      "» в исходном бланке. Сократите запись.",
  );
  return {
    text,
    x: align === "center" ? x + (width - textWidth) / 2 : x,
    y,
    width: textWidth + 1,
    scale,
    size: fontSize,
    hex: codes.map(([gid]) => gid.toString(16).padStart(4, "0")).join(""),
  };
}
const widthOf = (text) =>
  wordSize(
    metrics(normalize(text)).map((item) => {
      fail(item, "Проверьте символы в названии модуля или в ФИО.");
      return item;
    }),
  );

function splitSubjects(value, complex) {
  const subjects = value.filter(Boolean);
  return complex ? [subjects.slice(0, 1), subjects.slice(1)] : [subjects];
}

// Boundaries of the student rows in the supplied A4 forms, in PDF points.
// The last value limits how far the signature block can move down within the margins.
const tableBodies = {
  exam: [617.98, 275.45, 59.54, 578.64, 72],
  "complex-exam": [604.18, 261.65, 59.54, 578.64, 32],
  credit: [620.74, 183.74, 84.86, 553.2, 0],
  differentiated: [602.86, 220.94, 97.46, 540.6, 32],
  "complex-credit": [612.82, 230.9, 97.46, 540.6, 42],
};

function compactGrid(type, count, layout) {
  if (count <= layout.rows.length) return null;
  const [top, originalBottom, left, right, space] = tableBodies[type];
  const extra = Math.min(
    space,
    Math.max(0, 14 * count - (top - originalBottom)),
  );
  const bottom = originalBottom - extra;
  const height = (top - bottom) / count;
  const size = Math.min(12, Math.floor(height * 1.8) / 2);
  const edges = [left, layout.name[0] - 0.25];
  if (layout.ticket) edges.push(layout.ticket[0] - 0.25);
  edges.push(layout.grade[0] - 0.25, layout.grade[1] + 0.25, right);
  return { count, top, bottom, edges, height, size, extra };
}

function collectPages(sheet) {
  const layout = formLayouts[sheet.type];
  fail(layout, "Для этой формы не предоставлен исходный бланк.");
  // Balance unusually large lists across sheets instead of leaving a nearly empty last sheet.
  const pageCount = Math.max(1, Math.ceil(sheet.rows.length / 40));
  const capacity = Math.max(1, Math.ceil(sheet.rows.length / pageCount));
  const pages = [];
  for (
    let offset = 0;
    offset < Math.max(1, sheet.rows.length);
    offset += capacity
  ) {
    const rows = sheet.rows.slice(offset, offset + capacity);
    const grid = compactGrid(sheet.type, rows.length, layout);
    const fields = [];
    const put = (...args) => {
      const field = measured(...args);
      if (field) fields.push(field);
    };
    put(sheet.group, layout.meta[0], 11, "Группа");
    put(sheet.specialty, layout.meta[1], 11, "Специальность/профессия");
    const subjects = splitSubjects(
      sheet.subjects,
      sheet.type === "complex-exam",
    );
    for (const [i, values] of subjects.entries()) {
      const shorthand = values.map(
        (value) => normalize(value).match(codePattern)?.[0],
      );
      const slot = layout.meta[2 + i];
      const mdk =
        sheet.type === "complex-exam" && values.length === 1
          ? normalize(values[0]).match(/^МДК\.?\s*(\d{1,2})\.0([12])\s+(.+)$/iu)
          : null;
      if (mdk && Number(mdk[2]) === i + 1) {
        put(mdk[1].padStart(2, "0"), [81.5, slot[1], 18], 11, "Индекс МДК", {
          align: "center",
        });
        put(mdk[3], slot, 11, "Дисциплина");
      } else {
        put(values.join(" / "), slot, 11, "Дисциплина", {
          shorthand: shorthand.every(Boolean) ? shorthand.join(" / ") : "",
        });
      }
    }
    const names = sheet.teachers.filter(Boolean);
    put(names.join(", "), layout.meta.at(-1), 11, "Преподаватель");
    if (sheet.date) {
      const [year, month, day] = sheet.date.split("-");
      fail(year.startsWith("20"), "В бланке указан год в формате 20__.");
      const [dayX, monthX, yearX, endX, y] = layout.date;
      put(String(Number(day)), [dayX, y, monthX - dayX - 6], 11, "День", {
        align: "center",
      });
      put(
        months[Number(month) - 1],
        [monthX + 5, y, yearX - monthX - 28],
        11,
        "Месяц",
        { align: "center" },
      );
      put(year.slice(2), [yearX, y, endX - yearX], 11, "Год");
    }
    for (const [index, row] of rows.entries()) {
      const size = grid?.size ?? 12;
      const [top, bottom] = tableBodies[sheet.type];
      const height = grid?.height ?? (top - bottom) / layout.rows.length;
      const center = top - (index + 0.5) * height;
      const y = center - size * 0.34;
      const rowField = ([first, last]) => [first + 3, y, last - first - 6];
      put(
        sheet.type === "credit" ? row.name : shortName(row.name),
        rowField(layout.name),
        size,
        "ФИО студента",
        { minScale: 90 },
      );
      if (layout.ticket)
        put(row.ticket, rowField(layout.ticket), size, "Билет", {
          align: "center",
        });
      const grade = measured(
        gradeLabel(row.grade),
        rowField(layout.grade),
        size,
        "Оценка",
        {
          align: "center",
          minScale: 82,
        },
      );
      if (grade) {
        grade.y = center - grade.size * 0.34;
        fields.push(grade);
      }
    }
    const footerBox = ([x, y, width]) => [x, y - (grid?.extra ?? 0), width];
    if (rows.length) {
      const { admitted, counts, absent } = sheetSummary({ rows });
      const marks =
        sheet.type === "credit" ? ["pass", "fail"] : ["5", "4", "3", "2"];
      const values = [
        numberWords(admitted),
        ...marks.map((key) => (counts[key] ? numberWords(counts[key]) : "")),
      ];
      for (const [i, value] of values.entries())
        put(value, footerBox(layout.totals[i]), 11, "Итоги");
      if (absent.length) {
        // Like the module protocol, keep the count if the names exceed the fixed line.
        const count = numberWords(absent.length);
        put(
          count + ", " + absent.map(shortName).join(", "),
          footerBox(layout.totals[values.length]),
          11,
          "Итоги",
          { shorthand: count },
        );
      }
    }
    for (const [index, box] of layout.signatures.entries())
      put(names[index] || "", footerBox(box), 11, "ФИО преподавателя");
    pages.push({ fields, offset, grid });
  }
  return { layout, pages };
}

const pmWord = unzipSync(Buffer.from(pmDocx, "base64"));
const pmPdfs = new Map();

function copyEntryFont(source, destination) {
  const fonts = source
    .getPage(5)
    .node.Resources()
    .lookup(PDFName.of("Font"), PDFDict);
  return PDFObjectCopier.for(source.context, destination.context).copy(
    fonts.get(PDFName.of("F1")),
  );
}

function printFields(page, fields, label) {
  for (const field of fields) {
    page.pushOperators(
      beginText(),
      setFillingColor(rgb(0, 0, 0)),
      setFontAndSize(field.font || label, field.size),
      setTextMatrix((field.scale ?? 100) / 100, 0, 0, 1, field.x, field.y),
      showText(PDFHexString.of(field.hex)),
      endText(),
    );
  }
}

function pmSource(extended) {
  if (!pmPdfs.has(extended))
    pmPdfs.set(
      extended,
      PDFDocument.load(
        Buffer.from(extended ? pmLongPdf : pmShortPdf, "base64"),
      ),
    );
  return pmPdfs.get(extended);
}

async function flowingModulePdf(sheet, heading, pdf, font, label) {
  const original = await pmSource(false);
  const title = await pdf.embedPage(original.getPage(0), {
    left: 0,
    bottom: 670,
    right: 595.32,
    top: 841.92,
  });
  const footer = await pdf.embedPage(original.getPage(1), {
    left: 0,
    bottom: 483,
    right: 595.32,
    top: 786,
  });
  let page;
  let y;
  const newPage = () => {
    page = pdf.addPage([595.32, 841.92]);
    page.node.setFontDictionary(label, font);
    y = 785;
  };
  const put = (text, x, baseline, width, size = 14, align) => {
    const field = measured(text, [x, baseline, width], size, "Протокол ПМ", {
      align,
    });
    if (field) printFields(page, [field], label);
    return field;
  };
  const nextTextLine = () => {
    y -= 18.5;
    if (y < 70) newPage();
  };
  newPage();
  page.drawPage(title, { x: 0, y: 670 });
  y = 660.22;
  for (const { label: caption, x, lines } of heading.fields) {
    const field = put(caption, 85.1, y, x - 86);
    page.drawLine({
      start: { x: 85.1, y: y - 2 },
      end: { x: 84.1 + field.width, y: y - 2 },
      thickness: 0.6,
    });
    for (const [i, line] of lines.entries()) {
      if (i) nextTextLine();
      put(line, i ? 85.1 : x, y, i ? 465 : 550 - x);
    }
    nextTextLine();
    y -= 10;
  }
  for (const [i, line] of [
    "Комиссия рассмотрела итоговые оценки успеваемости по модулю,",
    "производственные характеристики и отчеты о прохождении",
    "производственной практики, провела проверку знаний и уровня владения",
    "компетенциями студентов, осваивающих",
    ...heading.module,
  ].entries()) {
    put(line, i ? 85.1 : 116.5, y, i ? 467 : 435.9);
    nextTextLine();
  }

  const edges = [85.1, 118.55, 317.35, 434.5, 552.3];
  const rule = (x1, y1, x2, y2) =>
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: 0.5,
    });
  const headings = [
    ["п/п"],
    ["Фамилия, имя, отчество"],
    ["Итоговая оценка", "экзамена по", "модулю", "(цифрой и", "прописью)"],
    ["Вид", "деятельности", "Освоен/ не", "освоен"],
  ];
  const headerHeight = 81;
  const heights = (heading.names.length ? heading.names : [[]]).map((lines) =>
    protocolRowHeight(lines, sheet.rows.length),
  );
  for (let offset = 0; offset < heights.length;) {
    if (y - headerHeight - heights[offset] < 58) newPage();
    const top = y;
    const body = top - headerHeight;
    let end = body;
    let limit = offset;
    while (limit < heights.length && end - heights[limit] >= 58) {
      end -= heights[limit++];
    }
    for (const edge of edges) rule(edge, top, edge, end);
    rule(edges[0], top, edges[4], top);
    for (const [column, lines] of headings.entries())
      for (const [i, line] of lines.entries())
        put(
          line,
          edges[column] + 3,
          top - 45 + (lines.length - 1) * 8 - i * 16,
          edges[column + 1] - edges[column] - 6,
          14,
          "center",
        );
    let rowTop = body;
    rule(edges[0], rowTop, edges[4], rowTop);
    for (let index = offset; index < limit; index++) {
      if (sheet.rows[index]) {
        const row = protocolStudent(sheet.rows[index], index);
        const baseline = rowTop - heights[index] / 2 - 4.25;
        for (const column of [0, 2, 3])
          put(
            row[column],
            edges[column] + 4,
            baseline,
            edges[column + 1] - edges[column] - 8,
            12,
            "center",
          );
        const nameLines = heading.names[index];
        const firstLine = baseline + (nameLines.length - 1) * 7.5;
        for (const [line, text] of nameLines.entries())
          put(text, edges[1] + 4, firstLine - line * 15, 187, 12);
      }
      rowTop -= heights[index];
      rule(edges[0], rowTop, edges[4], rowTop);
    }
    offset = limit;
    y = end;
  }

  if (y - footer.height < 58) newPage();
  const shift = y - 786;
  page.drawPage(footer, { x: 0, y: 483 + shift });
  const result = protocolResults(sheet, months, widthOf);
  put(result.admitted, 157, 774.08 + shift, 171, 12);
  for (const [i, [x, y, width]] of [
    [468, 774.08, 72],
    [137, 745.5, 177],
    [457, 745.5, 82],
    [223, 716.94, 125],
  ].entries())
    put(result.marks[i], x, y + shift, width, 12);
  put(result.missing, 87, 672.54 + shift, 442, 12);
  placeProtocolDates(
    result.dates,
    522.51 + shift,
    (text, [x, y, width], size, _label, options) =>
      put(text, x, y, width, size, options?.align),
  );

  return Buffer.from(await pdf.save());
}

async function modulePdf(sheet, subject) {
  const heading = protocolHeading(sheet, subject, widthOf);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Протокол заседания экзаменационной комиссии");
  sourcePdf ??= PDFDocument.load(Buffer.from(blankPdf, "base64"));
  const font = copyEntryFont(await sourcePdf, pdf);
  const label = PDFName.of("CollegeEntryFont");
  if (heading.flows) return flowingModulePdf(sheet, heading, pdf, font, label);
  for (const part of moduleProtocol(
    sheet,
    heading,
    measured,
    widthOf,
    months,
  )) {
    const pages = await pdf.copyPages(await pmSource(part.extended), [0, 1]);
    for (const [index, page] of pages.entries()) {
      pdf.addPage(page);
      page.node.setFontDictionary(label, font);
      printFields(page, part.pages[index], label);
    }
  }
  return Buffer.from(await pdf.save());
}

function drawCompactGrid(page, grid, offset, label) {
  const { top, bottom, edges, count, height, size } = grid;
  const left = edges[0];
  const right = edges.at(-1);
  page.drawRectangle({
    x: left - 0.4,
    y: bottom - 0.4,
    width: right - left + 0.8,
    height: top - bottom + 0.8,
    color: rgb(1, 1, 1),
  });
  for (const x of edges)
    page.drawLine({
      start: { x, y: top },
      end: { x, y: bottom },
      thickness: 0.48,
    });
  for (let index = 0; index <= count; index++) {
    const y = top - index * height;
    page.drawLine({
      start: { x: left, y },
      end: { x: right, y },
      thickness: 0.48,
    });
    if (index === count) break;
    const number = measured(
      String(offset + index + 1),
      [left, y - height / 2 - size * 0.34, edges[1] - left],
      size,
      "Номер строки",
      { align: "center" },
    );
    printFields(page, [number], label);
  }
}

export async function sheetPdf(sheet) {
  const module = moduleExamSubject(sheet);
  if (module) return modulePdf(sheet, module);
  const { layout, pages } = collectPages(sheet);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Ведомость аттестации");
  sourcePdf ??= PDFDocument.load(Buffer.from(blankPdf, "base64"));
  const source = await sourcePdf;
  const copied = await pdf.copyPages(
    source,
    pages.map(() => layout.page),
  );
  const font = copyEntryFont(source, pdf);
  for (const [index, page] of copied.entries()) {
    pdf.addPage(page);
    const info = pages[index];
    const label = PDFName.of("CollegeEntryFont");
    page.node.setFontDictionary(label, font);
    if (info.grid) {
      if (info.grid.extra) {
        const { bottom, extra } = info.grid;
        const footer = await pdf.embedPage(source.getPage(layout.page), {
          left: 0,
          right: page.getWidth(),
          bottom: 52,
          top: bottom + extra - 0.4,
        });
        page.drawRectangle({
          x: 0,
          y: 52,
          width: page.getWidth(),
          height: footer.height,
          color: rgb(1, 1, 1),
        });
        page.drawPage(footer, { x: 0, y: 52 - extra });
      }
      drawCompactGrid(page, info.grid, info.offset, label);
    } else if (info.offset) {
      for (const [row, [x, y, width, originalSize]] of layout.rows.entries()) {
        page.drawRectangle({
          x: x - 1,
          y: y - 1.7,
          width: width + 2,
          height: originalSize * 0.83,
          color: rgb(1, 1, 1),
        });
        const w =
          layout.page < 2
            ? layout.page
              ? 53
              : 77
            : layout.page === 2
              ? 52
              : 23;
        const left = x + width / 2 - w / 2;
        const field = measured(
          String(info.offset + row + 1),
          [left + 2, y, w - 4],
          originalSize,
          "Номер строки",
          { align: "center" },
        );
        field.font = PDFName.of("F5");
        field.hex = Buffer.from(field.text, "ascii").toString("hex");
        info.fields.push(field);
      }
    }
    printFields(page, info.fields, label);
  }
  return Buffer.from(await pdf.save());
}

const points = (value) => Math.round(value * 12700);
function wordField(field, id) {
  const { text, x, y, size } = field;
  const w = points(field.width + 2),
    h = points(size * 1.8);
  const top = 842 - y - size * 0.89;
  return `<w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="0" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${points(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${points(top)}</wp:posOffset></wp:positionV><wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Поле ведомости ${id}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.round(size * 22)}" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:b w:val="0"/>${field.scale < 100 ? '<w:w w:val="' + field.scale + '"/>' : ""}<w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/></w:rPr><w:t xml:space="preserve">${escapeHtml(text)}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}
function protocolWordRun(text, size = protocolTextSize) {
  return (
    '<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>' +
    '<w:u w:val="none"/><w:sz w:val="' +
    size * 2 +
    '"/></w:rPr>' +
    '<w:t xml:space="preserve">' +
    escapeHtml(text) +
    "</w:t></w:r>"
  );
}

function flowingModuleDocx(sheet, heading, $, body) {
  const blocks = body.children();
  const lineBreak = "<w:r><w:br/></w:r>";
  for (const [index, { lines }] of heading.fields.entries()) {
    const paragraph = blocks.eq(4 + index);
    paragraph.children("w\\:pPr").children("w\\:jc").attr("w:val", "left");
    paragraph.append(
      lines
        .map((line, i) => protocolWordRun((i ? "" : " ") + line))
        .join(lineBreak),
    );
  }
  const intro = blocks.eq(8);
  intro.children("w\\:r").slice(1).remove();
  intro.append(
    lineBreak +
      heading.module.map((line) => protocolWordRun(line)).join(lineBreak),
  );
  const table = blocks.eq(9);
  const rows = table.children("w\\:tr");
  const sample = rows.eq(1).clone();
  rows.slice(1).remove();
  for (let index = 0; index < Math.max(1, sheet.rows.length); index++) {
    const row = sample.clone();
    if (sheet.rows[index]) {
      const data = protocolStudent(sheet.rows[index], index);
      const lines = heading.names[index];
      row
        .find("w\\:trHeight")
        .attr(
          "w:val",
          String(protocolRowHeight(lines, sheet.rows.length) * 20),
        );
      const cells = row.children("w\\:tc");
      cells
        .eq(1)
        .children("w\\:p")
        .first()
        .append(lines.map((line) => protocolWordRun(line, 12)).join(lineBreak));
      for (const column of [0, 2, 3]) {
        const field = measured(
          data[column],
          [0, 0, column ? 108 : 27],
          12,
          "Строка протокола",
        );
        if (field)
          cells
            .eq(column)
            .children("w\\:p")
            .first()
            .append(protocolWordRun(field.text, field.size));
      }
    }
    table.append(row);
  }
  const results = protocolResults(sheet, months, widthOf);
  const slot = (value) => value || "________________";
  const updated = [
    " Допущено " +
      slot(results.admitted) +
      "          из них: отлично " +
      slot(results.marks[0]),
    "Хорошо " +
      slot(results.marks[1]) +
      "    Удовлетворительно " +
      slot(results.marks[2]),
    "Неудовлетворительно " + slot(results.marks[3]),
    "Не сдавали " +
      (results.missing ||
        "____________________________________________________________"),
  ];
  if (results.dates.length)
    updated[11] = results.dates.map(formatProtocolDate).join(" и ");
  for (const [i, text] of Object.entries(updated)) {
    const paragraph = blocks.eq(10 + Number(i));
    paragraph.children("w\\:r").remove();
    paragraph.append(protocolWordRun(text));
  }
  for (const paragraph of blocks.slice(10, -2).toArray())
    $(paragraph).children("w\\:pPr").prepend("<w:keepNext/>");
}

function moduleDocx(sheet, subject) {
  const heading = protocolHeading(sheet, subject, widthOf);
  const $ = load(strFromU8(pmWord["word/document.xml"]), { xml: true });
  const body = $("w\\:body");
  if (heading.flows) {
    flowingModuleDocx(sheet, heading, $, body);
    return Buffer.from(
      zipSync({ ...pmWord, "word/document.xml": strToU8($.xml()) }),
    );
  }
  const section = body.children("w\\:sectPr");
  const originals = body.children().not("w\\:sectPr").toArray();
  let drawingId = 100;
  const content = moduleProtocol(sheet, heading, measured, widthOf, months)
    .map(({ pages, extended }, index) => {
      const blocks = originals.map((node) => $(node).clone());
      const table = blocks.find((node) => node.is("w\\:tbl"));
      if (!extended) table.children("w\\:tr").slice(15).remove();
      if (index) {
        if (!blocks[0].children("w\\:pPr").length)
          blocks[0].prepend("<w:pPr/>");
        blocks[0].children("w\\:pPr").prepend("<w:pageBreakBefore/>");
      }
      const anchors = [blocks[0], blocks[blocks.indexOf(table) + 1]];
      for (const [page, fields] of pages.entries())
        for (const field of fields)
          anchors[page].append(wordField(field, drawingId++));
      return blocks.map((node) => $.xml(node)).join("");
    })
    .join("");
  body.html(content + $.xml(section));
  return Buffer.from(
    zipSync({ ...pmWord, "word/document.xml": strToU8($.xml()) }),
  );
}

function compactWordRows(table, layout, grid, offset, $) {
  const original = table.children("w\\:tr").slice(layout.firstRow);
  const sample = original.first().clone();
  original.remove();
  // With exact heights Word includes the border. Round cumulative positions
  // in twips so the signature lines stay aligned with the source.
  const position = (i) => Math.round(i * grid.height * 20);
  for (let i = 0; i < grid.count; i++) {
    const row = sample.clone();
    const twips = position(i + 1) - position(i);
    row
      .find("w\\:trHeight")
      .attr({ "w:val": String(twips), "w:hRule": "exact" });
    row.find("w\\:pPr").each((_, node) => {
      const paragraph = $(node);
      paragraph.children("w\\:spacing").remove();
      paragraph
        .children("w\\:pStyle")
        .after(
          '<w:spacing w:before="0" w:after="0" w:line="' +
            twips +
            '" w:lineRule="exact"/>',
        );
    });
    row.find("w\\:rPr").each((_, node) => {
      $(node).children("w\\:sz").remove();
      $(node).append('<w:sz w:val="' + grid.size * 2 + '"/>');
    });
    row
      .find("w\\:t")
      .first()
      .text(String(offset + i + 1));
    table.append(row);
  }
}

export function sheetDocx(sheet) {
  const module = moduleExamSubject(sheet);
  if (module) return moduleDocx(sheet, module);
  const { layout, pages } = collectPages(sheet);
  const $ = load(documentXml, { xml: true });
  const body = $("w\\:body");
  const originals = body.children().toArray();
  const ending = $(originals[layout.section]);
  const section =
    layout.section === 80 ? ending.clone() : ending.find("w\\:sectPr").clone();
  // The credit and differentiated-credit sheets were on consecutive pages in the same section.
  // Refer to the same inherited footer when extracting them as separate documents.
  if (!section.find("w\\:footerReference").length) {
    section.prepend($(originals[34]).find("w\\:footerReference").clone());
  }
  let drawingId = 100;
  const content = pages
    .map(({ fields, offset, grid }, i) => {
      const blocks = originals
        .slice(layout.first, layout.last + 1)
        .map((child) => $(child).clone());
      for (const node of blocks) {
        node.find("w\\:sectPr,w\\:lastRenderedPageBreak").remove();
        if (i)
          node
            .find("wp\\:docPr")
            .each((_, drawing) => $(drawing).attr("id", String(drawingId++)));
      }
      const anchorStyle = blocks[0].children("w\\:pPr");
      // Word suppressed the 3 pt before this heading when it flowed after the
      // credit sheet. Suppress that space on the extracted standalone page too.
      if (sheet.type === "differentiated")
        anchorStyle.children("w\\:spacing").attr("w:before", "0");
      if (i) {
        const style = anchorStyle.children("w\\:pStyle");
        if (style.length) style.after("<w:pageBreakBefore/>");
        else anchorStyle.prepend("<w:pageBreakBefore/>");
      }
      for (const field of fields)
        blocks[0].append(wordField(field, drawingId++));
      if (grid) {
        compactWordRows(
          blocks[layout.table - layout.first],
          layout,
          grid,
          offset,
          $,
        );
      } else if (offset) {
        const rows = blocks[layout.table - layout.first].children("w\\:tr");
        for (let n = 0; n < layout.rows.length; n++)
          rows
            .eq(n + layout.firstRow)
            .children("w\\:tc")
            .first()
            .find("w\\:t")
            .first()
            .text(String(offset + n + 1));
      }
      return blocks.map((node) => $.xml(node)).join("");
    })
    .join("");
  body.html(content + $.xml(section));
  return Buffer.from(
    zipSync({ ...sourceWord, "word/document.xml": strToU8($.xml()) }),
  );
}
