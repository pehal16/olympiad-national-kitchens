// Fetch only public pages/files on the college host. No cookies, login or third-party redirects.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { load } from "cheerio";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
const base = "https://gorlkts.gosuslugi.ru";
const root = process.argv[2];
if (!root) throw Error("Specify a private working directory");
fs.mkdirSync(root, { recursive: true });
process.chdir(root);
for (const dir of ["files", "pages"]) fs.mkdirSync(dir, { recursive: true });
const digest = (s) => createHash("sha256").update(s).digest("hex").slice(0, 24);
const local = (s, from = base) => {
  try {
    const u = new URL(s, from);
    if (
      u.origin === "https://college-gkts-r897.gosweb.gosuslugi.ru" &&
      u.pathname.startsWith("/netcat_files/")
    )
      u.hostname = "gorlkts.gosuslugi.ru";
    if (u.origin === base && !u.username && !u.password && !u.search)
      return u.pathname;
  } catch {}
};
const run = promisify(execFile);
async function get(url, file, cap = 3000000) {
  if (fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 86400000)
    return true;
  try {
    const r = await run(
      "curl",
      [
        "-q",
        "--proto",
        "=https",
        "--silent",
        "--fail",
        "--connect-timeout",
        "8",
        "--max-time",
        cap > 3000000 ? "70" : "18",
        "--max-filesize",
        String(cap),
        ...(process.env.COLLEGE_INTERFACE
          ? ["--interface", process.env.COLLEGE_INTERFACE]
          : []),
        "-o",
        file + ".tmp",
        "-w",
        "%{http_code}",
        base + url,
      ],
      { windowsHide: true },
    );
    if (r.stdout === "200" && fs.statSync(file + ".tmp").size > 20) {
      fs.renameSync(file + ".tmp", file);
      return true;
    }
  } catch {}
  fs.rmSync(file + ".tmp", { force: true });
  return false;
}
const records = new Map();
const clean = (s) => s.replace(/\s+/gu, " ").trim().slice(0, 360);
const missing = [];
function extract(file, url) {
  const $ = load(fs.readFileSync(file, "utf8"));
  const page = clean($("h1").first().text() || $("title").first().text());
  $("a[href]").each((_, el) => {
    const link = $(el);
    const href = local(link.attr("href"), base + url);
    if (
      !href?.match(
        /^\/(?:netcat_files|files|uploads)\/.+\.(pdf|docx?|xlsx?|rtf|odt|pptx?|zip|rar|7z|ods|csv)$/i,
      )
    )
      return;
    const title = clean(
      link
        .closest(".gw-document-item__wrapper")
        .find(".gw-document-item__overview")
        .text() ||
        link.attr("title") ||
        link.text(),
    );
    const name =
      title.length > 5 &&
      !/^(открыть|скачать|подробнее|просмотр|файл)/iu.test(title)
        ? title
        : page;
    const old = records.get(href);
    const rank =
      Number(name !== page) * 2 +
      Number(!!link.closest(".gw-document-item__wrapper").length) * 4 +
      Number(url.includes("obrazovatelnoy-organizatsii"));
    if (!old || rank > old.rank)
      records.set(href, {
        id: digest(href),
        name,
        url: href,
        page: url,
        section: page,
        rank,
      });
  });
}
const write = () => {
  const data = [...records.values()];
  fs.writeFileSync("catalog-next.json", JSON.stringify(data));
  fs.renameSync("catalog-next.json", "catalog.json");
  console.log("catalog", data.length, "missing pages", missing.length);
};
const docs = "/svedeniya-ob-obrazovatelnoy-organizatsii/dokumenty/";
const urls = new Set([docs, docs.replace("dokumenty", "obrazovanie"), "/"]);
for (let n = 0; n < 2; n++) {
  const file = "map" + n + ".xml";
  if (!(await get("/sitemap.xml?start=" + n * 1000, file)))
    throw Error("sitemap unavailable");
  for (const m of fs
    .readFileSync(file, "utf8")
    .matchAll(/<loc>(.*?)<\/loc>/g)) {
    const u = local(m[1]);
    if (
      u &&
      !/^\/(gw-system-|search\/|fotogalereya\/|titulnaya-stranitsa\/)/.test(
        u,
      ) &&
      /\.(?:html?)$|\/$/i.test(u)
    )
      urls.add(u);
  }
}
let n = 0;
const queue = [...urls].sort((a, b) => score(b) - score(a));
function score(u) {
  return (
    (u === docs ? 200 : 0) +
    (u.endsWith("/") ? 50 : 0) +
    (u.includes("obrazovatelnoy-organizatsii") ? 30 : 0) +
    (u.includes("dokumenty/") ? 8 : 0)
  );
}
await Promise.all(
  [1, 2, 3].map(async () => {
    while (queue.length) {
      const url = queue.shift(),
        file = path.join("pages", digest(url) + ".html");
      if (
        process.env.COLLEGE_CACHED_PAGES
          ? fs.existsSync(file)
          : await get(url, file)
      )
        extract(file, url);
      else missing.push(url);
      n++;
      if (n % 100 === 0) console.log("Processed", n);
      if (!process.env.COLLEGE_CACHED_PAGES) await wait(180);
    }
  }),
);
if (
  records.size < 100 ||
  ![...records.values()].some((row) => row.page === docs)
)
  throw Error("Incomplete catalog");
write();
fs.writeFileSync("unavailable.json", JSON.stringify(missing));
