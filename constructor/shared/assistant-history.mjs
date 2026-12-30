import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { maxAssistantImageBytes } from "./assistant-image.mjs";
import { openSourceFiles } from "./assistant-file-store.mjs";

export const historyKind = "assistant_chat";
export const historyMarker = "assistantHistoryLocalV1";
// Include base64 and the envelope for a full-size generated PNG.
export const historyWireBytes = 5 * 1024 * 1024;
export const historyId = (value) =>
  typeof value === "string" && /^[a-zA-Z0-9_-]{8,100}$/.test(value);

export function historyFingerprint(rows) {
  const digest = createHash("sha256");
  let count = 0;
  for (const { id, owner, revision, data, updated } of rows) {
    digest.update(JSON.stringify([id, owner, revision, data, updated]) + "\n");
    count++;
  }
  return { count, digest: digest.digest("hex") };
}

const columns = "id, owner, revision, data, updated";
const sorted = "SELECT " + columns + " FROM chats ORDER BY id";
const issue = (code) => Object.assign(new Error(code), { historyCode: code });

function content(data) {
  if (
    typeof data !== "string" ||
    Buffer.byteLength(data) > 4 * 1024 * 1024 - 4096
  )
    throw issue("invalid_history");
  const parsed = JSON.parse(data);
  if (typeof parsed?.title !== "string" || !Array.isArray(parsed.messages))
    throw issue("invalid_history");
  return parsed;
}

