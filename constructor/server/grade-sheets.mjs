import { zipSync, strToU8 } from "fflate";
import {
  SHEET_TYPES,
  blankSheet,
  gradeOptions,
  gradeLabel,
  shortName,
  numberWords,
  sheetSummary,
} from "../shared/grade-sheet.mjs";
import { fail, id, escapeHtml } from "./util.mjs";

export function validateSheet(input) {
  fail(
    input && SHEET_TYPES.some(([type]) => type === input.type),
    "Выберите вид ведомости.",
  );
  const clean = (value, max) => {
    fail(
      typeof value === "string" && value.length <= max,
      "Поле ведомости слишком длинное или заполнено неверно.",
    );
    return value.trim();
  };
  const list = (value, max) => {
    fail(
      Array.isArray(value) && value.length > 0 && value.length <= max,
      "Проверьте дисциплины и преподавателей.",
    );
    return value.map((item) => clean(item, 240));
  };
  fail(
    Array.isArray(input.rows) && input.rows.length <= 200,
    "До 200 студентов в ведомости.",
  );
  const allowed = new Set(gradeOptions(input.type).map(([key]) => key));
  const rows = input.rows.map((row) => {
    fail(
      row && allowed.has(row.grade),
      "Недопустимая оценка для этого вида ведомости.",
    );
    const name = clean(row.name, 160);
    fail(name && /\p{L}/u.test(name), "Заполните ФИО студента.");
    return { name, grade: row.grade, ticket: clean(row.ticket, 24) };
  });
  const date = clean(input.date, 10);
  fail(
    !date ||
      (/^\d{4}-\d{2}-\d{2}$/u.test(date) &&
        !Number.isNaN(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date),
    "Проверьте дату.",
  );
  return {
    type: input.type,
    institution: clean(input.institution, 600),
    number: clean(input.number, 40),
    group: clean(input.group, 80),
    specialty: clean(input.specialty, 240),
    subjects: list(input.subjects, 8),
    teachers: list(input.teachers, 6),
    date,
    initials: input.initials === true,
    rows,
  };
}
function printable(sheet) {
  const ticket = ["exam", "complex-exam", "qualification"].includes(sheet.type);
  const credit = sheet.type === "credit";
  const capacity = ticket ? 24 : credit ? 25 : 26;
  const chunks = [];
  for (
    let offset = 0;
    offset < Math.max(1, sheet.rows.length);
    offset += capacity
  )
    chunks.push(sheet.rows.slice(offset, offset + capacity));
  const headers = [
    "№ п/п",
    credit ? "Фамилия, имя, отчество студента" : "Фамилия, инициалы студента",
    ...(ticket ? ["№ варианта, билета"] : []),
    credit ? "Зачтено / не зачтено" : "Оценка (цифрой и прописью)",
    ticket ? "Подпись экзаменатора / экзаменаторов" : "Подпись преподавателя",
  ];
  const title =
    SHEET_TYPES.find(([type]) => type === sheet.type)[2] +
    (sheet.number ? " № " + sheet.number : "");
  const date = sheet.date
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(sheet.date))
    : "«____» ______________ 20____ г.";
  const meta = [
    `Группа ${sheet.group || "____________"}`,
    `Специальность/профессия ${sheet.specialty || "________________________________"}`,
    ...sheet.subjects.map(
      (subject, i) =>
        `${sheet.subjects.length > 1 ? "Дисциплина / МДК " + (i + 1) : "Дисциплина / МДК"} ${subject || "________________________________"}`,
    ),
    `Преподаватель ${sheet.teachers.filter(Boolean).join(", ") || "________________________________"}`,
    `Дата проведения ${date}`,
  ];
  const { counts, admitted, missing, absent } = sheetSummary(sheet);
  const values = credit ? ["pass", "fail"] : ["5", "4", "3", "2"];
  const footer = [
    `Допущено ${admitted} (${numberWords(admitted)}).`,
    "Из них " +
      values
        .map(
          (key) =>
            `${gradeLabel(key)} — ${counts[key]} (${numberWords(counts[key])})`,
        )
        .join("; ") +
      ".",
    `Не явились ${absent.length} (${numberWords(absent.length)})${absent.length ? ". " + absent.join(", ") : ""}.`,
    ...(counts.excluded
      ? [`Не допущены ${counts.excluded} (${numberWords(counts.excluded)}).`]
      : []),
    ...(missing
      ? [`Оценки не заполнены у ${missing} (${numberWords(missing)}).`]
      : []),
  ];
  return {
    headers,
    title,
    meta,
    footer,
    pages: chunks.map((rows, page) => {
      const rendered = rows.map((row, i) => [
        String(page * capacity + i + 1),
        !credit && sheet.initials ? shortName(row.name) : row.name,
        ...(ticket ? [row.ticket] : []),
        gradeLabel(row.grade),
        "",
      ]);
      while (rendered.length < capacity)
        rendered.push([
          String(page * capacity + rendered.length + 1),
          ...Array(headers.length - 1).fill(""),
        ]);
      return rendered;
    }),
  };
}
export function sheetHtml(sheet, fontData = {}) {
  const data = printable(sheet),
    e = escapeHtml;
  const font = fontData["PT Serif"];
  const face = font
    ? `@font-face{font-family:SheetSerif;src:url(data:font/ttf;base64,${font}) format("truetype");font-weight:400 700}`
    : "";
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${e(data.title)}</title><style>${face}@page{size:A4;margin:16mm 10mm 15mm 18mm}*{box-sizing:border-box}body{margin:0;color:#000;font-family:SheetSerif,"Times New Roman",serif;font-size:10pt}section{break-after:page}section:last-child{break-after:auto}.college{text-align:center;font-size:9pt;font-weight:bold;margin:0 0 8pt}.title{text-align:center;font-size:11pt;font-weight:bold;margin:0 0 9pt}.meta{margin:0 0 3pt;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8pt 0}th,td{border:1px solid #000;padding:1pt 3pt;height:15pt;overflow-wrap:anywhere;font-weight:normal}td{font-size:10pt;line-height:1.1}th{font-size:9pt;height:30pt;text-align:center}td:first-child{width:7%;text-align:center}th:first-child{width:7%}th:nth-child(2){width:34%}th:nth-last-child(2){width:30%}th:last-child{width:20%}td:nth-last-child(2){text-align:center}td:last-child{width:18%}.footer{font-size:10pt;line-height:1.15}.footer p{margin:4pt 0;break-inside:avoid}tr,.sign{break-inside:avoid}.sign{margin:12pt 0 0;display:flex;justify-content:space-between;gap:12pt}.page{text-align:right;font-size:9pt;margin-top:8pt}@media screen{body{background:#e8ebea;padding:20px}section{background:white;max-width:190mm;padding:10mm;margin:0 auto 20px;box-shadow:0 2px 12px #0002}}</style></head><body>${data.pages.map((rows, page) => `<section><p class="college">${e(sheet.institution)}</p><h1 class="title">${e(data.title)}</h1>${data.meta.map((line) => `<p class="meta">${e(line)}</p>`).join("")}<table><thead><tr>${data.headers.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${e(cell) || "&nbsp;"}</td>`).join("")}</tr>`).join("")}</tbody></table>${page === data.pages.length - 1 ? `<div class="footer">${data.footer.map((line) => `<p>${e(line)}</p>`).join("")}</div>${sheet.teachers.map((name) => `<div class="sign"><span>${e(name) || "________________________"}<br><small>(ФИО преподавателя)</small></span><span>________________<br><small>(подпись преподавателя)</small></span></div>`).join("")}` : ""}${data.pages.length > 1 ? `<p class="page">Лист ${page + 1} из ${data.pages.length}</p>` : ""}</section>`).join("")}</body></html>`;
}
export function sheetDocx(sheet) {
  const data = printable(sheet),
    e = escapeHtml;
  const paragraph = (value, bold = false, centered = false, compact = false) =>
    `<w:p><w:pPr><w:spacing w:after="${compact ? 0 : 40}" w:line="${compact ? 220 : 240}" w:lineRule="exact"/>${centered ? '<w:jc w:val="center"/>' : ""}</w:pPr><w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/><w:sz w:val="${compact ? 20 : 22}"/></w:rPr><w:t xml:space="preserve">${e(value)}</w:t></w:r></w:p>`;
  const width =
    data.headers.length === 5
      ? [600, 3100, 1300, 2400, 1800]
      : [600, 3700, 3000, 1900];
  const table = (rows) =>
    `<w:tbl><w:tblPr><w:tblW w:w="9200" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="single" w:sz="4"/>`).join("")}</w:tblBorders></w:tblPr><w:tblGrid>${width.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${[data.headers, ...rows].map((row, index) => `<w:tr><w:trPr><w:cantSplit/>${index ? '<w:trHeight w:val="260" w:hRule="atLeast"/>' : "<w:tblHeader/>"}</w:trPr>${row.map((cell, i) => `<w:tc><w:tcPr><w:tcW w:w="${width[i]}" w:type="dxa"/></w:tcPr>${paragraph(cell, false, i !== 1, true)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
  const body = data.pages
    .map(
      (rows, page) =>
        (page ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : "") +
        paragraph(sheet.institution, true, true) +
        paragraph(data.title, true, true) +
        data.meta.map((line) => paragraph(line)).join("") +
        table(rows) +
        (page === data.pages.length - 1
          ? data.footer.map((line) => paragraph(line)).join("") +
            sheet.teachers
              .map(
                (name) =>
                  paragraph(
                    `${name || "________________________"}                         ____________________`,
                  ) +
                  paragraph(
                    "(ФИО преподавателя)                                            (подпись преподавателя)",
                  ),
              )
              .join("")
          : ""),
    )
    .join("");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(
        '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      ),
      "word/document.xml": strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="907" w:right="567" w:bottom="850" w:left="1021"/></w:sectPr></w:body></w:document>`,
      ),
    }),
  );
}
export function registerGradeSheets(
  app,
  { api, auth, wrap, send, store, documents },
) {
  const route = api + "/grade-sheets";
  const owned = (user, key) => {
    const sheet = store.get("grade_sheet", key);
    fail(sheet && sheet.owner === user.id, "Ведомость не найдена.", 404);
    return sheet;
  };
  app.get(
    route,
    auth,
    wrap((req, res) =>
      send(
        res,
        store
          .list("grade_sheet", req.user.id)
          .map(({ id, revision, group, type, date, number, updatedAt }) => ({
            id,
            revision,
            group,
            type,
            date,
            number,
            updatedAt,
          })),
      ),
    ),
  );
  app.post(
    route,
    auth,
    wrap((req, res) =>
      send(
        res.status(201),
        store.put(
          "grade_sheet",
          id("sheet"),
          req.user.id,
          blankSheet(req.user.name),
        ),
      ),
    ),
  );
  app.get(
    route + "/:id",
    auth,
    wrap((req, res) => send(res, owned(req.user, req.params.id))),
  );
  app.put(
    route + "/:id",
    auth,
    wrap((req, res) => {
      const current = owned(req.user, req.params.id);
      fail(Number.isInteger(req.body?.revision), "Укажите редакцию ведомости.");
      send(
        res,
        store.put(
          "grade_sheet",
          current.id,
          current.owner,
          validateSheet(req.body),
          "",
          req.body.revision,
        ),
      );
    }),
  );
  app.get(
    route + "/:id/export/:format",
    auth,
    wrap(async (req, res) => {
      const sheet = owned(req.user, req.params.id),
        format = req.params.format;
      fail(
        ["html", "pdf", "docx"].includes(format),
        "Неверный формат экспорта.",
      );
      fail(sheet.rows.length, "Сначала добавьте список группы.");
      const html = sheetHtml(sheet, documents.fontData);
      let bytes = format === "docx" ? sheetDocx(sheet) : Buffer.from(html);
      if (format === "pdf") {
        const browser = await documents.getBrowser(),
          page = await browser.newPage();
        try {
          await page.route("**/*", (route) => route.abort());
          await page.setContent(html, { waitUntil: "load" });
          await page.emulateMedia({ media: "print" });
          bytes = await page.pdf({
            format: "A4",
            preferCSSPageSize: true,
            printBackground: true,
          });
        } finally {
          await page.close();
        }
      }
      res
        .set({
          "Content-Type":
            format === "pdf"
              ? "application/pdf"
              : format === "docx"
                ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                : "text/html; charset=utf-8",
          "Content-Disposition": `attachment; filename="grade-sheet.${format}"`,
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        })
        .send(bytes);
    }),
  );
}
