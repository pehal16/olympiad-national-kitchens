import {
  expandRosterNames,
  groupKey,
  hasFullStudentName,
  rosterInitials,
} from "../shared/grade-roster.mjs";
import { fail } from "./util.mjs";

const kind = "grade_roster";
const college = "college";
const rosterId = (owner, group) => kind + ":" + owner + ":" + groupKey(group);

function forOwner(store, owner, group) {
  const key = groupKey(group);
  const alt = key === "ТИК26" ? "1-ТИК-26" : key === "1ТИК26" ? "ТИК-26" : "";
  return (
    store.get(kind, rosterId(owner, group)) ??
    (alt ? store.get(kind, rosterId(owner, alt)) : null)
  );
}

// One lookup for all new documents. Directory editing still addresses a real
// stored roster, never a synthetic union of subgroup records.
export function preferredGradeRoster(store, userId, group) {
  const direct =
    forOwner(store, college, group) ?? forOwner(store, userId, group);
  if (direct || groupKey(group) !== "1ПК24") return direct;
  const parts = ["1-ПК-24а", "1-ПК-24б"].map((label) =>
    preferredGradeRoster(store, userId, label),
  );
  if (!parts.every((p) => p?.names.length)) return null;
  return {
    group: "1-ПК-24",
    names: parts.flatMap((p) => p.names),
    fullNames: parts.flatMap((p) => p.fullNames ?? []),
    revision: null,
  };
}

export function availableRosterGroups(store, userId) {
  return [...store.list(kind, college), ...store.list(kind, userId)].map(
    (record) => record.group,
  );
}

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

function cleanNames(value, full = false) {
  fail(
    Array.isArray(value) && value.length <= 200,
    "До 200 студентов в группе.",
  );
  return value.map((entry) => {
    const name =
      typeof entry === "string" && entry.length <= 160
        ? entry.normalize("NFC").trim().replace(/\s+/gu, " ")
        : "";
    fail(
      full ? hasFullStudentName(name) : rosterInitials(name),
      full
        ? "В файле нужны полные ФИО студентов."
        : "Введите фамилию и инициалы каждого студента.",
    );
    return full ? name : rosterInitials(name);
  });
}

export function registerGradeRosters(app, { route, auth, wrap, send, store }) {
  const base = route + "/rosters";
  const privateResponse = (res, value) =>
    send(res.set("Cache-Control", "private, no-store"), value);
  const read = ({ group, names, revision, fullNames }, full = false) => ({
    group,
    names: full ? expandRosterNames(names, fullNames ?? []) : names,
    revision,
  });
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
      const owners = rosterScope(req);
      const saved =
        owners.length === 1
          ? forOwner(store, owners[0], group)
          : preferredGradeRoster(store, req.user.id, group);
      privateResponse(
        res,
        saved
          ? read(saved, req.query.format === "full")
          : { group, names: [], revision: null },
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
      const full = req.query.format === "full";
      const submitted = req.body.names.map((value) =>
        value.trim().normalize("NFC").replace(/\s+/gu, " "),
      );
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
          ...(full
            ? { fullNames: submitted.filter(hasFullStudentName) }
            : previous?.fullNames && {
                fullNames: expandRosterNames(names, previous.fullNames).filter(
                  hasFullStudentName,
                ),
              }),
        });
      });
      privateResponse(res, read(saved, full));
    }),
  );
  app.post(
    base + "/import",
    auth,
    wrap((req, res) => {
      const [owner] = rosterScope(req, true);
      const full = req.query.format === "full";
      if (full)
        fail(
          owner === college,
          "Полные ФИО загружаются в общий список колледжа.",
          403,
        );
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
        const names = cleanNames(entry?.names, full);
        fail(names.length, "В файле есть пустой список группы.");
        return { key, group, names };
      });
      const result = store.transaction(() => {
        let added = 0,
          existing = 0,
          students = 0,
          enriched = 0;
        for (const { key, group, names } of records) {
          const previous = store.get(kind, key);
          if (full) {
            const shortNames = previous?.names ?? names.map(rosterInitials);
            const expanded = expandRosterNames(shortNames, names);
            const fullNames = expandRosterNames(
              expanded,
              previous?.fullNames ?? [],
            ).filter(hasFullStudentName);
            if (
              !previous ||
              JSON.stringify(fullNames) !==
                JSON.stringify(previous.fullNames ?? [])
            ) {
              store.put(kind, key, owner, {
                group: previous?.group ?? group,
                names: shortNames,
                fullNames,
              });
              if (previous) enriched++;
              else added++;
            } else existing++;
            students += fullNames.length;
          } else if (previous) {
            existing++;
          } else {
            store.put(kind, key, owner, { group, names });
            added++;
            students += names.length;
          }
        }
        return { added, existing, students, ...(full && { enriched }) };
      });
      privateResponse(res, result);
    }),
  );
}
