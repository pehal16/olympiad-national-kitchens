import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import fs from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { load } from "cheerio";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
process.chdir(process.argv[2]);
fs.mkdirSync("texts", { recursive: true });
const run = promisify(execFile);
const clean = (s) =>
  s
    .replace(/[\x00-\x1f]+/g, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 16000);
const fingerprint = (file) => fs.statSync(file).size;
async function index(row) {
  const file = "files/" + row.id;
  const dest = "texts/" + row.id + ".json";
  if (
    !/^[a-f0-9]{24}$/.test(row.id) ||
    !/^\/(?:netcat_files|files|uploads)\/.+\.(?:pdf|docx|xlsx|odt|pptx)$/i.test(
      row.url,
    )
  )
    return;
  if (
    !fs.existsSync(file) ||
    Date.now() - fs.statSync(file).mtimeMs > 6 * 86400000
  ) {
    try {
      const { stdout } = await run(
        "curl",
        [
          "-q",
          ...(fs.existsSync(file) && fs.existsSync(dest)
            ? ["--time-cond", file]
            : []),
          "--proto",
          "=https",
          "--silent",
          "--fail",
          "--connect-timeout",
          "7",
          "--max-time",
          "85",
          "--max-filesize",
          "72000000",
          ...(process.env.COLLEGE_INTERFACE
            ? ["--interface", process.env.COLLEGE_INTERFACE]
            : []),
          "-o",
          file + ".tmp",
          "-w",
          "%{http_code}",
          "https://gorlkts.gosuslugi.ru" + row.url,
        ],
        { windowsHide: true },
      );
      if (stdout === "304" && fs.existsSync(dest)) {
        fs.rmSync(file + ".tmp", { force: true });
        return;
      }
      if (stdout !== "200" || fingerprint(file + ".tmp") < 60)
        throw Error("unavailable");
      fs.renameSync(file + ".tmp", file);
      if (fs.existsSync(dest)) {
        fs.rmSync(dest, { force: true });
        if (fs.existsSync("ocr"))
          for (const entry of fs.readdirSync("ocr")) {
            if (entry.startsWith(row.id + "-") && entry.endsWith(".txt"))
              fs.rmSync("ocr/" + entry, { force: true });
          }
      }
    } catch {
      fs.rmSync(file + ".tmp", { force: true });
      console.log("unavailable", row.id);
      return;
    }
    await wait(280);
  } else if (
    fs.existsSync(dest) &&
    JSON.parse(fs.readFileSync(dest, "utf8")).length !== 1000
  )
    return;
  const bytes = new Uint8Array(fs.readFileSync(file));
  const pages = [];
  let pdf, task;
  try {
    if (/\.pdf$/i.test(row.url)) {
      if (strFromU8(bytes.slice(0, 5)) !== "%PDF-") throw Error("bad pdf");
      task = getDocument({
        data: bytes,
        verbosity: 0,
        useSystemFonts: false,
        disableFontFace: true,
        isEvalSupported: false,
        stopAtErrors: false,
      });
      pdf = await task.promise;
      if (pdf.numPages > 6000) throw Error("oversized pdf");
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const text = clean(
          (await page.getTextContent()).items.map((it) => it.str).join(" "),
        );
        pages.push((text.match(/[а-яё]/gi) || []).length >= 32 ? text : "");
        page.cleanup();
      }
    } else {
      let size = 0;
      const parts = unzipSync(bytes, {
        filter(f) {
          if (
            !/^(word\/document|ppt\/slides\/slide\d+|xl\/sharedStrings|content)\.xml$/.test(
              f.name,
            )
          )
            return false;
          size += f.originalSize;
          return size < 22000000;
        },
      });
      for (const k of Object.keys(parts).sort((a, b) =>
        a.localeCompare(b, "en", { numeric: true }),
      )) {
        const xml = load(strFromU8(parts[k]), { xml: true });
        const body = clean(xml.root().text());
        if (body) pages.push(body);
      }
    }
  } finally {
    if (task) await task.destroy();
  }
  if (pages.length) {
    fs.writeFileSync(dest + ".tmp", JSON.stringify(pages));
    fs.renameSync(dest + ".tmp", dest);
    console.log(row.id, pages.length, pages.filter(Boolean).length);
  }
}
const known = new Set();
while (true) {
  const rows = JSON.parse(fs.readFileSync("catalog.json", "utf8")).filter(
    (r) =>
      !known.has(r.id) &&
      (!process.env.CACHED_ONLY || fs.existsSync("files/" + r.id)),
  );
  if (!rows.length) break;
  const score = (r) =>
    (r.page.endsWith("/dokumenty/") ? 90 : 0) +
    (/положен|аттестац|стипенди|журнал|правила|устав|практик/iu.test(r.name)
      ? 100
      : 0);
  rows.sort((a, b) => score(b) - score(a));
  await Promise.all(
    [1, 2, 3].map(async () => {
      while (rows.length) {
        const row = rows.shift();
        known.add(row.id);
        try {
          await index(row);
        } catch {
          console.log("unreadable", row.id);
        }
      }
    }),
  );
}
