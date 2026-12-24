import { fail, id, now, passwordHash } from "./util.mjs";

export function normalizeName(value) {
  return typeof value === "string"
    ? value.normalize("NFC").trim().replace(/\s+/gu, " ")
    : "";
}

export function isName(name) {
  return (
    name.length <= 160 &&
    name.split(" ").length >= 2 &&
    name.split(" ").every((part) => /^[\p{L}][\p{L}\p{M}’'‑–.-]*$/u.test(part))
  );
}

const conflict =
  "Не удалось подать повторную заявку. Если вы уже регистрировались, войдите с прежним паролем. Для полного тёзки попросите отдельное приглашение.";

export class Registration {
  constructor(service, rights) {
    this.service = service;
    this.rights = rights;
    this.store = service.store;
    this.db = this.store.db;
    // Deliberately outside users, invitations and the transferable objects.
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS teacher_applications (id TEXT PRIMARY KEY, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password TEXT NOT NULL, submitted TEXT NOT NULL)",
    );
  }
  pending(login) {
    return this.db
      .prepare("SELECT id,password FROM teacher_applications WHERE login=?")
      .get(login);
  }
  async submit(body) {
    fail(
      !this.service.status().setupRequired,
      "Регистрация откроется после настройки платформы.",
      403,
    );
    fail(
      body?.confirmed === true,
      "Подтвердите, что вы преподаватель и указали свои ФИО. Если галочки нет, обновите страницу.",
    );
    const name = normalizeName(body?.name);
    fail(
      isName(name),
      "Укажите фамилию, имя и отчество, если оно есть. Разделите слова пробелами.",
    );
    const login = this.service.loginValue(name);
    const password = await passwordHash(body.password);
    return this.store.transaction(() => {
      fail(!this.store.user(login) && !this.pending(login), conflict, 409);
      fail(
        this.db.prepare("SELECT count(*) AS n FROM teacher_applications").get()
          .n < 500,
        "Много необработанных заявок. Обратитесь к владельцу платформы.",
        429,
      );
      const key = id("application");
      this.db
        .prepare(
          "INSERT INTO teacher_applications(id,login,name,password,submitted) VALUES(?,?,?,?,?)",
        )
        .run(key, login, name, password, now());
      this.store.audit("applicant", "registration.confirmed", key, {
        version: 1,
      });
      return { name };
    });
  }
  list(actor) {
    this.service.owner(actor);
    const existing = new Set(
      this.db
        .prepare("SELECT name FROM users")
        .all()
        .map((u) => normalizeName(u.name).toLowerCase()),
    );
    return this.db
      .prepare(
        "SELECT id,name,submitted,id IN (SELECT entity FROM audit WHERE action='registration.confirmed') AS confirmed FROM teacher_applications ORDER BY submitted,id",
      )
      .all()
      .map((row) => ({
        ...row,
        confirmed: Boolean(row.confirmed),
        sameName: existing.has(row.name.toLowerCase()),
      }));
  }
  decide(actor, key, action) {
    this.service.owner(actor);
    fail(["approve", "reject"].includes(action), "Выберите действие.");
    return this.store.transaction(() => {
      const row = this.db
        .prepare("SELECT * FROM teacher_applications WHERE id=?")
        .get(key);
      fail(row, "Заявка уже обработана. Обновите список.", 409);
      let uid;
      if (action === "approve") {
        fail(
          !this.store.user(row.login),
          "Этот логин уже используется. Действующий профиль не изменён. Уточните данные у преподавателя.",
          409,
        );
        uid = id("user");
        const rights = Object.fromEntries(
          this.rights.map((right) => [right, true]),
        );
        this.db
          .prepare(
            "INSERT INTO users(id,login,name,role,password,permissions,active) VALUES(?,?,?,'teacher',?,?,1)",
          )
          .run(uid, row.login, row.name, row.password, JSON.stringify(rights));
      }
      this.db.prepare("DELETE FROM teacher_applications WHERE id=?").run(key);
      this.store.audit(
        actor.id,
        "registration." + action,
        key,
        uid ? { userId: uid } : {},
      );
      return { approved: !!uid };
    });
  }
}

export function registerRegistration(
  app,
  { api, auth, wrap, send, service, sameOrigin },
) {
  const base = api + "/registration";
  app.post(
    base,
    wrap(async (req, res) => {
      sameOrigin(req);
      const result = await service.registration.submit(req.body);
      send(res.status(201), result);
    }),
  );
  app.get(
    base,
    auth,
    wrap((req, res) => send(res, service.registration.list(req.user))),
  );
  app.get(
    base + "/count",
    auth,
    wrap((req, res) => {
      service.owner(req.user);
      send(
        res,
        service.store.db
          .prepare("SELECT count(*) AS count FROM teacher_applications")
          .get(),
      );
    }),
  );
  app.post(
    base + "/:id",
    auth,
    wrap((req, res) =>
      send(
        res,
        service.registration.decide(req.user, req.params.id, req.body?.action),
      ),
    ),
  );
}
