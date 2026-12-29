// Run locally using the same bounded Windows Russian OCR as the teacher assistant.
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
const runner = fileURLToPath(
  new URL("../ops/windows-assistant/Read-AssistantScan.ps1", import.meta.url),
);
process.chdir(process.argv[2]);
const run = promisify(execFile);
fs.mkdirSync("ocr", { recursive: true });
const rows = JSON.parse(fs.readFileSync("catalog.json", "utf8"));
const jobs = [];
for (const { id, url, page, name } of rows) {
  const file = "texts/" + id + ".json";
  if (
    !/^[a-f0-9]{24}$/.test(id) ||
    !/\.pdf$/i.test(url) ||
    !fs.existsSync(file)
  )
    continue;
  const pages = JSON.parse(fs.readFileSync(file, "utf8"));
  const remaining = pages.flatMap((s, i) =>
    s || fs.existsSync("ocr/" + id + "-" + (i + 1) + ".txt") ? [] : [i + 1],
  );
  const score =
    (page.endsWith("/dokumenty/") ? 60 : 0) +
    (/стипенди|аттестац|ведение|журнал|положени|перевод|правила/iu.test(name)
      ? 90
      : 0);
  while (remaining.length)
    jobs.push({ id, part: remaining.splice(0, 10), score });
}
jobs.sort((a, b) => b.score - a.score);
await Promise.all(
  [0, 1].map(async () => {
    while (jobs.length) {
      const { id, part } = jobs.shift();
      try {
        const { stdout } = await run(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "RemoteSigned",
            "-File",
            runner,
            "-File",
            path.resolve("files", id),
            "-Pages",
            part.join(","),
          ],
          { windowsHide: true, timeout: 155000 },
        );
        for (const { page, text } of JSON.parse(stdout)) {
          if (!part.includes(page)) continue;
          const file = "ocr/" + id + "-" + page + ".txt";
          fs.writeFileSync(
            file + ".tmp",
            text.replace(/\s+/gu, " ").trim().slice(0, 16000),
          );
          fs.renameSync(file + ".tmp", file);
        }
        console.log(id, part.length);
      } catch (e) {
        console.log("failed", id, e.code || e.name);
      }
    }
  }),
);
