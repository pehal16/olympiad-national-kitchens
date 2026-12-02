import {
  SHEET_TYPES,
  gradeLabel,
  shortName,
  numberWords,
  sheetSummary,
} from "./grade-sheet.mjs";

function escapeHtml(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}

export function printable(sheet) {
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
  const date =
    sheet.date && Number.isFinite(Date.parse(sheet.date))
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
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"><title>${e(data.title)}</title><style>${face}@page{size:A4;margin:16mm 10mm 15mm 18mm}*{box-sizing:border-box}body{margin:0;color:#000;font-family:SheetSerif,"Times New Roman",serif;font-size:10pt}section{break-after:page}section:last-child{break-after:auto}.college{text-align:center;font-size:9pt;font-weight:bold;margin:0 0 8pt}.title{text-align:center;font-size:11pt;font-weight:bold;margin:0 0 9pt}.meta{margin:0 0 3pt;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;table-layout:fixed;margin:8pt 0}th,td{border:1px solid #000;padding:1pt 3pt;height:15pt;overflow-wrap:anywhere;font-weight:normal}td{font-size:10pt;line-height:1.1}th{font-size:9pt;height:30pt;text-align:center}td:first-child{width:7%;text-align:center}th:first-child{width:7%}th:nth-child(2){width:34%}th:nth-last-child(2){width:30%}th:last-child{width:20%}td:nth-last-child(2){text-align:center}td:last-child{width:18%}.footer{font-size:10pt;line-height:1.15}.footer p{margin:4pt 0;break-inside:avoid}tr,.sign{break-inside:avoid}.sign{margin:12pt 0 0;display:flex;justify-content:space-between;gap:12pt}.page{text-align:right;font-size:9pt;margin-top:8pt}@media screen{body{background:#e8ebea;padding:20px}section{background:white;width:210mm;min-height:297mm;padding:16mm 10mm 15mm 18mm;margin:0 auto 20px;box-shadow:0 2px 12px #0002}}@media screen and (max-width:834px){@supports (zoom:calc(1px/1px)){body{padding:10px}section{zoom:calc((100vw - 22px)/210mm)}}}</style></head><body>${data.pages.map((rows, page) => `<section><p class="college">${e(sheet.institution)}</p><h1 class="title">${e(data.title)}</h1>${data.meta.map((line) => `<p class="meta">${e(line)}</p>`).join("")}<table><thead><tr>${data.headers.map((h) => `<th>${e(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${e(cell) || "&nbsp;"}</td>`).join("")}</tr>`).join("")}</tbody></table>${page === data.pages.length - 1 ? `<div class="footer">${data.footer.map((line) => `<p>${e(line)}</p>`).join("")}</div>${sheet.teachers.map((name) => `<div class="sign"><span>${e(name) || "________________________"}<br><small>(ФИО преподавателя)</small></span><span>________________<br><small>(подпись преподавателя)</small></span></div>`).join("")}` : ""}${data.pages.length > 1 ? `<p class="page">Лист ${page + 1} из ${data.pages.length}</p>` : ""}</section>`).join("")}</body></html>`;
}
