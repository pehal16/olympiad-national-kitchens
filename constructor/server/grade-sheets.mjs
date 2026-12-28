import catalog from "../shared/grade-assessment-catalog.json" with { type: "json" };
import {
  MODULE_OUTCOMES,
  SHEET_TYPES,
  blankSheet,
  gradeOptions,
  moduleExamSubject,
} from "../shared/grade-sheet.mjs";
import { fail, id } from "./util.mjs";
import { hasFullStudentName } from "../shared/grade-roster.mjs";
import { registerGradeRosters } from "./grade-rosters.mjs";
import { previewImages } from "./grade-preview.mjs";
import { sheetDocx, sheetPdf } from "./grade-blank-render.mjs";
export { sheetDocx, sheetPdf } from "./grade-blank-render.mjs";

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
  const list = (value, max, maxLength = 240) => {
    fail(
      Array.isArray(value) && value.length > 0 && value.length <= max,
      "Проверьте дисциплины и преподавателей.",
    );
    return value.map((item) => clean(item, maxLength));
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
    const competency = row.competency ?? "";
    fail(
      MODULE_OUTCOMES.some(([key]) => key === competency),
      "Проверьте итог освоения модуля.",
    );
    return {
      name,
      grade: row.grade,
      ticket: clean(row.ticket, 24),
      ...(competency ? { competency } : {}),
    };
  });
  const parseDate = (value) => {
    const date = clean(value, 10);
    fail(
      !date ||
        (/^\d{4}-\d{2}-\d{2}$/u.test(date) &&
          !Number.isNaN(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date),
      "Проверьте дату аттестации.",
    );
    return date;
  };
  const date = parseDate(input.date);
  const secondDate = parseDate(input.secondDate ?? "");
  return {
    type: input.type,
    institution: clean(input.institution, 600),
    number: clean(input.number, 40),
    group: clean(input.group, 80),
    specialty: clean(input.specialty, 240),
    ...(input.manualSpecialty === true ? { manualSpecialty: true } : {}),
    subjects: list(input.subjects, 12, 400),
    teachers: list(input.teachers, 6),
    chair: clean(input.chair ?? "", 240),
    deputy: clean(input.deputy ?? "", 240),
    date,
    secondDate,
    initials: input.initials === true,
    rows,
    assessmentKey: clean(input.assessmentKey ?? "", 240),
  };
}
export function registerGradeSheets(app, { api, auth, wrap, send, store }) {
  const route = api + "/grade-sheets";
  registerGradeRosters(app, { route, auth, wrap, send, store });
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
          .map(
            ({
              id,
              revision,
              group,
              type,
              date,
              number,
              subjects,
              updatedAt,
            }) => ({
              id,
              revision,
              group,
              type,
              date,
              number,
              subject: subjects?.filter(Boolean).join(" / ") || "",
              updatedAt,
            }),
          ),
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
    route + "/catalog",
    auth,
    wrap((req, res) => send(res, catalog)),
  );
  app.post(
    route + "/preview",
    auth,
    wrap(async (req, res) => {
      const pdf = await sheetPdf(validateSheet(req.body));
      if (req.query.format === "images") {
        res.set("Cache-Control", "private, no-store");
        const pages = await previewImages(pdf, () => res.destroyed);
        if (pages && !res.destroyed) send(res, { pages });
        return;
      }
      res
        .type("application/pdf")
        .set("Cache-Control", "private, no-store")
        .send(pdf);
    }),
  );
  app.get(
    route + "/:id",
    auth,
    wrap((req, res) => send(res, owned(req.user, req.params.id))),
  );
  app.delete(
    route + "/:id",
    auth,
    wrap((req, res) => {
      store.transaction(() => {
        const current = owned(req.user, req.params.id);
        fail(
          req.body?.revision === current.revision,
          "Ведомость изменилась. Откройте её заново перед удалением.",
          409,
        );
        store.remove("grade_sheet", current.id);
      });
      send(res, { deleted: true });
    }),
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
      fail(req.query.revision === undefined || req.query.revision === String(sheet.revision),
        "Ведомость изменилась. Откройте её заново перед печатью.",409);
      fail(["pdf", "docx"].includes(format), "Выберите PDF или Word.");
      fail(sheet.rows.length, "Сначала добавьте список группы.");
      fail(
        !moduleExamSubject(sheet) ||
          sheet.rows.every(({ name }) => hasFullStudentName(name)),
        "Для протокола ПМ укажите полные ФИО студентов.",
      );
      const bytes =
        format === "docx" ? sheetDocx(sheet) : await sheetPdf(sheet);
      res
        .set({
          "Content-Type":
            format === "pdf"
              ? "application/pdf"
              : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": `attachment; filename="grade-sheet.${format}"`,
          "Cache-Control": "private, no-store",
        })
        .send(bytes);
    }),
  );
}
