import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import form from "./scholarship-form.json" with { type: "json" };
import { printWordTables } from "./word-print.mjs";
import { printTableWorkbook } from "./print-table-workbook.mjs";
import {
  expandRosterNames,
  rosterNameKey,
  rosterInitials,
  hasFullStudentName,
} from "../shared/grade-roster.mjs";
import { semesterYear, semesterCourse } from "../shared/semester-sheet.mjs";
import {
  programType,
  nextPeriod,
  newStudent,
  result,
} from "../shared/scholarships.mjs";
import { id, fail } from "./util.mjs";
import {
  semesterTemplate,
  semesterTemplateOptions,
} from "./semester-template.mjs";
import { preferredGradeRoster } from "./grade-rosters.mjs";
import { canonicalGroup } from "./semester-transfer.mjs";

import { registerScholarshipAccess } from "./scholarship-access.mjs";
const kind = "scholarship_sheet";
function text(value, max, required = false) {
  fail(
    typeof value === "string" &&
      value.length <= max &&
      !/\p{Cc}/u.test(value) &&
      (!required || value.trim()),
    "Проверьте заполнение полей и длину текста.",
  );
  return value.trim();
}
function validate(body) {
  const group = text(body?.group, 80, true),
    year = semesterYear(body.year);
  fail(
    year &&
      [1, 2].includes(body.term) &&
      ["", "profession", "specialty"].includes(body.program) &&
      /^[1-6]?$/u.test(text(body.course, 1)),
    "Проверьте период и вид программы.",
  );
  fail(
    Number.isInteger(body.expected) &&
      body.expected >= 0 &&
      body.expected <= 60,
    "Проверьте количество предметов.",
  );
  fail(
    Array.isArray(body.students) && body.students.length <= 200,
    "В одной ведомости допускается до 200 студентов.",
  );
  const students = body.students.map((row) => {
    fail(
      row &&
        ["", "+", "-", "auto"].includes(row.academic) &&
        ["", "+", "-"].includes(row.orphan) &&
        ["", "+", "-"].includes(row.disability) &&
        typeof row.autoNote === "boolean",
      "Проверьте отметки в ведомости.",
    );
    return {
      name: text(row.name, 160, true),
      marks: text(row.marks, 1500),
      academic: row.academic,
      orphan: row.orphan,
      disability: row.disability,
      note: text(row.note, 200),
      autoNote: row.autoNote,
    };
  });
  return {
    group,
    year,
    term: body.term,
    course: body.course,
    program: body.program,
    expected: body.expected,
    curator: text(body.curator, 160),
    source: text(body.source, 150),
    students,
  };
}
const xml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function scholarshipDocx(sheet, { formOnly = false } = {}) {
  const parts = unzipSync(Buffer.from(form.template, "base64"));
  const key = "word/document.xml",
    doc = strFromU8(parts[key]);
  const start = doc.lastIndexOf("<w:tr>"),
    end = doc.indexOf("</w:tr>", start) + 7;
  const lines = sheet.students.reduce(
    (n, r) =>
      n +
      Math.max(
        1,
        Math.ceil(r.name.length / 34),
        Math.ceil(result(sheet, r).note.length / 21),
      ),
    0,
  );
  // If a second register page is unavoidable, return to the normal font.
  const compact = lines >= 24 && lines <= 36;
  let row = doc.slice(start, end);
  if (compact) {
    // Keep space for the signature without changing the six column widths.
    const height =
      lines <= 27 ? 262 : lines <= 30 ? 238 : lines <= 33 ? 218 : 208;
    const font = lines <= 27 ? 24 : lines <= 30 ? 22 : 20;
    row = row
      .replaceAll(
        "<w:pPr>",
        '<w:pPr><w:spacing w:line="' + height + '" w:lineRule="exact"/>',
      )
      .replaceAll('<w:sz w:val="24"/>', '<w:sz w:val="' + font + '"/>');
  }
  const rows = sheet.students.map((r, i) => {
    const v = result(sheet, r),
      cells = [i + 1, r.name, v.academic, r.orphan, r.disability, v.note];
    return row.replace(/\{\{(\d)\}\}/gu, (_, n) => xml(cells[n]));
  });
  const data = {
    ...sheet,
    year: sheet.year.slice(0, 4) + "-" + (Number(sheet.year.slice(0, 4)) + 1),
    curator: sheet.curator || "______________________",
  };
  const fill = (s) =>
    s.replace(/\{\{(term|year|curator|group)\}\}/gu, (_, name) =>
      xml(data[name]),
    );
  const page =
    fill(doc.slice(0, start)) +
      rows.join("") +
      fill(
        compact
          ? doc
              .slice(end)
              .replace(
                /<\/w:tbl><w:p>.*?<\/w:p><w:p><w:pPr>/u,
                '</w:tbl><w:p><w:pPr><w:spacing w:before="100"/>',
              )
          : doc.slice(end),
      );
  parts[key] = strToU8(printWordTables(page, "scholarship", { formOnly, compact }));
  return Buffer.from(zipSync(parts));
}

// Never copy marks by row position. Ambiguous initials require manual review.
async function sendForm(req, res, sheet) {
  const excel = req.path.endsWith("/xlsx");
  const file = scholarshipDocx(sheet, {
    formOnly: excel || req.query.formOnly === "1",
  });
  if (excel) {
    const bytes = await printTableWorkbook(file, "scholarship");
    return res.attachment("scholarship.xlsx").send(bytes);
  }
  return res.attachment("scholarship.docx").send(file);
}

