import { createHash } from "node:crypto";
import path from "node:path";
import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import { maxLectureText, readLectures, readPdfPages, wordParagraphs } from "./assistant-documents.mjs";
import { maxScanPages, sourceTypes } from "../shared/assistant-sources-files.mjs";
import { id } from "./util.mjs";

async function workbookPages(bytes) {
  let expanded = 0;
  unzipSync(bytes, {
    filter({ originalSize }) {
      expanded += originalSize;
      if (expanded > 32 * 1024 * 1024) throw Error("Слишком большой объём данных в книге.");
      return false;
    },
  });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes);
  const pages = [];
  let length = 0;
  for (const sheet of book.worksheets) {
    if (sheet.state !== "visible") continue;
    sheet.eachRow((row, number) => {
      const cells = [];
      row.eachCell((cell) => {
        const content = cell.value;
        const value = content?.formula || content?.sharedFormula
          ? (content.result === undefined ? "[формула без сохранённого значения]" : cell.text)
          : content instanceof Date ? content.toISOString().slice(0, 10) : cell.text;
        if (value) cells.push(cell.address + " = " + value.trim().slice(0, 800));
      });
      if (!cells.length) return;
      const text = cells.join(" | ");
      length += text.length;
      if (length > maxLectureText || pages.length >= 4500)
        throw Error("В книге слишком много данных. Загрузите нужные листы или диапазоны отдельным файлом.");
      pages.push({ locator: "лист «" + sheet.name + "», строка " + number, text });
    });
  }
  if (!pages.length) throw Error("На видимых листах нет значений.");
  return pages;
}

function documentPages(bytes) {
  const paragraphs = wordParagraphs(bytes);
  return paragraphs.flatMap((paragraph, index) => {
    const text = paragraph.trim();
    return text ? [{ locator: "абз. " + (index + 1), text }] : [];
  });
}

export async function readChatUploads(files = []) {
  const uploads = [];
  let length = 0;
  let scans = 0;
  for (const file of files) {
    const title = path.win32.basename(file.originalname)
      .replace(/[\u0000-\u001f\u007f]/gu, "").trim().slice(0, 180);
    const extension = path.extname(title).toLowerCase();
    const mime = sourceTypes[extension];
    const bytes = file.buffer;
    try {
      if (!mime || !bytes?.length)
        throw Error("Поддерживаются Excel (XLSX), Word (DOCX), PDF, PNG, JPG, TXT и MD.");
      let pages;
      if (extension === ".xlsx") pages = await workbookPages(bytes);
      else if (extension === ".docx") pages = documentPages(bytes);
      else if (extension === ".pdf") pages = await readPdfPages(bytes, { scan: true });
      else if (mime.startsWith("image/")) {
        const header = bytes.subarray(0, 8).toString("hex");
        if (!(mime === "image/png" ? header === "89504e470d0a1a0a" : header.startsWith("ffd8ff")))
          throw Error("Содержимое файла не совпадает с форматом изображения.");
        pages = [{ locator: "скан", text: "", ocrPage: 0 }];
      } else {
        [{ pages }] = await readLectures([file]);
      }
      if (!pages.length) throw Error("В файле нет читаемого текста.");
      length += pages.reduce((sum, page) => sum + page.text.length, 0);
      scans += pages.filter((page) => page.ocrPage !== undefined).length;
      if (length > maxLectureText)
        throw Error("Суммарный текст превышает 240 000 символов. Разделите материалы.");
      if (scans > maxScanPages)
        throw Error("За один запрос можно распознать до " + maxScanPages + " страниц сканов.");
      uploads.push({
        bytes,
        document: {
          title, pages, mime, size: bytes.length, sourceId: id("source"),
          hash: createHash("sha256").update(bytes).digest("hex"),
        },
      });
    } catch (error) {
      const reason = /^(?:Слишком|Суммарный|В книге|За один|На видимых|Содержимое|В файле|Поддерживаются|PDF содержит)/u.test(error.message)
        ? error.message
        : "Проверьте, что файл открывается и доступен для чтения.";
      throw Object.assign(new Error(title + ". " + reason), { status: 422 });
    }
  }
  return uploads;
}
