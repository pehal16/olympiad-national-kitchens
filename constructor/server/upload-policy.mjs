import path from "node:path";
import { unzipSync } from "fflate";
import { fail } from "./util.mjs";

const office = new Map([
  [".docx", "word/document.xml"],
  [".xlsx", "xl/workbook.xml"],
  [".pptx", "ppt/presentation.xml"],
]);
const mismatch = "Содержимое файла не соответствует расширению или файл повреждён.";
const check = (ok, reason = mismatch) => fail(ok, reason, 422, "upload_rejected");

export function checkPdfActions(bytes) {
  check(!/\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia)\b/u.test(bytes.toString("latin1")),
    "Сохраните PDF без сценариев и вложенных файлов.");
}

function inspectOffice(buffer, main, limit) {
  const names = new Set();
  let expanded = 0;
  try {
    // Inspect the directory without expanding arbitrary binary parts.
    const manifest = unzipSync(buffer, {
      filter({ name, originalSize, compression }) {
        const lower = name.toLowerCase();
        check(!names.has(lower) && !/(^\/|\\|:|(?:^|\/)\.\.(?:\/|$)|\0)/u.test(name));
        names.add(lower);
        expanded += originalSize;
        check(names.size <= 4096 && expanded <= limit && Number.isSafeInteger(expanded),
          "Слишком большой объём вложений в документе. Разделите файл.");
        check(compression === 0 || compression === 8);
        check(!/(?:^|\/)(?:vbaProject[^/]*|activeX|embeddings|macrosheets|externalLinks)(?:\/|$)|\.(?:exe|dll|com|bat|cmd|ps1|vbs|js|msi|scr|hta|lnk)$/iu.test(name),
          "Сохраните документ без макросов, встроенных файлов и внешних подключений.");
        if (name === "[Content_Types].xml") {
          check(originalSize > 0 && originalSize <= 1024 * 1024);
          return true;
        }
        if (name === main) check(originalSize > 0);
        return false;
      },
    })["[Content_Types].xml"];
    check(names.has(main) && manifest);
    const content = new TextDecoder().decode(manifest);
    check(!/macroEnabled|vbaProject|activex|oleObject/iu.test(content),
      "Сохраните документ без макросов и встроенных объектов.");
    check(content.includes("/" + main));
  } catch (err) {
    if (err.code === "upload_rejected") throw err;
    check(false);
  }
}

export function inspectFile(filename, bytes, limit = 160 * 1024 * 1024) {
  const ext = path.extname(filename).toLowerCase();
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at, text) => b.toString("latin1", at, at + text.length) === text;
  check(b.length > 0 && !/[\u202a-\u202e\u2066-\u2069\u0000]/u.test(filename));
  if (office.has(ext)) {
    check(tag(0, "PK\x03\x04"));
    inspectOffice(b, office.get(ext), limit);
  } else if (ext === ".pdf") {
    check(tag(0, "%PDF-") && b.subarray(-4096).includes("%%EOF"));
    checkPdfActions(b);
  } else if (ext === ".png") {
    check(tag(0, "\x89PNG\r\n\x1a\n") && tag(12, "IHDR"));
  } else if (ext === ".jpg" || ext === ".jpeg") {
    check(tag(0, "\xff\xd8\xff"));
  } else if (ext === ".webp") {
    check(tag(0, "RIFF") && tag(8, "WEBP") && tag(12, "VP8"));
  } else if (ext === ".wav") {
    check(tag(0, "RIFF") && tag(8, "WAVE"));
  } else if (ext === ".mp3") {
    check(tag(0, "ID3") || (b[0] === 255 && (b[1] & 0xe0) === 0xe0));
  } else if (ext === ".mp4") {
    check(tag(4, "ftyp"));
  } else if (ext === ".webm") {
    check(tag(0, "\x1a\x45\xdf\xa3") && b.subarray(0, 512).includes("webm"));
  } else if ([".txt", ".md", ".csv"].includes(ext)) {
    check(!b.includes(0) || tag(0, "\xff\xfe") || tag(0, "\xfe\xff"));
  } else check(false, "Этот тип файла не поддерживается.");
}
