import ExcelJS from "exceljs";
import { load } from "cheerio";
import { strFromU8, unzipSync } from "fflate";
import { glyphs } from "./grade-blank-data.mjs";

// Only use validated, server-generated Word forms. Copy the visible grid,
// including its merged headings, without exporting the underlying records.
const rule = { style: "thin", color: { argb: "FF4A4A4A" } };
const border = { top: rule, right: rule, bottom: rule, left: rule };
const font = (size, bold = false) => ({ name: "Times New Roman", size, bold });

function widths(kind, columns, dense) {
  if (kind === "scholarship") return [7, 43, 16, 30, 30, 26];
  if (kind === "grades")
    return [12, 9, dense ? 58 : 40, ...Array(12).fill(6.3), 20, 6.3, 6.3];
  if (kind === "year")
    return columns === 5
      ? [54, 20, 26, 28, 22]
      : [13, dense ? 58 : 42, ...Array(11).fill(9)];
  return [
    13,
    dense ? 58 : 41,
    13,
    ...Array(columns - 4).fill(columns === 22 ? 6 : 7),
    11,
  ];
}

function heightFor(value, width, size) {
  const room = Math.max(12, width * 5.05 - 5);
  const measure = (s) =>
    ([...s].reduce((sum, c) => sum + (glyphs[c]?.[1] ?? 600), 0) * size) / 1000;
  let lines = 0;
  for (const text of value.split("\n")) {
    lines++;
    let line = 0;
    for (const word of text.split(/\s+/u)) {
      const length = measure(word);
      if (line && line + size / 4 + length > room) {
        lines++;
        line = 0;
      }
      line += (line ? size / 4 : 0) + length;
      while (line > room) {
        line -= room;
        lines++;
      }
    }
  }
  return Math.ceil(lines * size * 1.21 + 3);
}

// Excel stops increasing a row at 409 points. A long list of absences or
// replacements continues below its own cell, without duplicating numbers.
function printChunks(text, width, size) {
  if (heightFor(text, width, size) <= 398) return [text];
  const chunks = [];
  let part = "";
  const pieces = text.includes(", ")
    ? text.split(/(?<=, )/u)
    : text.match(/\S+\s*|\s+/gu);
  for (const word of pieces ?? []) {
    if (part && heightFor(part + word, width, size) > 330) {
      chunks.push(part);
      part = "";
    }
    for (const group of word.match(/.{1,80}/gsu) ?? []) {
      if (part && heightFor(part + group, width, size) > 330) {
        chunks.push(part);
        part = "";
      }
      part += group;
    }
  }
  if (part) chunks.push(part);
  return chunks;
}

