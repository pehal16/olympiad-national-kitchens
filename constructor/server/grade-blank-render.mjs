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
import { moduleProtocol } from "./grade-pm-protocol.mjs";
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
  { align, shorthand } = {},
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
  // Only the inserted value may shrink. The source labels, cells and rules stay in place.
  const fontSize = Math.floor(Math.min(size, width / length) * 2) / 2;
  fail(
    fontSize >= 5.5,
    "Текст не помещается в поле «" +
      label +
      "» в исходном бланке. Сократите запись.",
  );
  return {
    text,
    x: align === "center" ? x + (width - length * fontSize) / 2 : x,
    y,
    width: length * fontSize + 1,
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
function collectPages(sheet) {
  const layout = formLayouts[sheet.type];
  fail(layout, "Для этой формы не предоставлен исходный бланк.");
  const capacity = layout.rows.length;
  const pages = [];
  for (
    let offset = 0;
    offset < Math.max(1, sheet.rows.length);
    offset += capacity
  ) {
    const rows = sheet.rows.slice(offset, offset + capacity);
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
      const y = layout.rows[index][1];
      const rowField = ([first, last]) => [first + 3, y, last - first - 6];
      put(
        sheet.type === "credit" ? row.name : shortName(row.name),
        rowField(layout.name),
        10,
        "ФИО студента",
      );
      if (layout.ticket)
        put(row.ticket, rowField(layout.ticket), 10, "Билет", {
          align: "center",
        });
      put(gradeLabel(row.grade), rowField(layout.grade), 10, "Оценка", {
        align: "center",
      });
    }
    if (rows.length) {
      const { admitted, counts, absent } = sheetSummary({ rows });
      const marks =
        sheet.type === "credit" ? ["pass", "fail"] : ["5", "4", "3", "2"];
      const values = [
        numberWords(admitted),
        ...marks.map((key) => (counts[key] ? numberWords(counts[key]) : "")),
      ];
      values.push(
        absent.length
          ? numberWords(absent.length) + ", " + absent.map(shortName).join(", ")
          : "",
      );
      for (const [i, value] of values.entries())
        put(value, layout.totals[i], 10, "Итоги");
    }
    for (const [index, box] of layout.signatures.entries())
      put(names[index] || "", box, 10, "ФИО преподавателя");
    pages.push({ fields, offset });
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
      setTextMatrix(1, 0, 0, 1, field.x, field.y),
      showText(PDFHexString.of(field.hex)),
      endText(),
    );
  }
}

async function modulePdf(sheet, subject) {
  const parts = moduleProtocol(sheet, subject, measured, widthOf, months);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Протокол заседания экзаменационной комиссии");
  sourcePdf ??= PDFDocument.load(Buffer.from(blankPdf, "base64"));
  const font = copyEntryFont(await sourcePdf, pdf);
  const label = PDFName.of("CollegeEntryFont");
  for (const part of parts) {
    if (!pmPdfs.has(part.extended))
      pmPdfs.set(
        part.extended,
        PDFDocument.load(
          Buffer.from(part.extended ? pmLongPdf : pmShortPdf, "base64"),
        ),
      );
    const pages = await pdf.copyPages(await pmPdfs.get(part.extended), [0, 1]);
    for (const [index, page] of pages.entries()) {
      pdf.addPage(page);
      page.node.setFontDictionary(label, font);
      printFields(page, part.pages[index], label);
    }
  }
  return Buffer.from(await pdf.save());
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
    if (info.offset) {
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
  return `<w:r><w:drawing><wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="0" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${points(x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${points(top)}</wp:posOffset></wp:positionV><wp:extent cx="${w}" cy="${h}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="Поле ведомости ${id}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${Math.round(size * 22)}" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:b w:val="0"/><w:sz w:val="${size * 2}"/><w:szCs w:val="${size * 2}"/></w:rPr><w:t xml:space="preserve">${escapeHtml(text)}</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`;
}
function moduleDocx(sheet, subject) {
  const parts = moduleProtocol(sheet, subject, measured, widthOf, months);
  const $ = load(strFromU8(pmWord["word/document.xml"]), { xml: true });
  const body = $("w\\:body");
  const section = body.children("w\\:sectPr");
  const originals = body.children().not("w\\:sectPr").toArray();
  let drawingId = 100;
  const content = parts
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
    .map(({ fields, offset }, i) => {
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
      if (offset) {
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
