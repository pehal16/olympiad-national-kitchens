import { isIP } from "node:net";
import { hash } from "./util.mjs";

const minute = 60_000;
const rules = new Map([
  ["POST /login", 90],
  ["POST /registration", 30],
  ["POST /public/assistant/guide", 24],
  ["POST /password", 30],
  ["POST /password-recovery/request", 12],
  ["POST /password-recovery/check", 60],
  ["POST /password-recovery/complete", 30],
  ["POST /password-recovery/manage", 60],
  ["POST /setup", 20],
  ["GET /invitation-info", 150],
  ["POST /accept-invitation", 80],
]);
const local = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export function cabinetAddress(req) {
  // The two installed cabinet proxies overwrite X-Real-IP. Direct LAN clients
  // must never be able to choose their own bucket with forwarded headers.
  const peer = req.socket.remoteAddress;
  const real = req.get("x-real-ip");
  return local.has(peer) && isIP(real || "") ? real : peer;
}

export function createCabinetShield(store) {
  const windows = new Map();
  const counters = new Map();
  function note(action) {
    const now = Date.now();
    const slot = Math.floor(now / minute);
    for (const key of counters.keys()) if (key <= slot - 60) counters.delete(key);
    if (!counters.has(slot)) counters.set(slot, {});
    const row = counters.get(slot);
    // Aggregate noisy traffic. Never log addresses, credentials or file names.
    if (!row[action]) store.audit("cabinet", action, "security");
    row[action] = (row[action] || 0) + 1;
  }
  function status() {
    const since = Math.floor(Date.now() / minute) - 59;
    const counts = { "traffic.limited": 0, "upload.rejected": 0 };
    for (const [slot, row] of counters)
      if (slot >= since)
        for (const key of Object.keys(counts)) counts[key] += row[key] || 0;
    const recent = store.db.prepare(
      "SELECT action,time FROM audit WHERE action IN ('traffic.limited','upload.rejected','login.paused','password.paused') ORDER BY id DESC LIMIT 10",
    ).all();
    return { counts, recent };
  }
  function limit(req, res, next) {
    const endpoint = req.path.toLowerCase().replace(/\/+$/, "");
    const key = (req.method === "HEAD" ? "GET" : req.method) + " " + endpoint;
    const participant = req.method === "POST" && /^\/public\/runs\/[^/]+\/begin$/u.test(endpoint);
    const cap = participant ? 200 : rules.get(key);
    if (!cap) return next();
    const bucket = hash(cabinetAddress(req) + ":" + key);
    const now = Date.now();
    let entry = windows.get(bucket);
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + minute };
      windows.delete(bucket);
      windows.set(bucket, entry);
      if (windows.size > 10_000) windows.delete(windows.keys().next().value);
    }
    if (++entry.count <= cap) return next();
    note("traffic.limited");
    const seconds = Math.ceil((entry.until - now) / 1000);
    return res.set("Retry-After", String(seconds)).status(429).json({
      ok: false, error: "Слишком много запросов. Повторите через " + seconds + " сек.",
    });
  }
  return { limit, note, status };
}
