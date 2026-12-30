import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { cabinetAddress } from "./cabinet-shield.mjs";
import { fail, token } from "./util.mjs";

const week = 7 * 24 * 60 * 60 * 1000;
const limit = 5;

function canonical(value) {
  if (isIP(value) === 4) return value;
  if (isIP(value) !== 6) return "";
  const normalized = new URL(
    "http://[" + value.split("%")[0] + "]/",
  ).hostname.slice(1, -1);
  const v4 = normalized.match(/^::ffff:([\da-f]+):([\da-f]+)$/);
  if (!v4) return normalized;
  const octets = (hex) => [parseInt(hex, 16) >> 8, parseInt(hex, 16) & 255];
  return [...octets(v4[1]), ...octets(v4[2])].join(".");
}

// Only the reverse proxy sets X-Real-IP. Neither the account ID nor anything
// in the message body can choose the bucket. No address is stored or sent to iRU.
export function createPhotoQuota(store, clock = Date.now) {
  const { db } = store;
  db.exec(`CREATE TABLE IF NOT EXISTS assistant_photo_quota (
      job TEXT PRIMARY KEY, bucket TEXT NOT NULL, at INTEGER NOT NULL,
      amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 3)
    );
    CREATE INDEX IF NOT EXISTS photo_quota_address ON assistant_photo_quota(bucket,at);
    CREATE INDEX IF NOT EXISTS photo_quota_expiry ON assistant_photo_quota(at)`);
  const salt = store.transaction(
    () => store.meta("photoQuotaSalt") || store.meta("photoQuotaSalt", token()),
  );
  const entries = db.prepare(
    "SELECT at,amount FROM assistant_photo_quota WHERE bucket=? AND at>? ORDER BY at",
  );
  const insert = db.prepare(
    "INSERT INTO assistant_photo_quota(job,bucket,at,amount) VALUES(?,?,?,?)",
  );
  const expire = db.prepare("DELETE FROM assistant_photo_quota WHERE at<=?");
  const reduce = db.prepare(
    "UPDATE assistant_photo_quota SET amount=? WHERE job=? AND bucket=?",
  );
  const remove = db.prepare(
    "DELETE FROM assistant_photo_quota WHERE job=? AND bucket=?",
  );
  expire.run(clock() - week);

  function bucket(req) {
    const address = canonical(cabinetAddress(req));
    return address
      ? createHmac("sha256", salt).update(address).digest("hex")
      : "";
  }

  function status(key, now = clock()) {
    const rows = entries.all(key, now - week);
    const used = rows.reduce((n, r) => n + r.amount, 0);
    return {
      limit,
      remaining: key ? Math.max(0, limit - used) : 0,
      nextAt: rows.length ? rows[0].at + week : null,
    };
  }

  function reserve(job, count) {
    fail(
      Number.isInteger(count) && count >= 1 && count <= 3,
      "Неверное число изображений.",
    );
    fail(
      !job.photoReservation && job.photoBucket,
      "Генерация не разрешена для этого запроса.",
      409,
    );
    const accepted = store.transaction(() => {
      const now = clock();
      expire.run(now - week);
      if (status(job.photoBucket, now).remaining < count) return false;
      insert.run(job.id, job.photoBucket, now, count);
      return true;
    });
    if (accepted) job.photoReservation = { count, settled: false };
    return accepted;
  }

  function settle(job, used) {
    const hold = job.photoReservation;
    fail(
      hold &&
        !hold.settled &&
        Number.isInteger(used) &&
        used >= 0 &&
        used <= hold.count,
      "Неверный результат генерации.",
      409,
    );
    if (!used) remove.run(job.id, job.photoBucket);
    else if (used < hold.count) reduce.run(used, job.id, job.photoBucket);
    hold.settled = true;
  }

  return {
    bucket,
    status,
    reserve,
    settle,
    prune: () => expire.run(clock() - week),
  };
}