export function removeMigratedHistory(db) {
  const find = db.prepare("SELECT value FROM meta WHERE key=?");
  const rows = db.prepare(
    "SELECT " + columns + " FROM objects WHERE kind=? ORDER BY id",
  );
  db.exec("PRAGMA secure_delete=ON; BEGIN IMMEDIATE");
  let result;
  try {
    const marker = JSON.parse(find.get(historyMarker)?.value || "null");
    const initial = historyFingerprint(rows.iterate(historyKind));
    if (
      !marker ||
      (marker.cleaned
        ? initial.count !== 0
        : initial.count !== marker.count || initial.digest !== marker.digest)
    ) {
      throw issue("migration_mismatch");
    }
    if (!marker.cleaned) {
      db.prepare("DELETE FROM objects WHERE kind=?").run(historyKind);
      db.prepare("UPDATE meta SET value=? WHERE key=?").run(
        JSON.stringify({ ...marker, cleaned: true }),
        historyMarker,
      );
    }
    result = {
      migrated: marker.count,
      remaining: historyFingerprint(rows.iterate(historyKind)).count,
    };
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return result;
}

export function openAssistantHistory(file) {
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA secure_delete=ON;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chats(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, revision INTEGER NOT NULL,
      data TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chats_owner_updated ON chats(owner, updated DESC);
    CREATE TABLE IF NOT EXISTS pictures(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL,
      thread TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
      png BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pictures_owner ON pictures(owner);
    CREATE INDEX IF NOT EXISTS pictures_thread ON pictures(thread);
    DROP TRIGGER IF EXISTS prune_chat_pictures;
    CREATE TRIGGER IF NOT EXISTS prune_chat_pictures AFTER UPDATE OF data ON chats
    BEGIN
      DELETE FROM pictures WHERE thread=NEW.id
        AND id IS NOT json_extract(NEW.data, '$.pendingId')
        AND substr(id, 1, length(json_extract(NEW.data, '$.pendingId')) + 1)
            IS NOT (json_extract(NEW.data, '$.pendingId') || '-')
        AND NOT EXISTS (
          SELECT 1 FROM json_each(NEW.data, '$.messages') AS message
          WHERE json_extract(message.value, '$.picture.id') = pictures.id
             OR json_extract(message.value, '$.illustrationId') = pictures.id
             OR EXISTS (
               SELECT 1 FROM json_each(message.value, '$.pictures') AS variant
               WHERE json_extract(variant.value, '$.id') = pictures.id
             )
        );
    END;
  `);
  const sources = openSourceFiles(db);
  db.prepare("INSERT OR IGNORE INTO metadata VALUES('identity', ?)").run(
    randomUUID(),
  );
  const identity = db
    .prepare("SELECT value FROM metadata WHERE key='identity'")
    .get().value;
  const current = db.prepare(
    "SELECT " + columns + " FROM chats WHERE id=? AND owner=?",
  );
  const countForOwner = db.prepare(
    "SELECT count(*) AS total FROM chats WHERE owner=?",
  );
  const insert = db.prepare(
    "INSERT INTO chats(id,owner,revision,data,updated) VALUES(?,?,?,?,?)",
  );
  const update = db.prepare(
    "UPDATE chats SET revision=?,data=?,updated=? WHERE id=? AND owner=? AND revision=?",
  );
  const remove = db.prepare(
    "DELETE FROM chats WHERE id=? AND owner=? AND revision=?",
  );
  const list = db.prepare(`
    SELECT id, json_extract(data, '$.title') AS title, updated AS updatedAt
    FROM chats WHERE owner=? ORDER BY updated DESC, id
  `);

  const readMeta = db.prepare("SELECT value FROM metadata WHERE key=?");
  const writeMeta = db.prepare("INSERT OR REPLACE INTO metadata VALUES(?,?)");
  const clearMeta = db.prepare("DELETE FROM metadata WHERE key=?");
  const picture = db.prepare(
    "SELECT png FROM pictures WHERE id=? AND owner=? AND thread=?",
  );
  const savePicture = db.prepare(
    "INSERT OR IGNORE INTO pictures(id,owner,thread,png) VALUES(?,?,?,?)",
  );
  const pictureUsage = db.prepare(
    "SELECT coalesce(sum(length(png)),0) AS size FROM pictures WHERE owner=?",
  );

  function seal(expected) {
    const actual = historyFingerprint(db.prepare(sorted).iterate());
    if (actual.count !== expected.count || actual.digest !== expected.digest)
      throw issue("migration_mismatch");
    if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
      throw issue("invalid_history");
    if (actual.count > 0) {
      const copy = path.join(
        directory,
        "migration-" + actual.digest.slice(0, 16) + ".sqlite",
      );
      if (!fs.existsSync(copy)) db.prepare("VACUUM INTO ?").run(copy);
      const saved = new DatabaseSync(copy, { readOnly: true });
      try {
        const verified = historyFingerprint(saved.prepare(sorted).iterate());
        if (
          saved.prepare("PRAGMA quick_check").get().quick_check !== "ok" ||
          verified.count !== actual.count ||
          verified.digest !== actual.digest
        )
          throw issue("migration_mismatch");
      } finally {
        saved.close();
      }
    }
    return actual;
  }

  function perform({ operation, value }) {
    if (operation === "seal") return seal(value);
    if (!historyId(value?.owner)) throw issue("invalid_history");
    if (["source_put", "source_get", "source_drop"].includes(operation))
      return sources.perform(operation, value);
    if (operation === "picture_get") {
      if (!historyId(value.id) || !historyId(value.thread))
        throw issue("invalid_history");
      const row = picture.get(value.id, value.owner, value.thread);
      return row ? Buffer.from(row.png).toString("base64") : null;
    }
    if (operation === "rules_get" || operation === "rules_put") {
      const key = "teacher_rules:" + value.owner;
      if (operation === "rules_get") return readMeta.get(key)?.value ?? "";
      if (
        typeof value.rules !== "string" ||
        Buffer.byteLength(value.rules) > 8192
      )
        throw issue("invalid_history");
      const rules = value.rules.trim();
      if (rules) writeMeta.run(key, rules);
      else clearMeta.run(key);
      return rules;
    }
    if (operation === "list") return list.all(value.owner);
    if (!historyId(value.id)) throw issue("invalid_history");
    const previous = current.get(value.id, value.owner);
    if (operation === "get") return previous || null;
    if (operation === "remove") {
      if (
        previous &&
        !remove.run(value.id, value.owner, value.revision).changes
      )
        throw issue("revision_conflict");
      return true;
    }
    if (operation !== "put" && operation !== "import")
      throw issue("invalid_history");
    const { id, owner, data } = value;
    content(data);
    if (operation === "import") {
      if (!previous) insert.run(id, owner, value.revision, data, value.updated);
      return historyFingerprint([current.get(id, owner)]).digest;
    }
    const sourceIds = value.sources;
    if (sourceIds) db.exec("BEGIN IMMEDIATE");
    try {
      const updated = new Date().toISOString();
      if (value.revision === null) {
        if (countForOwner.get(owner).total >= 60) throw issue("history_full");
        if (previous) throw issue("revision_conflict");
        insert.run(id, owner, 0, data, updated);
      } else if (
        !update.run(value.revision + 1, data, updated, id, owner, value.revision).changes
      ) {
        throw issue("revision_conflict");
      }
      if (sourceIds) {
        sources.commit(owner, id, sourceIds);
        db.exec("COMMIT");
      }
    } catch (error) {
      if (sourceIds) db.exec("ROLLBACK");
      throw error;
    }
    return current.get(id, owner);
  }

  return {
    identity,
    perform,
    sources,
    readPicture(owner, thread, key) {
      if (![owner, thread, key].every(historyId)) return null;
      const png = picture.get(key, owner, thread)?.png;
      return png ? Buffer.from(png) : null;
    },
    storePicture(owner, thread, key, image, variant = 0) {
      if (
        ![owner, thread, key].every(historyId) ||
        !(image instanceof Uint8Array) ||
        !Number.isInteger(variant) ||
        variant < 0 ||
        variant > 2
      )
        throw issue("invalid_image");
      const bytes = Buffer.from(image);
      if (
        bytes.length < 33 ||
        bytes.length > maxAssistantImageBytes ||
        bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
      )
        throw issue("invalid_image");
      const chat = current.get(thread, owner);
      if (!chat || JSON.parse(chat.data).pendingId !== key)
        throw issue("cancelled_image");
      const pictureId = variant ? key + "-" + variant : key;
      if (picture.get(pictureId, owner, thread)) return pictureId;
      if (pictureUsage.get(owner).size + bytes.length > 48 * 1024 * 1024)
        throw issue("image_storage_full");
      savePicture.run(pictureId, owner, thread, bytes);
      return pictureId;
    },
    close: () => db.close(),
  };
}
