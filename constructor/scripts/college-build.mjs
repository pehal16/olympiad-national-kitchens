import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { createLibrary } from "../ops/windows-assistant/college-library.mjs";
const folder = path.resolve(process.argv[2]);
process.chdir(folder);
const rows = JSON.parse(fs.readFileSync("catalog.json", "utf8"));
const out = "library-next.sqlite";
fs.rmSync(out, { force: true });
const db = new DatabaseSync(out);
createLibrary(db);
const doc = db.prepare("INSERT INTO docs VALUES(?,?,?,?)");
const add = db.prepare("INSERT INTO passages VALUES(?,?,?,?)");
const stats = {
  listed: 0,
  indexed: 0,
  pages: 0,
  read: 0,
  scans: 0,
  passages: 0,
};
db.exec("BEGIN");
for (const { id, name, url, page } of rows) {
  if (
    !/^[a-f0-9]{24}$/.test(id) ||
    !url.startsWith("/") ||
    url.startsWith("//") ||
    !name
  )
    continue;
  stats.listed++;
  if (!fs.existsSync("texts/" + id + ".json")) continue;
  doc.run(
    id,
    name,
    url,
    Number(
      page.endsWith("dokumenty/") ||
        /положен|устав|правила|порядок|стипенди/iu.test(name),
    ),
  );
  const pages = JSON.parse(fs.readFileSync("texts/" + id + ".json", "utf8"));
  const start = stats.read;
  for (let i = 0; i < pages.length; i++) {
    const ocr = "ocr/" + id + "-" + (i + 1) + ".txt";
    const text = (
      pages[i] || (fs.existsSync(ocr) ? fs.readFileSync(ocr, "utf8") : "")
    )
      .replace(/[\p{Cc}\p{Cf}]+/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
    stats.pages++;
    if ((text.match(/[а-яё]/gi) || []).length < 35) continue;
    stats.read++;
    stats.scans += Number(!pages[i]);
    for (let pos = 0; pos < text.length; pos += 1020) {
      const chunk = text.slice(pos, pos + 1300);
      if (chunk.length > 40) {
        add.run(chunk, id, i + 1, Number(!pages[i]));
        stats.passages++;
      }
      if (pos + 1300 >= text.length) break;
    }
  }
  if (stats.read > start) stats.indexed++;
}
db.exec("COMMIT");
if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
  throw Error("Invalid library");
db.close();
console.log(stats);
fs.writeFileSync("coverage.json", JSON.stringify(stats));
if (stats.indexed < 100) throw Error("Too few documents");
fs.renameSync(out, "library.sqlite");