function addPage(book, $, node, kind, name, titles, signatures) {
  const table = $(node);
  const count = table.children("w\\:tblGrid").children("w\\:gridCol").length;
  const grid = table.children("w\\:tr").toArray();
  const headerCount = grid.filter(
    (tr) => $(tr).find("w\\:tblHeader").length,
  ).length;
  const dense = grid.length - headerCount > 16;
  const sizes = widths(kind, count, dense);
  const page = book.addWorksheet(name);
  sizes.forEach((width, i) => {
    page.getColumn(i + 1).width = width;
  });
  let row = 0,
    height = 0;
  const setHeight = (points) => {
    page.getRow(row).height = points;
    height += points;
  };
  function banner(text, title) {
    row++;
    page.mergeCells(row, 1, row, count);
    const cell = page.getCell(row, 1);
    cell.value = text;
    const size = title ? 13 : 12;
    cell.font = font(size, title);
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    setHeight(
      Math.max(
        title ? 20 : 22,
        heightFor(
          text,
          sizes.reduce((a, b) => a + b),
          size,
        ),
      ),
    );
  }
  for (const text of titles) banner(text, true);

  const first = row + 1;
  const vertical = new Map();
  const regions = [];
  for (const [index, tr] of grid.entries()) {
    row++;
    const header = index < headerCount;
    const total =
      index === grid.length - 1 && (kind === "term" || kind === "year");
    const scholarship = kind === "scholarship";
    const bodySize = scholarship
      ? grid.length <= 28
        ? 12
        : 11
      : dense
        ? 10.5
        : 11;
    let points = header ? 18 : bodySize + (scholarship ? 3 : 5);
    const continuations = [];
    let col = 1;
    for (const c of $(tr).children("w\\:tc").toArray()) {
      const child = $(c);
      const span = Number(child.find("w\\:gridSpan").attr("w:val") || 1);
      const merge = child.find("w\\:vMerge");
      const from = col;
      col += span;
      if (merge.length && merge.attr("w:val") !== "restart") {
        vertical.get(from).bottom = row;
        continue;
      }
      const region = { top: row, bottom: row, left: from, right: col - 1 };
      if (span > 1 || merge.length) regions.push(region);
      if (merge.length) vertical.set(from, region);
      const text = child
        .children("w\\:p")
        .toArray()
        .map((p) => $(p).text().trim())
        .filter(Boolean)
        .join(header ? " " : "\n");
      const width = sizes.slice(from - 1, col - 1).reduce((a, b) => a + b, 0);
      const [value, ...rest] = header
        ? [text]
        : printChunks(text, width, bodySize);
      rest.forEach((more, i) => {
        continuations[i] ??= [];
        continuations[i].push({ from, more, width });
      });
      const cell = page.getCell(row, from);
      const numeric =
        !header &&
        (scholarship
          ? from === 1
          : kind === "grades"
            ? from === 2 || (from >= 4 && from !== 16)
            : from >= (count === 5 ? 2 : 3));
      cell.value =
        numeric && /^-?\d+(,\d+)?$/u.test(value)
          ? Number(value.replace(",", "."))
          : value || null;
      const rotate =
        header && kind === "term" && index === 1 && from >= 4 && from < count;
      if (rotate) cell.value = value.replace(/^(Прочитано|Снято) /u, "$1\n");
      const size = header
        ? scholarship
          ? 11
          : kind === "grades"
            ? 9
            : 10
        : bodySize;
      cell.font = font(size, header || total);
      cell.border = border;
      const left =
        !header &&
        !total &&
        !numeric &&
        (scholarship
          ? from === 2 || from === 6
          : from === (count === 5 ? 1 : kind === "grades" ? 3 : 2) ||
            from === 16);
      cell.alignment = {
        vertical: "middle",
        horizontal: left ? "left" : "center",
        wrapText: true,
        ...(rotate && { textRotation: 90 }),
      };
      if (header || total)
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF0F4F2" },
        };
      if (!merge.length)
        points = Math.max(points, rotate ? 96 : heightFor(value, width, size));
    }
    setHeight(points);
    for (const continuation of continuations) {
      row++;
      for (let c = 1; c <= count; c++) page.getCell(row, c).border = border;
      for (const { from, more } of continuation) {
        const cell = page.getCell(row, from);
        cell.value = more;
        cell.font = font(bodySize);
        cell.alignment = { wrapText: true, vertical: "top" };
      }
      setHeight(
        Math.max(
          ...continuation.map(({ more, width }) =>
            heightFor(more, width, bodySize),
          ),
        ),
      );
    }
  }
  for (const { top, left, bottom, right } of regions)
    if (top < bottom || left < right) page.mergeCells(top, left, bottom, right);
  for (const text of signatures) banner(text, false);
  const pages = Math.max(1, Math.ceil((height - 130) / 700));
  page.pageSetup = {
    paperSize: 9,
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: pages,
    horizontalCentered: true,
    margins: {
      left: 0.28,
      right: 0.28,
      top: 0.3,
      bottom: 0.38,
      header: 0.12,
      footer: 0.16,
    },
    printArea: "A1:" + page.getColumn(count).letter + row,
    ...(pages > 1 && {
      printTitlesRow: first + ":" + (first + headerCount - 1),
    }),
  };
  page.views = [
    { state: "frozen", xSplit: 0, ySplit: first + headerCount - 1 },
  ];
}

export async function printTableWorkbook(docx, kind, term) {
  const xml = strFromU8(unzipSync(docx)["word/document.xml"]);
  const $ = load(xml, { xml: true });
  $("w\\:tbl w\\:br").replaceWith("\n");
  const book = new ExcelJS.Workbook();
  const blocks = $("w\\:body").children().toArray();
  const texts = (nodes) =>
    nodes
      .filter((el) => el.tagName === "w:p")
      .map((el) => $(el).text().trim())
      .filter(Boolean);
  const tables = blocks.filter((el) => el.tagName === "w:tbl");
  let start = 0;
  for (const [i, table] of tables.entries()) {
    const at = blocks.indexOf(table);
    let end = blocks
      .slice(at + 1)
      .findIndex(
        (el) =>
          el.tagName === "w:tbl" || $(el).find("w\\:pageBreakBefore").length,
      );
    end = end < 0 ? blocks.length : at + 1 + end;
    const name =
      kind === "scholarship"
        ? "Стипендия"
        : kind === "year"
          ? ["Часы за год", "Часы по группам"][i]
          : (term || i + 1) + " семестр";
    const titles = texts(blocks.slice(start, at));
    if (i && kind === "year")
      titles.push(...texts(blocks.slice(0, blocks.indexOf(tables[0]))));
    addPage(
      book,
      $,
      table,
      kind,
      name,
      titles,
      texts(blocks.slice(at + 1, end)),
    );
    start = end;
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
