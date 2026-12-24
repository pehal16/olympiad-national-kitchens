import { fail, hash, token, passwordHash } from "./util.mjs";

const lifetime = 30 * 60_000;
const unavailable =
  "Запрос не подтверждён, уже использован или истёк. Проверьте логин и обратитесь к ответственному.";
const allowed = (actor) =>
  actor?.active &&
  (actor.role === "owner" || actor.permissions.resetTeachers === true);
const canManage = (actor, target) =>
  allowed(actor) &&
  target?.active &&
  target.role === "teacher" &&
  actor.id !== target.id &&
  (actor.role === "owner" || !allowed(target));

export function registerRecovery(
  app,
  { api, store, auth, service, wrap, send, sameOrigin },
) {
  const { db } = store;
  db.exec(
    "CREATE TABLE IF NOT EXISTS password_recovery (digest TEXT PRIMARY KEY, ticket TEXT UNIQUE NOT NULL, target TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, issuer TEXT REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);" +
      "CREATE INDEX IF NOT EXISTS recovery_target ON password_recovery(target);" +
      "CREATE TRIGGER IF NOT EXISTS invalidate_recovery AFTER UPDATE OF active,password ON users WHEN NEW.active<>OLD.active OR NEW.password<>OLD.password BEGIN DELETE FROM password_recovery WHERE target=OLD.id OR issuer=OLD.id; END;",
  );
  const base = api + "/password-recovery";
  const clearExpired = () =>
    db
      .prepare("DELETE FROM password_recovery WHERE expires<=?")
      .run(Date.now());
  const lookup = (id) => {
    const u =
      typeof id === "string" &&
      db
        .prepare(
          "SELECT id,login,name,role,active,permissions FROM users WHERE id=?",
        )
        .get(id);
    return u && { ...u, permissions: JSON.parse(u.permissions) };
  };
  const manager = (req) => {
    const actor = lookup(req.user.id);
    fail(allowed(actor), "Нет права восстанавливать пароли.", 403);
    return actor;
  };
  const targetFor = (actor, id) => {
    const user = lookup(id);
    fail(canManage(actor, user), "Кабинет недоступен для восстановления.", 403);
    return user;
  };
  const insert = (secret, ticket, target, issuer = null) => {
    db.prepare("INSERT INTO password_recovery VALUES(?,?,?,?,?)").run(
      hash(secret),
      ticket,
      target,
      issuer,
      Date.now() + lifetime,
    );
  };
  app.use(base, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });

  app.put(
    base + "/access",
    auth,
    wrap((req, res) => {
      service.owner(req.user);
      const { userId, enabled } = req.body || {};
      const u = lookup(userId);
      fail(
        u?.role === "teacher" &&
          typeof enabled === "boolean" &&
          (!enabled || u.active),
        "Выберите преподавателя.",
      );
      store.transaction(() => {
        if ((u.permissions.resetTeachers === true) === enabled) return;
        db.prepare("UPDATE users SET permissions=? WHERE id=?").run(
          JSON.stringify({ ...u.permissions, resetTeachers: enabled }),
          u.id,
        );
        db.prepare(
          "DELETE FROM password_recovery WHERE issuer=? OR target=?",
        ).run(u.id, u.id);
        store.audit(req.user.id, "recovery.access", u.id, { enabled });
      });
      send(res, { saved: true });
    }),
  );

  app.post(
    base + "/request",
    wrap((req, res) => {
      sameOrigin(req);
      const login = service.resolveLogin(req.body?.login);
      const secret = token(),
        ticket = token(6);
      store.transaction(() => {
        clearExpired();
        const u = db
          .prepare(
            "SELECT id FROM users WHERE login=? AND role='teacher' AND active=1",
          )
          .get(login);
        if (u) {
          // New public requests never cancel an approved recovery or a previous browser's ticket.
          insert(secret, ticket, u.id);
          db.prepare(
            "DELETE FROM password_recovery WHERE target=? AND issuer IS NULL AND rowid NOT IN (SELECT rowid FROM password_recovery WHERE target=? AND issuer IS NULL ORDER BY rowid DESC LIMIT 5)",
          ).run(u.id, u.id);
        }
      });
      // Same response and random browser secret even for unknown or disabled accounts.
      send(res, { secret, ticket });
    }),
  );
  app.get(
    base,
    auth,
    wrap((req, res) => {
      const actor = manager(req);
      clearExpired();
      const teachers = db
        .prepare(
          "SELECT id,name,login,permissions,role,active FROM users WHERE active=1 AND role='teacher' ORDER BY name",
        )
        .all()
        .filter((u) =>
          canManage(actor, { ...u, permissions: JSON.parse(u.permissions) }),
        )
        .map(({ id, name, login }) => ({ id, name, login }));
      const ids = new Set(teachers.map((u) => u.id));
      const requests = db
        .prepare(
          "SELECT ticket,target,expires,issuer IS NOT NULL AS approved FROM password_recovery ORDER BY expires DESC",
        )
        .all()
        .filter((row) => ids.has(row.target));
      send(res, { teachers, requests });
    }),
  );

  app.post(
    base + "/manage",
    auth,
    wrap((req, res) => {
      const { action, userId, ticket } = req.body || {};
      const result = store.transaction(() => {
        const actor = manager(req),
          target = targetFor(actor, userId);
        clearExpired();
        if (action === "revoke" || action === "approve") {
          fail(typeof ticket === "string", "Укажите номер запроса.");
          const row = db
            .prepare(
              "SELECT issuer FROM password_recovery WHERE ticket=? AND target=?",
            )
            .get(ticket, target.id);
          fail(
            row && (action === "revoke" || row.issuer === null),
            "Обновите список запросов.",
            409,
          );
          if (action === "revoke") {
            db.prepare("DELETE FROM password_recovery WHERE ticket=?").run(
              ticket,
            );
          } else {
            db.prepare(
              "DELETE FROM password_recovery WHERE target=? AND ticket<>?",
            ).run(target.id, ticket);
            db.prepare(
              "UPDATE password_recovery SET issuer=? WHERE ticket=?",
            ).run(actor.id, ticket);
          }
          store.audit(actor.id, "recovery." + action, target.id);
          return { saved: true };
        }
        fail(action === "link", "Выберите действие.");
        db.prepare("DELETE FROM password_recovery WHERE target=?").run(
          target.id,
        );
        const secret = token();
        insert(secret, token(6), target.id, actor.id);
        store.audit(actor.id, "recovery.link", target.id);
        return { secret };
      });
      send(res, result);
    }),
  );

  function verified(body) {
    const { secret, login } = body || {};
    fail(
      typeof secret === "string" && /^[A-Za-z0-9_-]{43}$/u.test(secret),
      unavailable,
      400,
    );
    const row = db
      .prepare(
        "SELECT target,issuer FROM password_recovery WHERE digest=? AND expires>?",
      )
      .get(hash(secret), Date.now());
    const target = lookup(row?.target);
    fail(
      row &&
        canManage(lookup(row.issuer), target) &&
        target.login === service.resolveLogin(login),
      unavailable,
      400,
    );
    return target;
  }
  app.post(
    base + "/check",
    wrap((req, res) => {
      sameOrigin(req);
      verified(req.body);
      send(res, { ready: true });
    }),
  );
  app.post(
    base + "/complete",
    wrap(async (req, res) => {
      sameOrigin(req);
      verified(req.body);
      const password = await passwordHash(req.body.newPassword);
      store.transaction(() => {
        const user = verified(req.body);
        // The update trigger consumes all pending and approved tokens in this transaction.
        db.prepare("UPDATE users SET password=? WHERE id=?").run(
          password,
          user.id,
        );
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
        store.audit(user.id, "user.password_recovered", user.id);
      });
      send(res, { changed: true });
    }),
  );
}
