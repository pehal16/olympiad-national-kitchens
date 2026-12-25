import { fail } from "./util.mjs";
import { canonicalGroup } from "./semester-transfer.mjs";
import { semesterYear } from "../shared/semester-sheet.mjs";
import { semesterTemplateOptions } from "./semester-template.mjs";
import { result } from "../shared/scholarships.mjs";

const grant = "scholarship_reader";
const key = (teacher, year, group) =>
  [grant, teacher, year, canonicalGroup(group)].join(":");
function ready(sheet) {
  return (
    sheet.curator.trim() &&
    sheet.students.length &&
    sheet.students.every(
      (r) =>
        r.name.trim() &&
        (r.academic !== "auto" ||
          result(sheet, r).academic ||
          r.orphan === "+" ||
          r.disability === "+" ||
          result(sheet, r).note.trim()),
    )
  );
}

// These grants never confer curator or edit privileges. Check at each read,
// including the Word request. No marks are sent to readers.
export function registerScholarshipAccess(
  app,
  { path, auth, wrap, send, store, kind, take, validate, scholarshipDocx },
) {
  const access = path + "/access",
    shared = path + "/shared";
  const owner = (req) =>
    fail(req.user.role === "owner", "Только владелец управляет доступом.", 403);
  const published = () =>
    store.db
      .prepare(
        "SELECT id FROM objects WHERE kind=? AND json_extract(data,'$.published')=1 ORDER BY updated DESC",
      )
      .all(kind)
      .map(({ id }) => store.get(kind, id));
  const groupsFor = (req) => [
    ...new Set([
      ...semesterTemplateOptions(store, req.user.id).groups,
      ...published().map((s) => s.group),
    ]),
  ];
  const canRead = (user, s) =>
    !!s?.published &&
    !!store.user(s.owner)?.active &&
    (user.role === "owner" ||
      s.owner === user.id ||
      store.get(grant, key(user.id, s.year, s.group))?.enabled === true);
  const summary = (s) => ({
    id: s.id,
    group: s.group,
    term: s.term,
    year: s.year,
    curator: s.curator,
    count: s.students.length,
    revision: s.revision,
  });
  app.get(
    access,
    auth,
    wrap((req, res) => {
      owner(req);
      const teachers = store.db
        .prepare(
          "SELECT id,name,login,active FROM users WHERE role='teacher' ORDER BY name",
        )
        .all();
      const grants = store.list(grant, "college").filter((r) => r.enabled);
      send(res, {
        teachers,
        groups: groupsFor(req),
        grants,
        year: semesterTemplateOptions(store, req.user.id).year,
      });
    }),
  );
  app.put(
    access,
    auth,
    wrap((req, res) => {
      owner(req);
      const { userId, year, group, enabled, revision } = req.body ?? {};
      fail(
        typeof group === "string" &&
          group.length <= 80 &&
          canonicalGroup(group) &&
          typeof userId === "string" &&
          userId.length <= 100 &&
          typeof year === "string" &&
          year &&
          year === semesterYear(year) &&
          typeof enabled === "boolean",
        "Укажите преподавателя, группу и учебный год.",
      );
      const teacher = store.user(userId);
      fail(
        teacher?.id === userId &&
          teacher.role === "teacher" &&
          (!enabled || teacher.active),
        "Выберите действующий кабинет преподавателя.",
      );
      const id = key(userId, year, group);
      store.transaction(() => {
        const old = store.get(grant, id);
        fail(
          enabled ? !old?.enabled : old?.enabled && revision === old.revision,
          "Доступ уже изменён. Обновите список.",
          409,
        );
        if (enabled)
          fail(groupsFor(req).includes(group), "Выберите группу из списка.");
        store.put(grant, id, "college", { userId, year, group, enabled });
        store.audit(
          req.user.id,
          enabled ? "scholarship.granted" : "scholarship.revoked",
          id,
        );
      });
      send(res, { enabled });
    }),
  );
  app.put(
    path + "/:key/publication",
    auth,
    wrap((req, res) => {
      const { published: publish, revision } = req.body ?? {};
      const saved = store.transaction(() => {
        const s = take(req);
        fail(
          typeof publish === "boolean" && s.revision === revision,
          "Список изменён. Откройте его заново.",
          409,
        );
        const data = validate(s);
        if (publish)
          fail(
            ready(data),
            "Укажите куратора и проверьте все строки. Если стипендия не положена, выберите «−» или «Пусто» вручную.",
          );
        const saved = store.put(kind, s.id, s.owner, {
          ...data,
          published: publish,
        });
        store.audit(
          req.user.id,
          publish ? "scholarship.published" : "scholarship.withdrawn",
          s.id,
        );
        return saved;
      });
      send(res, saved);
    }),
  );
  app.get(
    shared,
    auth,
    wrap((req, res) => {
      send(
        res,
        published()
          .filter((s) => canRead(req.user, s))
          .map(summary),
      );
    }),
  );
  const readable = (req) => {
    const sheet = store.get(kind, req.params.key);
    fail(canRead(req.user, sheet), "Готовый список недоступен.", 404);
    fail(
      String(sheet.revision) === req.query.revision,
      "Бланк изменился. Обновите список.",
      409,
    );
    return sheet;
  };
  app.get(
    shared + "/:key",
    auth,
    wrap((req, res) => {
      const sheet = readable(req);
      store.audit(req.user.id, "scholarship.viewed", sheet.id);
      send(res, {
        ...summary(sheet),
        students: sheet.students.map((r) => {
          const { academic, note } = result(sheet, r);
          return {
            name: r.name,
            academic,
            note,
            orphan: r.orphan,
            disability: r.disability,
          };
        }),
      });
    }),
  );
  app.get(
    shared + "/:key/word",
    auth,
    wrap((req, res) => {
      const sheet = readable(req);
      store.audit(req.user.id, "scholarship.downloaded", sheet.id);
      res.attachment("scholarship.docx").send(scholarshipDocx(sheet));
    }),
  );
}
