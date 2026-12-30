import { zipSync, unzipSync, strFromU8, strToU8 } from "fflate";
import { withPlanTariff } from "../shared/report-tariff.mjs";
import forms from "./teacher-report-forms.json" with { type: "json" };
import { printWordTables } from "./word-print.mjs";
import { printTableWorkbook } from "./print-table-workbook.mjs";
import { fail } from "./util.mjs";
import { currentSemesterPeriod } from "../shared/semester-sheet.mjs";
import {
  periodMonths,
  fullYear,
  gradesLine,
  special,
  reportTables,
  annualTotal,
  display,
  problems,
} from "../shared/teacher-reports.mjs";

const kind = "teacher_report";
const check = (ok) =>
  fail(ok, "Проверьте формат строк, количество студентов и часы.");
function text(value, max = 400) {
  check(
    typeof value === "string" &&
      value.length <= max &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value),
  );
  return value.trim();
}
function number(value) {
  if (value === null) return null;
  check(
    typeof value === "number" &&
      value >= 0 &&
      value <= 10000 &&
      Math.abs(value * 100 - Math.round(value * 100)) < 1e-7,
  );
  return Math.round(value * 100) / 100;
}
function count(value) {
  check(Number.isInteger(value) && value >= 0 && value <= 500);
  return value;
}
function common(r) {
  check(r && [1, 2].includes(r.term));
  return { term: r.term, group: text(r.group, 80), subject: text(r.subject) };
}
export function validateReport(input) {
  check(
    input &&
      Number.isInteger(input.year) &&
      input.year >= 2000 &&
      input.year <= 2100,
  );
  check(
    [input.hours, input.grades].every(
      (v) => Array.isArray(v) && v.length <= 200,
    ),
  );
  return {
    year: input.year,
    title: text(input.title ?? "", 80),
    teacher: text(input.teacher, 160),
    secretary: text(input.secretary, 160),
    hours: input.hours.map((r) => {
      const base = common(r);
      check(
        ["", ...special].includes(r.category) &&
          Array.isArray(r.months) &&
          r.months.length === periodMonths(r.term).length,
      );
      check(
        r.tariffSource == null || ["manual", "plan"].includes(r.tariffSource),
      );
      return withPlanTariff(input.year, {
        ...base,
        tariffSource: r.tariffSource,
        title: text(r.title),
        category: r.category,
        tariff: number(r.tariff),
        removed: text(r.removed),
        replacement: text(r.replacement),
        months: r.months.map((m) => {
          check(Array.isArray(m) && m.length === 3);
          return m.map(number);
        }),
      });
    }),
    grades: input.grades.map((r) => {
      const base = common(r);
      check(Array.isArray(r.counts) && r.counts.length === 5);
      return {
        ...base,
        total: count(r.total),
        counts: r.counts.map(count),
        // Retain old reports' manually entered names when saving unrelated edits.
        ...(r.best === undefined ? {} : { best: text(r.best, 8000) }),
        absent: text(r.absent, 8000),
      };
    }),
  };
}
const escapeXml = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r?\n/g, "</w:t><w:br/><w:t>");
export function exportReport(book, mode, term) {
  if (term === 0 && ["term", "grades"].includes(mode)) {
    const path = "word/document.xml";
    const [first, second] = [1, 2].map((n) => {
      const issues = problems(book, mode, n);
      fail(!issues.length, n + " семестр. " + issues[0]);
      return unzipSync(exportReport(book, mode, n));
    });
    const a = strFromU8(first[path]),
      b = strFromU8(second[path]);
    const split = a.lastIndexOf("<w:sectPr");
    const page = b.slice(b.indexOf("<w:body>") + 8, b.lastIndexOf("<w:sectPr"));
    // Start the second form on a fresh page without an extra printable paragraph.
    const next = page.replace("<w:pPr>", "<w:pPr><w:pageBreakBefore/>");
    first[path] = strToU8(a.slice(0, split) + next + a.slice(split));
    return Buffer.from(zipSync(first));
  }
  fail(
    ["term", "grades", "year"].includes(mode) && [1, 2].includes(term),
    "Выберите вид отчёта и семестр.",
  );
  const issues = problems(book, mode, term);
  fail(!issues.length, issues[0]);
  const key = mode === "term" ? (term === 1 ? "first" : "second") : mode;
  const files = unzipSync(Buffer.from(forms[key], "base64"));
  const tables = reportTables(book, mode, term);
  const info = {
    year: fullYear(book.year),
    teacher: book.teacher,
    secretary: book.secretary,
    term: term === 1 ? "1" : "II",
    annual: display(annualTotal(book.hours)) || "_____________",
  };
  const path = "word/document.xml";
  // Substitute in the trusted blank once. Text entered by the teacher is never parsed as markup or a template.
  const xml = strFromU8(files[path]).replace(
    /\{([a-z]+)\}|<!--repeat(\d)(\d)-->([\s\S]*?)<!--end\2\3-->/gu,
    (_, field, idx, total, pattern) => {
      if (field) return escapeXml(info[field]);
      const table = tables[idx],
        lines = total === "1" ? [table.footer] : table.rows;
      return lines
        .map((row) =>
          pattern.replace(/\{(\d+)\}/gu, (_, col) => escapeXml(row[col])),
        )
        .join("");
    },
  );
  files[path] = strToU8(printWordTables(xml, mode));
  return Buffer.from(zipSync(files));
}
export function registerReports(app, { api, auth, wrap, send, store }) {
  const route = api + "/teacher-reports";
  const respond = (res, v) =>
    send(res.set("Cache-Control", "private, no-store"), v);
  // The original record has no suffix. A department never changes its key on rename.
  const key = (req, year) => {
    const slot = req.query.book;
    check(slot === undefined || (typeof slot === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(slot)));
    return kind + ":" + req.user.id + ":" + year + (slot ? ":" + slot : "");
  };
  const read = (req, year) => {
    const book = store.get(kind, key(req, year));
    if (!book) return null;
    return {
      ...book,
      title: book.title ?? "",
      hours: book.hours.map((row) => withPlanTariff(year, row)),
    };
  };
  const queryYear = (req) => {
    const n = Number(req.params.year);
    check(Number.isInteger(n) && n >= 2000 && n <= 2100);
    return n;
  };
  app.get(
    route,
    auth,
    wrap((req, res) => {
      const books = store.list(kind, req.user.id);
      if (req.query.catalog === "1")
        return respond(res, books.map((b) => ({
          year: b.year, title: b.title ?? "", slot: b.id.split(":")[3] ?? "",
        })));
      respond(res, [...new Set(books.map((b) => b.year))]);
    }),
  );
  app.get(
    route + "/:year",
    auth,
    wrap((req, res) => {
      const year = queryYear(req);
      const existing = read(req, year);
      fail(existing || !req.query.book, "Отчёт не найден.", 404);
      const book = existing ?? {
        title: "",
        year,
        teacher: req.user.name || "",
        secretary: "В. О. Кутепова",
        revision: null,
        hours: [],
        grades: [],
      };
      const sources = [];
      for (const sheet of store.list("semester_sheet", req.user.id)) {
        if (Number(sheet.year.slice(0, 4)) !== year || !sheet.students.length)
          continue;
        sheet.subjects.forEach((title, i) => {
          const data = gradesLine(
            sheet.term,
            sheet.group,
            title,
            sheet.students.map((s) => ({ name: s.name, grade: s.marks[i] })),
          );
          sources.push({ title, label: sheet.label ? "Семестровая · " + sheet.label : "Семестровая", data });
        });
      }
      for (const sheet of store.list("grade_sheet", req.user.id)) {
        if (!sheet.date || sheet.type === "credit" || !sheet.rows.length)
          continue;
        const period = currentSemesterPeriod(
          new Date(sheet.date + "T12:00:00Z"),
        );
        if (Number(period.year.slice(0, 4)) !== year) continue;
        const title = sheet.subjects.filter(Boolean).join(", ").slice(0, 400);
        if (!title) continue;
        const term = Number(sheet.date.slice(5, 7)) === 1 ? 2 : period.term;
        sources.push({
          title,
          label: "Аттестация " + sheet.date,
          data: gradesLine(term, sheet.group, title, sheet.rows),
        });
      }
      respond(res, { book, sources });
    }),
  );
  app.put(
    route + "/:year",
    auth,
    wrap((req, res) => {
      const year = queryYear(req),
        value = validateReport(req.body);
      check(value.year === year);
      const saved = store.transaction(() => {
        const prev = read(req, year);
        fail(
          (prev?.revision ?? null) === req.body.revision,
          "Отчёт изменён в другой вкладке. Откройте свежую версию.",
          409,
        );
        // Older tabs do not send the optional title.
        if (prev?.title && req.body.title === undefined) value.title = prev.title;
        return store.put(kind, key(req, year), req.user.id, value);
      });
      respond(res, saved);
    }),
  );
  app.get(
    [route + "/:year/docx", route + "/:year/xlsx"],
    auth,
    wrap(async (req, res) => {
      const book = read(req, queryYear(req));
      fail(book, "Сначала сохраните отчёт.", 404);
      fail(
        String(book.revision) === req.query.revision,
        "Сохранённый отчёт изменился. Откройте его заново.",
        409,
      );
      const mode = req.query.mode, term = Number(req.query.term);
      const file = exportReport(book, mode, term);
      res.set("Cache-Control", "private, no-store");
      if (req.path.endsWith("/xlsx")) {
        const excel = await printTableWorkbook(file, mode, term);
        return res.attachment("report.xlsx").send(excel);
      }
      res
        .attachment("report.docx")
        .type(
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        .send(file);
    }),
  );
}
