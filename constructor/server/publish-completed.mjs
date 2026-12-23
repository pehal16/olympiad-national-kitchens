import { DatabaseSync } from "node:sqlite";
import { Store } from "./store.mjs";
import { missingForPublication } from "../shared/sheet-completion.mjs";
import { canonicalGroup, period } from "./semester-transfer.mjs";
import { semesterTemplateOptions } from "./semester-template.mjs";
import { fail } from "./util.mjs";

// Local maintenance only. Use the pre-release backup as an immutable selection
// boundary so that edits made while the new version starts cannot be published.
export function publishCompleted(root, backup, year, term) {
  const snapshot = new DatabaseSync(backup, { readOnly: true });
  const store = new Store(root);
  try {
    const owner = store.db
      .prepare("SELECT id FROM users WHERE role='owner' AND active=1")
      .get();
    fail(
      owner &&
        snapshot.prepare("SELECT value FROM meta WHERE key='instanceId'").get()
          ?.value === store.meta("instanceId"),
      "Проверьте резервную копию кабинета.",
    );
    const groups = new Set(
      semesterTemplateOptions(store, owner.id).groups.map(canonicalGroup),
    );
    const stats = {
      grade: 0,
      semester: 0,
      already: 0,
      incomplete: 0,
      withdrawn: 0,
      unknown: 0,
      changed: 0,
      groups: 0,
      missing: {},
    };
    const affected = new Set();
    const candidates = snapshot
      .prepare(
        "SELECT o.id,o.kind,o.revision,o.updated FROM objects o JOIN users u ON o.owner=u.id WHERE u.active=1 AND o.kind IN ('grade_sheet','semester_sheet')",
      )
      .all();
    return store.transaction(() => {
      const active = store.db.prepare(
        "SELECT 1 FROM users WHERE id=? AND active=1",
      );
      const previous = store.db.prepare(
        "SELECT 1 FROM audit WHERE entity=? AND action='sheet.withdrawn' LIMIT 1",
      );
      for (const candidate of candidates) {
        const sheet = store.get(candidate.kind, candidate.id);
        if (
          !sheet ||
          candidate.revision !== sheet.revision ||
          candidate.updated !== sheet.updatedAt ||
          !active.get(sheet.owner)
        ) {
          stats.changed++;
          continue;
        }
        const kind = candidate.kind === "grade_sheet" ? "grade" : "semester";
        if (kind === "grade" && !sheet.date) continue;
        const when = period(kind, sheet);
        if (when.year !== year || when.term !== term) continue;
        if (sheet.published === true) {
          stats.already++;
          continue;
        }
        if (sheet.published === false || previous.get(sheet.id)) {
          stats.withdrawn++;
          continue;
        }
        if (!groups.has(canonicalGroup(sheet.group))) {
          stats.unknown++;
          continue;
        }
        const missing = missingForPublication(kind, sheet);
        if (missing.length) {
          stats.incomplete++;
          for (const label of missing)
            stats.missing[label] = (stats.missing[label] || 0) + 1;
          continue;
        }
        const { id, owner: author, updatedAt, revision, ...data } = sheet;
        store.put(
          candidate.kind,
          id,
          author,
          { ...data, published: true },
          "",
          revision,
        );
        store.audit(owner.id, "sheet.published_by_owner", id, { year, term });
        const result = store.get(candidate.kind, id);
        fail(
          result.published &&
            result.revision === revision + 1 &&
            result.owner === author &&
            !missingForPublication(kind, result).length,
          "Не удалось проверить публикацию.",
        );
        affected.add(canonicalGroup(sheet.group));
        stats[kind]++;
      }
      stats.groups = affected.size;
      return stats;
    });
  } finally {
    store.close();
    snapshot.close();
  }
}
