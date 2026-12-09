import { groupKey, rosterInitials } from "../shared/grade-roster.mjs";
import { fail } from "./util.mjs";

const kind = "grade_roster";
const college = "college";
const rosterId = (owner, group) => kind + ":" + owner + ":" + groupKey(group);

function cleanGroup(value) {
  fail(
    typeof value === "string" &&
      value.length <= 80 &&
      /^[\p{L}\p{M}\d №./–—−-]+$/u.test(value.trim()) &&
      !!groupKey(value),
    "Укажите обозначение группы.",
  );
  return value.trim();
}

function cleanNames(value) {
  fail(
    Array.isArray(value) && value.length <= 200,
    "До 200 студентов в группе.",
  );
  return value.map((entry) => {
    const name =
      typeof entry === "string" && entry.length <= 160 && rosterInitials(entry);
    fail(name, "Введите фамилию и инициалы каждого студента.");
    return name;
  });
}

export function registerGradeRosters(app, { route, auth, wrap, send, store }) {
  const base = route + "/rosters";
  const privateResponse = (res, value) =>
    send(res.set("Cache-Control", "private, no-store"), value);
  const read = ({ group, names, revision }) => ({ group, names, revision });
  function rosterScope(req, write = false) {
    const scope = req.query.scope;
    fail(
      scope === undefined || scope === "personal" || scope === "college",
      "Выберите справочник списков групп.",
    );
    if (write && scope === "college")
      fail(
        req.user.role === "owner",
        "Общим списком управляет владелец кабинета.",
        403,
      );
    if (scope === "college") return [college];
    if (scope === "personal" || write) return [req.user.id];
    return [college, req.user.id];
  }
  app.get(
    base,
    auth,
    wrap((req, res) => {
      const groups = new Map();
      for (const owner of rosterScope(req)) {
        for (const { group, names } of store.list(kind, owner)) {
          const key = groupKey(group);
          if (!groups.has(key)) groups.set(key, { group, count: names.length });
        }
      }
      privateResponse(res, [...groups.values()]);
    }),
  );
  app.get(
    base + "/group",
    auth,
    wrap((req, res) => {
      const group = cleanGroup(req.query.group);
      const saved = rosterScope(req)
        .map((owner) => store.get(kind, rosterId(owner, group)))
        .find(Boolean);
      privateResponse(
        res,
        saved ? read(saved) : { group, names: [], revision: null },
      );
    }),
  );
  app.put(
    base + "/group",
    auth,
    wrap((req, res) => {
      const [owner] = rosterScope(req, true);
      const group = cleanGroup(req.body?.group);
      const names = cleanNames(req.body?.names);
      const key = rosterId(owner, group);
      const saved = store.transaction(() => {
        const previous = store.get(kind, key);
        fail(
          req.body.revision === (previous?.revision ?? null),
          "Состав группы изменился в другой вкладке. Откройте актуальный список.",
          409,
        );
        return store.put(kind, key, owner, {
          group: previous?.group ?? group,
          names,
        });
      });
      privateResponse(res, read(saved));
    }),
  );
  app.post(
    base + "/import",
    auth,
    wrap((req, res) => {
      const [owner] = rosterScope(req, true);
      const groups = req.body?.groups;
      fail(
        Array.isArray(groups) && groups.length > 0 && groups.length <= 150,
        "В файле должно быть от 1 до 150 списков групп.",
      );
      const keys = new Set();
      const records = groups.map((entry) => {
        const group = cleanGroup(entry?.group);
        const key = rosterId(owner, group);
        fail(!keys.has(key), "В файле есть повторяющиеся обозначения групп.");
        keys.add(key);
        const names = cleanNames(entry?.names);
        fail(names.length, "В файле есть пустой список группы.");
        return { key, group, names };
      });
      const result = store.transaction(() => {
        let added = 0,
          existing = 0,
          students = 0;
        for (const { key, group, names } of records) {
          if (store.get(kind, key)) {
            existing++;
          } else {
            store.put(kind, key, owner, { group, names });
            added++;
            students += names.length;
          }
        }
        return { added, existing, students };
      });
      privateResponse(res, result);
    }),
  );
}
