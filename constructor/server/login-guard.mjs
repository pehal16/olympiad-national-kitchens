import { hash, passwordCheck, token } from "./util.mjs";

const quietPeriod = 15 * 60_000;
const capacity = 10_000;
const dummy = token() + ":" + hash(token());

function wait(seconds) {
  throw Object.assign(
    new Error(`Слишком много попыток. Повторите через ${seconds} сек.`),
    { status: 429, code: "login_cooldown", retryAfter: seconds },
  );
}

// One bounded, process-local guard per cabinet. Never retain submitted credentials.
export class LoginGuard {
  #attempts = new Map();
  #nextSweep = 0;

  async verify(key, password, stored, onPause) {
    const now = Date.now();
    if (now >= this.#nextSweep) {
      for (const [id, entry] of this.#attempts)
        if (!entry.busy && entry.expires <= now) this.#attempts.delete(id);
      this.#nextSweep = now + 60_000;
    }
    const id = hash(key);
    let entry = this.#attempts.get(id);
    if (entry?.busy) wait(1);
    if (entry?.until > now) wait(Math.ceil((entry.until - now) / 1000));
    if (!entry || entry.expires <= now) {
      if (!entry && this.#attempts.size >= capacity) {
        // Evict one idle record rather than clearing all counters.
        for (const [candidate, record] of this.#attempts) {
          if (!record.busy && record.until <= now) {
            this.#attempts.delete(candidate);
            break;
          }
        }
        if (this.#attempts.size >= capacity) wait(1);
      }
      entry = { count: 0, busy: false, until: 0, expires: now + quietPeriod };
      this.#attempts.set(id, entry);
    }
    entry.busy = true;
    try {
      // Match the work and response for unknown and inactive accounts.
      const valid = await passwordCheck(password, stored || dummy);
      if (valid && stored) {
        this.#attempts.delete(id);
        return true;
      }
      entry.expires = Date.now() + quietPeriod;
      if (++entry.count >= 5) {
        const seconds = Math.min(300, 30 * 2 ** (entry.count - 5));
        entry.until = Date.now() + seconds * 1000;
        onPause(seconds);
        wait(seconds);
      }
      return false;
    } finally {
      entry.busy = false;
    }
  }
}
