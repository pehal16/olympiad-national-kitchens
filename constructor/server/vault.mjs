import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { fail, hash, now } from "./util.mjs";

const filename = /^backup-[0-9TZ.-]+\.olybackup$/;
const digest = /^[0-9a-f]{64}$/;
export const home = (store) => path.join(store.root, "continuity");
export function readJson(file, fallback = null) {
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : fallback;
}
export function atomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + "." + crypto.randomUUID() + ".part";
  try {
    fs.writeFileSync(
      tmp,
      Buffer.isBuffer(value) ? value : JSON.stringify(value),
      { mode: 0o600, flag: "wx", flush: true },
    );
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
export function client(store) {
  return readJson(path.join(home(store), "device.json"));
}
export function records(store) {
  const folder = path.join(store.root, "backups");
  return fs
    .readdirSync(folder)
    .filter((n) => filename.test(n))
    .sort()
    .reverse()
    .flatMap((name) => {
      const item = readJson(path.join(folder, name + ".json"));
      if (!item || item.name !== name || !digest.test(item.sha256)) return [];
      return [item];
    });
}
export function inspectDatabase(filename) {
  const db = new DatabaseSync(filename, { readOnly: true, timeout: 5000 });
  try {
    fail(
      db.prepare("PRAGMA integrity_check(1)").get().integrity_check === "ok" &&
        !db.prepare("PRAGMA foreign_key_check").get(),
      "Повреждение базы при проверке.",
    );
    const count = (table) =>
      db.prepare("SELECT count(*) AS n FROM " + table).get().n;
    return {
      users: count("users"),
      objects: count("objects"),
      audit: count("audit"),
    };
  } finally {
    db.close();
  }
}
export function wrapKey(device, password) {
  if (!device) return null;
  const key = crypto.createPublicKey({
    key: Buffer.from(device.rsa, "base64"),
    type: "spki",
    format: "der",
  });
  return crypto
    .publicEncrypt({ key, oaepHash: "sha256" }, Buffer.from(password))
    .toString("base64");
}
export function capacity(store) {
  const v = fs.statfsSync(store.root);
  return { total: v.blocks * v.bsize, free: v.bavail * v.bsize };
}
export function saveArchive(store, name, data, summary, password) {
  const file = path.join(store.root, "backups", name);
  const item = {
    name,
    createdAt: now(),
    bytes: data.length,
    sha256: hash(data),
    ...summary,
    wrapped: wrapKey(client(store), password),
  };
  atomic(file, data);
  fail(hash(fs.readFileSync(file)) === item.sha256, "Ошибка записи копии.");
  atomic(file + ".json", item);
  // Only rotate archives created and verified by this scheduler. Keep a restore
  // point for each of seven distinct days even when the owner runs extra copies.
  const days = new Set();
  for (const old of records(store)) {
    const day = old.createdAt.slice(0, 10);
    if (!days.has(day) && days.size < 7) {
      days.add(day);
      continue;
    }
    if (Date.now() - Date.parse(old.createdAt) < 24 * 3600_000) continue;
    const previous = path.join(store.root, "backups", old.name);
    if (hash(fs.readFileSync(previous)) !== old.sha256) continue;
    fs.rmSync(previous);
    fs.rmSync(previous + ".json");
  }
  return item;
}
export function registerVault(
  app,
  { api, store, service, auth, wrap, send, backups, backupSettings },
) {
  const receipt = path.join(home(store), "receipt.json"),
    dates = path.join(home(store), "dates.json");
  function overview() {
    const settings = backupSettings(store);
    const latest = records(store);
    const last = latest[0];
    const ok = store.db.prepare("SELECT 1 AS ok").get().ok === 1;
    return {
      ok,
      checkedAt: now(),
      disk: capacity(store),
      dates: readJson(dates, {}),
      enabled: settings.enabled,
      problem: !!settings.lastError,
      busy: backups.running(),
      paired: !!client(store),
      copies: latest.length,
      local: readJson(receipt),
      latest: last
        ? {
            createdAt: last.createdAt,
            bytes: last.bytes,
            files: last.files,
            stats: last.stats,
          }
        : null,
    };
  }
  app.get(
    api + "/system",
    auth,
    wrap((req, res) => {
      service.owner(req.user);
      send(res, overview());
    }),
  );
  app.post(
    api + "/system/backup",
    auth,
    wrap(async (req, res) => {
      service.owner(req.user);
      fail(
        backupSettings(store).enabled,
        "Сначала включите ежедневное копирование в настройках кабинета.",
      );
      const last = records(store)[0];
      fail(
        !last || Date.now() - Date.parse(last.createdAt) > 60000,
        "Копия уже создана. Подождите минуту.",
        429,
      );
      fail(!backups.running(), "Проверка уже выполняется.", 409);
      const result = await backups.tick(true);
      fail(
        result,
        "Копия не подтверждена. Проверьте свободное место и журнал сервера.",
        503,
      );
      send(res, overview());
    }),
  );
  app.put(
    api + "/system/dates",
    auth,
    wrap((req, res) => {
      service.owner(req.user);
      const { balanceUntil, domainUntil } = req.body || {};
      for (const day of [balanceUntil, domainUntil])
        fail(
          typeof day === "string" &&
            /^\d{4}-\d\d-\d\d$/.test(day) &&
            Number.isFinite(Date.parse(day)) &&
            new Date(day).toISOString().slice(0, 10) === day,
          "Проверьте даты.",
        );
      atomic(dates, { balanceUntil, domainUntil, asOf: now() });
      send(res, overview());
    }),
  );
  // A dedicated device key grants no cabinet session, write access or ability
  // to choose a path. The private key never leaves the college machine.
  const seen = new Map();
  app.post(
    api + "/system/mirror",
    wrap((req, res) => {
      const { message, signature } = req.body || {};
      const device = client(store);
      const denied = "Доступ к копиям закрыт.";
      fail(
        device &&
          typeof message === "string" &&
          message.length < 2048 &&
          typeof signature === "string" &&
          signature.length < 140,
        denied,
        403,
      );
      const key = crypto.createPublicKey({
        key: Buffer.from(device.ed25519, "base64"),
        type: "spki",
        format: "der",
      });
      fail(
        crypto.verify(
          null,
          Buffer.from("gkts-vault-v1\n" + message),
          key,
          Buffer.from(signature, "base64"),
        ),
        denied,
        403,
      );
      const {
        action,
        nonce,
        time,
        sha256,
        historyAt,
        certUntil,
        olympiadCertUntil,
      } = JSON.parse(message);
      const ts = Date.now();
      for (const [n, end] of seen) if (end < ts) seen.delete(n);
      fail(
        Number.isSafeInteger(time) &&
          Math.abs(time - ts) < 120000 &&
          typeof nonce === "string" &&
          /^[a-f0-9]{32}$/.test(nonce) &&
          !seen.has(nonce),
        denied,
        403,
      );
      seen.set(nonce, ts + 240000);
      const list = records(store).filter((i) => i.wrapped);
      if (action === "list")
        return send(res, {
          archives: list,
          dates: readJson(dates, {}),
          disk: capacity(store),
          fault:
            !backupSettings(store).enabled || !!backupSettings(store).lastError,
        });
      const item = list.find((i) => i.sha256 === sha256);
      fail(item, "Копия не найдена.", 404);
      if (action === "read") {
        const contents = fs.readFileSync(
          path.join(store.root, "backups", item.name),
        );
        fail(hash(contents) === sha256, "Проверка копии не пройдена.", 500);
        return res.type("application/octet-stream").send(contents);
      }
      fail(
        action === "verified" && list[0] === item,
        "Подтвердите свежую копию.",
        409,
      );
      const iso = (value) =>
        typeof value === "string" && Number.isFinite(Date.parse(value))
          ? new Date(value).toISOString()
          : null;
      atomic(receipt, {
        createdAt: item.createdAt,
        verifiedAt: now(),
        bytes: item.bytes,
        historyAt: iso(historyAt),
        certUntil: iso(certUntil),
        olympiadCertUntil: iso(olympiadCertUntil),
        sha256,
      });
      send(res, { verified: true });
    }),
  );
}
