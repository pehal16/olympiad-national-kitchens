import { semesterCaptions } from "../shared/semester-columns.mjs";
import { groupRegister } from "./group-register.mjs";
import { fail } from "./util.mjs";
import { registerScholarships } from "./scholarships.mjs";
import { missingForPublication } from "../shared/sheet-completion.mjs";
import { rosterInitials } from "../shared/grade-roster.mjs";
import {
  gradeLabel,
  SHEET_TYPES,
  MODULE_OUTCOMES,
  moduleExamSubject,
} from "../shared/grade-sheet.mjs";
import { semesterTemplateOptions } from "./semester-template.mjs";
import { validateSemesterSheet } from "./semester-sheets.mjs";
import {
  canonicalGroup,
  period,
  semesterTransfer,
} from "./semester-transfer.mjs";
import { semesterLabel, semesterMarkLabel, semesterYear } from "../shared/semester-sheet.mjs";

const kinds = new Map([
  ["grade", "grade_sheet"],
  ["semester", "semester_sheet"],
]);
const label = (kind, s) =>
  kind === "semester"
    ? semesterLabel(s)
    : SHEET_TYPES.find(([key]) => key === s.type)[1];
const summary = (kind, s) => ({
  id: s.id,
  kind,
  group: s.group,
  title: label(kind, s),
  date: kind === "semester" ? s.year : s.date,
  teacher: kind === "semester" ? s.curator : s.teachers.join(", "),
  subject: kind === "grade" ? s.subjects.join(" / ") : "",
});
function preview(kind, s) {
  const semester = kind === "semester";
  const module = !semester && moduleExamSubject(s);
  const tickets =
    !semester && !module && ["exam", "complex-exam"].includes(s.type);
  const columns = semester
    ? [...semesterCaptions(s), "Уваж. (ч)", "Неуваж. (ч)"]
    : [
        ...(tickets ? ["Билет"] : []),
        "Результат",
        ...(module ? ["Освоение"] : []),
      ];
  const rows = (semester ? s.students : s.rows).map((row, i) => [
    rosterInitials(row.name) || "Студент № " + (i + 1),
    ...(semester
      ? [...row.marks.map(semesterMarkLabel), row.excused, row.unexcused]
      : [
          ...(tickets ? [row.ticket] : []),
          gradeLabel(row.grade),
          ...(module
            ? [MODULE_OUTCOMES.find(([k]) => k === row.competency)?.[1] || "—"]
            : []),
        ]),
  ]);
  return { ...summary(kind, s), specialty: s.specialty, columns, rows };
}
export function registerSharedSheets(app, { api, auth, wrap, send, store }) {
  const route = api + "/shared-sheets";
  app.use(route, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  const assignmentKind = "curator_assignment";
  const assignmentKey = (group, year) =>
    assignmentKind + ":" + year + ":" + canonicalGroup(group);
  const authorized = (user, s, year) =>
    s.owner === user.id ||
    store.get(assignmentKind, assignmentKey(s.group, year))?.userId === user.id;
  // The owner can inspect submitted results without becoming a curator.
  // Import, modification and private export retain their original checks.
  const canRead = (user, sheet, year) =>
    user.role === "owner" || authorized(user, sheet, year);
  const complete = (kind, s) =>
    s?.published === true &&
    !missingForPublication(kind, s).length &&
    store.db.prepare("SELECT active FROM users WHERE id=?").get(s.owner)
      ?.active === 1;

  const visible = (user, kind, s) =>
    complete(kind, s) && canRead(user, s, period(kind, s).year);

  const admin = (req) =>
    fail(
      req.user.role === "owner",
      "Назначать кураторов может только владелец.",
      403,
    );
  app.get(
    route + "/curators",
    auth,
    wrap((req, res) => {
      admin(req);
      const { groups, year } = semesterTemplateOptions(store, req.user.id);
      const users = store.db
        .prepare("SELECT id,name,login FROM users WHERE active=1 ORDER BY name")
        .all();
      send(res, {
        groups,
        year,
        users,
        assignments: store
          .list(assignmentKind, "college")
          .filter((s) => s.userId),
      });
    }),
  );
  app.put(
    route + "/curators",
    auth,
    wrap((req, res) => {
      admin(req);
      const { group, year, userId, revision } = req.body || {};
      fail(
        typeof group === "string" &&
          group.length <= 80 &&
          /^[\p{L}\p{M}\d №./–—−-]+$/u.test(group) &&
          canonicalGroup(group) &&
          year &&
          semesterYear(year) === year,
        "Проверьте группу и учебный год.",
      );
      const key = assignmentKey(group, year);
      store.transaction(() => {
        const prior = store.get(assignmentKind, key);
        fail(
          revision === (prior?.userId ? prior.revision : null),
          "Назначение изменилось. Обновите список.",
          409,
        );
        fail(
          typeof userId === "string" &&
            (userId
              ? store.db
                  .prepare("SELECT id FROM users WHERE id=? AND active=1")
                  .get(userId)
              : prior?.userId),
          "Выберите действующий аккаунт куратора.",
        );
        store.put(assignmentKind, key, "college", {
          group: group.trim(),
          year,
          userId,
        });
        store.audit(
          req.user.id,
          userId ? "curator.assigned" : "curator.removed",
          key,
          { userId, previous: prior?.userId },
        );
      });
      send(res, { saved: true });
    }),
  );

  registerScholarships(app, { api, auth, wrap, send, store, published });
  function completed(kind) {
    const records = store.db
      .prepare(
        "SELECT id FROM objects WHERE kind=? AND json_extract(data,'$.published')=1 ORDER BY updated DESC",
      )
      .all(kinds.get(kind));
    return records
      .map(({ id }) => store.get(kinds.get(kind), id))
      .filter((s) => complete(kind, s));
  }
  function published(user, kind, accept = () => true) {
    return completed(kind).filter(
      (s) => accept(s) && authorized(user, s, period(kind, s).year),
    );
  }
  app.get(
    route + "/register",
    auth,
    wrap((req, res) => {
      send(
        res,
        groupRegister(store, req.user, req.query, completed, canRead, summary),
      );
    }),
  );
  app.post(
    route + "/transfer",
    auth,
    wrap((req, res) => {
      const { id, revision, selection, apply = false } = req.body || {};
      fail(
        typeof id === "string" && typeof apply === "boolean",
        "Выберите семестровую ведомость.",
      );
      const result = store.transaction(() => {
        const target = store.get("semester_sheet", id);
        fail(
          target?.owner === req.user.id,
          "Семестровая ведомость недоступна.",
          404,
        );
        fail(
          target.revision === revision,
          "Семестровая ведомость изменилась. Откройте её заново.",
          409,
        );
        fail(
          target.group &&
            target.year &&
            target.students.length &&
            target.subjects.length,
          "Укажите группу, учебный год, студентов и дисциплины.",
        );
        const all = published(req.user, "grade", (s) => {
          const { year, term } = period("grade", s);
          return (
            canonicalGroup(s.group) === canonicalGroup(target.group) &&
            year === target.year &&
            term === target.term
          );
        });
        fail(
          !apply || Array.isArray(selection),
          "Сначала проверьте результаты переноса.",
        );
        let chosen = all;
        if (selection !== undefined) {
          fail(
            Array.isArray(selection) && selection.length <= all.length,
            "Доступные ведомости изменились. Обновите подбор.",
            409,
          );
          const byId = new Map(all.map((s) => [s.id, s]));
          chosen = selection.map((item) => {
            const record = byId.get(item?.id);
            fail(
              record && record.revision === item.revision,
              "Источник изменился или больше недоступен. Обновите подбор.",
              409,
            );
            byId.delete(record.id);
            return record;
          });
        }
        const { students, review } = semesterTransfer(target, chosen);
        const sources = all.map((s) => ({
          ...summary("grade", s),
          revision: s.revision,
        }));
        if (!apply) {
          store.audit(req.user.id, "semester.transfer.preview", id, {
            count: chosen.length,
          });
          return { sources, review };
        }
        fail(review.changes.length, "Нет новых оценок для переноса.");
        const data = validateSemesterSheet({ ...target, students });
        const saved = store.put(
          "semester_sheet",
          id,
          req.user.id,
          data,
          "",
          revision,
        );
        store.audit(req.user.id, "semester.transferred", id, {
          sources: selection.map(({ id, revision }) => ({ id, revision })),
          count: review.changes.length,
        });
        return { saved, review };
      });
      send(res, result);
    }),
  );

  const get = (req) => {
    const type = kinds.get(req.params.kind);
    return type && store.get(type, req.params.id);
  };
  app.get(
    route,
    auth,
    wrap((req, res) => {
      const result = [...kinds.keys()].flatMap((kind) =>
        completed(kind)
          .filter((s) => canRead(req.user, s, period(kind, s).year))
          .map((s) => summary(kind, s)),
      );
      send(res, result);
    }),
  );
  app.get(
    route + "/:kind/:id",
    auth,
    wrap((req, res) => {
      const sheet = get(req);
      fail(
        visible(req.user, req.params.kind, sheet),
        "Ведомость недоступна.",
        404,
      );
      store.audit(req.user.id, "sheet.viewed", sheet.id);
      send(res, preview(req.params.kind, sheet));
    }),
  );
  app.put(
    route + "/:kind/:id",
    auth,
    wrap((req, res) => {
      const { kind } = req.params;
      const saved = store.transaction(() => {
        const sheet = get(req);
        fail(
          sheet && sheet.owner === req.user.id,
          "Ведомость не найдена.",
          404,
        );
        const { published, revision } = req.body || {};
        fail(typeof published === "boolean", "Выберите режим доступа.");
        fail(
          revision === sheet.revision,
          "Откройте актуальную ведомость.",
          409,
        );
        if (published) {
          const missing = missingForPublication(kind, sheet);
          fail(!missing.length, "Заполните поля — " + missing.join(", ") + ".");
        }
        const { id, owner, updatedAt, revision: old, ...data } = sheet;
        store.audit(
          owner,
          published ? "sheet.published" : "sheet.withdrawn",
          id,
        );
        return store.put(
          kinds.get(kind),
          id,
          owner,
          { ...data, published },
          "",
          old,
        );
      });
      send(res, saved);
    }),
  );
}
