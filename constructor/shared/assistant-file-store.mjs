import { createHash } from "node:crypto";
import { maxSourceBytes, sourceChunkBytes, sourceStorageBytes, sourceTypes } from "./assistant-sources-files.mjs";

const issue = (historyCode) => Object.assign(new Error(historyCode), { historyCode });
const validId = (value) => typeof value === "string" && /^[a-zA-Z0-9_-]{8,100}$/.test(value);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function openSourceFiles(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_sources(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, thread TEXT NOT NULL,
      title TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
      hash TEXT NOT NULL, created INTEGER NOT NULL, saved INTEGER NOT NULL DEFAULT 0,
      ocr TEXT
    );
    CREATE INDEX IF NOT EXISTS chat_sources_owner ON chat_sources(owner, thread);
    CREATE TABLE IF NOT EXISTS chat_source_chunks(
      id TEXT NOT NULL REFERENCES chat_sources(id) ON DELETE CASCADE,
      part INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(id, part)
    );
    CREATE TRIGGER IF NOT EXISTS delete_chat_sources AFTER DELETE ON chats
    BEGIN
      DELETE FROM chat_sources WHERE thread=OLD.id AND owner=OLD.owner;
    END;
  `);
  const file = db.prepare("SELECT * FROM chat_sources WHERE id=? AND owner=? AND thread=?");
  const chunks = db.prepare("SELECT bytes FROM chat_source_chunks WHERE id=? ORDER BY part");
  const chunk = db.prepare("SELECT bytes FROM chat_source_chunks WHERE id=? AND part=?");
  const addFile = db.prepare(
    "INSERT INTO chat_sources(id,owner,thread,title,mime,size,hash,created) VALUES(?,?,?,?,?,?,?,?)",
  );
  const addChunk = db.prepare("INSERT INTO chat_source_chunks VALUES(?,?,?)");
  const expire = db.prepare("DELETE FROM chat_sources WHERE saved=0 AND created<?");
  const discard = db.prepare("DELETE FROM chat_sources WHERE owner=? AND thread=? AND id=? AND saved=0");
  const used = db.prepare("SELECT COALESCE(SUM(size),0) AS size FROM chat_sources WHERE owner=?");
  const publish = db.prepare("UPDATE chat_sources SET saved=1 WHERE id=?");
  const cache = db.prepare("UPDATE chat_sources SET ocr=? WHERE id=? AND owner=? AND thread=? AND saved=1");
  const data = (id) => Buffer.concat(chunks.all(id).map((row) => row.bytes));
  expire.run(Date.now() - 3_600_000);

  function perform(operation, value) {
    const { owner, thread, id, part } = value;
    if (![owner, thread, id].every(validId)) throw issue("source_invalid");
    const row = file.get(id, owner, thread);
    if (operation === "source_drop") {
      discard.run(owner, thread, id);
      return true;
    }
    if (operation === "source_get") {
      if (!row?.saved || !Number.isInteger(part) || part < 0 || part * sourceChunkBytes >= row.size)
        return null;
      const read = chunk.get(id, part);
      return read ? Buffer.from(read.bytes).toString("base64") : null;
    }
    const { title, size, mime, hash, encoded } = value;
    if (
      operation !== "source_put" ||
      typeof title !== "string" || !title.length || title.length > 180 ||
      !Object.values(sourceTypes).includes(mime) ||
      !Number.isInteger(size) || size < 1 || size > maxSourceBytes ||
      !/^[0-9a-f]{64}$/.test(hash) ||
      !Number.isInteger(part) || part < 0 || part * sourceChunkBytes >= size ||
      typeof encoded !== "string" || encoded.length > 4 * Math.ceil(sourceChunkBytes / 3)
    ) throw issue("source_invalid");
    const bytes = Buffer.from(encoded, "base64");
    if (bytes.length !== Math.min(sourceChunkBytes, size - part * sourceChunkBytes) ||
        bytes.toString("base64") !== encoded)
      throw issue("source_invalid");
    if (!row) {
      expire.run(Date.now() - 3_600_000);
      if (part !== 0) throw issue("source_invalid");
      if (used.get(owner).size + size > sourceStorageBytes) throw issue("source_full");
      addFile.run(id, owner, thread, title, mime, size, hash, Date.now());
    } else if (row.saved || row.title !== title || row.size !== size || row.mime !== mime || row.hash !== hash) {
      throw issue("source_invalid");
    }
    const existing = chunk.get(id, part);
    if (!existing) addChunk.run(id, part, bytes);
    else if (!bytes.equals(existing.bytes)) throw issue("source_invalid");
    return true;
  }

  return {
    perform,
    commit(owner, thread, ids) {
      if (!Array.isArray(ids) || ids.length > 5 || !ids.every(validId)) throw issue("source_invalid");
      for (const id of ids) {
        const row = file.get(id, owner, thread);
        const bytes = row && data(id);
        if (!row || bytes.length !== row.size || digest(bytes) !== row.hash)
          throw issue("source_invalid");
        publish.run(id);
      }
    },
    read(owner, thread, id) {
      if (![owner, thread, id].every(validId)) return null;
      const row = file.get(id, owner, thread);
      return row?.saved ? { bytes: data(id), mime: row.mime, ocr: row.ocr && JSON.parse(row.ocr) } : null;
    },
    cacheOcr(owner, thread, id, pages) {
      const payload = JSON.stringify(pages);
      if (Buffer.byteLength(payload) <= 128 * 1024) cache.run(payload, id, owner, thread);
    },
  };
}