export function combineRoster(names, students) {
  const key = (name) => rosterNameKey(rosterInitials(name));
  const unique = (list) => {
    const map = new Map();
    for (const name of list) {
      const k = key(name);
      if (k) map.set(k, map.has(k) ? null : name);
    }
    return map;
  };
  const a = unique(names),
    b = unique(students.map((s) => s.name));
  const matched = new Set();
  const rows = (names.length ? names : students.map((s) => s.name)).map(
    (name) => {
      const k = key(name),
        row = newStudent(name);
      const s = students.find((r) => r.name === b.get(k));
      if (!s || (names.length && !a.get(k))) return row;
      if (
        hasFullStudentName(name) &&
        hasFullStudentName(s.name) &&
        rosterNameKey(name) !== rosterNameKey(s.name)
      )
        return row;
      if (hasFullStudentName(s.name)) row.name = s.name;
      row.marks = s.marks.join(" ");
      matched.add(s);
      return row;
    },
  );
  return {
    students: rows,
    unmatched: students
      .filter((s) => !matched.has(s))
      .map((s) => ({ name: s.name, marks: s.marks.join(" ") })),
  };
}

export function registerScholarships(
  app,
  { api, auth, wrap, send, store, published },
) {
  const path = api + "/scholarships";
  app.use(path, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  const take = (req, key = req.params.key) => {
    const s = store.get(kind, key);
    fail(s && s.owner === req.user.id, "Список не найден.", 404);
    return s;
  };
  app.get(
    path,
    auth,
    wrap((req, res) => {
      const options = semesterTemplateOptions(store, req.user.id);
      const sheets = store
        .list(kind, req.user.id)
        .map(({ id, group, term, year, students, revision }) => ({
          id,
          group,
          term,
          year,
          count: students.length,
          revision,
        }));
      send(res, { ...options, sheets });
    }),
  );
  app.get(
    path + "/prepare",
    auth,
    wrap((req, res) => {
      const group = text(req.query.group, 80, true);
      const same = (s) => canonicalGroup(s.group) === canonicalGroup(group);
      const options = semesterTemplateOptions(store, req.user.id);
      const { draft } = semesterTemplate(
        store,
        req.user.id,
        group,
        options.term,
      );
      const sources = published(req.user, "semester", same);
      const requested = req.query.source;
      const current = sources.filter(
        (s) => s.year === options.year && s.term === options.term,
      );
      const selected = requested
        ? sources.find((s) => s.id === requested)
        : current.length === 1
          ? current[0]
          : undefined;
      fail(
        !requested || requested === "manual" || selected,
        "Готовая ведомость недоступна. Обновите список.",
        404,
      );
      const roster = preferredGradeRoster(store, req.user.id, group);
      const names = expandRosterNames(
        draft.students.map((s) => s.name),
        roster?.fullNames ?? [],
      );
      const { students, unmatched } = combineRoster(
        names,
        selected?.students ?? [],
      );
      const { term, year } = nextPeriod(
        selected?.year ?? options.year,
        selected?.term ?? options.term,
      );
      const sheet = {
        group: draft.group,
        year,
        term,
        program: programType(group, draft.specialty || selected?.specialty),
        course: semesterCourse(draft.group, year),
        curator: selected?.curator ?? "",
        source: selected
          ? selected.year + " · " + selected.term + " семестр"
          : "",
        expected: selected?.subjects.length ?? 0,
        students,
      };
      if (selected) store.audit(req.user.id, "scholarship.import", selected.id);
      send(res, {
        sheet,
        unmatched,
        selected: selected?.id || "manual",
        sources: sources.map(({ id, label, year, term, curator }) => ({
          id,
          label,
          year,
          term,
          curator,
        })),
      });
    }),
  );
  registerScholarshipAccess(app, {
    path,
    auth,
    wrap,
    send,
    store,
    kind,
    take,
    validate,
    sendForm,
  });
  app.get(
    path + "/:key",
    auth,
    wrap((req, res) => send(res, take(req))),
  );
  app.post(
    path,
    auth,
    wrap((req, res) => {
      const data = validate(req.body);
      const saved = store.transaction(() => {
        const current = req.body.id
          ? take(req, text(req.body.id, 100, true))
          : null;
        fail(
          !current || current.revision === req.body.revision,
          "Список изменён в другом окне. Откройте свежую версию.",
          409,
        );
        return store.put(kind, current?.id ?? id("stipend"), req.user.id, data);
      });
      send(res, saved);
    }),
  );
  app.delete(
    path + "/:key",
    auth,
    wrap((req, res) => {
      store.transaction(() => {
        const sheet = take(req);
        fail(sheet.revision === req.body?.revision, "Обновите список.", 409);
        store.remove(kind, sheet.id);
      });
      send(res, { deleted: true });
    }),
  );
  app.post(
    [path + "/word", path + "/xlsx"],
    auth,
    wrap((req, res) => {
      const sheet = validate(req.body);
      fail(sheet.students.length, "Добавьте студентов.");
      return sendForm(req, res, sheet);
    }),
  );
}
