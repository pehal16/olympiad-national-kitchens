import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createApp, API } from "../server/index.mjs";
import { blankSheet } from "../shared/grade-sheet.mjs";
import { blankSemester } from "../shared/semester-sheet.mjs";
import { missingForPublication } from "../shared/sheet-completion.mjs";

import { publishCompleted } from "../server/publish-completed.mjs";
import { semesterTransfer } from "../server/semester-transfer.mjs";

test("owners can view published sheets, while importing others’ grades still requires a curator assignment", async (t) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "shared-register-"));
  const app = createApp({ storageDir });
  const server = app.app.listen(0, "127.0.0.1");
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await app.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });
  await once(server, "listening");
  const owner = await app.service.setup({
    setupCode: app.store.meta("setupSecret"),
    name: "Администратор",
    login: "owner",
    password: "local-only",
  });
  const invite = (login) =>
    app.service.acceptInvite({
      invitation: app.service.invite(owner.user).invitation,
      login,
      password: "private-test",
      name: "Тестовый Педагог",
    });
  const a = await invite("author"),
    b = await invite("reader");
  const call = async (user, endpoint, status = 200, method = "GET", body) => {
    const response = await fetch(
      "http://127.0.0.1:" + server.address().port + API + endpoint,
      {
        method,
        headers: user
          ? {
              Cookie: "constructor_session=" + user.token,
              "X-CSRF-Token": user.csrf,
              "Content-Type": "application/json",
            }
          : {},
        body: body && JSON.stringify(body),
      },
    );
    const result = await response.json();
    assert.equal(
      response.status,
      status,
      endpoint + " " + (result.error || ""),
    );
    return result.data;
  };
  const shared = "/shared-sheets";
  await call(null, shared, 401);
  const name = "Проверкин Иван Александрович";
  const base = {
    group: "ТЕСТ-25",
    subjects: ["Дисциплина"],
    specialty: "Профессия",
  };
  const register = shared + "/register";
  const selected =
    register + "?group=" + encodeURIComponent("тест 25") + "&year=2026%2F27";
  await call(null, register, 401);
  await call(a, register + "?term=3", 400);
  const overview = await call(
    b,
    register + "?group=" + encodeURIComponent("1-ПКД-23"),
  );
  assert.equal(overview.plan.semester, 7);
  assert.ok(
    overview.plan.total > 0 &&
      overview.plan.total === overview.plan.items.length,
  );
  assert.equal(overview.groups.filter((g) => g.name === "1-ТИК-26").length, 1);
  assert.equal(
    overview.groups.some((g) => g.name === "ТИК-26"),
    false,
  );
  const curators = shared + "/curators";
  const assignment = {
    group: "Тест 25",
    year: "2026/27",
    userId: b.user.id,
    revision: null,
  };
  await call(b, curators, 403);
  await call(b, curators, 403, "PUT", assignment);
  await call(owner, curators, 200, "PUT", { ...assignment, year: "2025/26" });
  await call(owner, curators, 200, "PUT", { ...assignment, group: "Тест-24" });
  for (const kind of ["grade", "semester"]) {
    const route = "/" + kind + "-sheets";
    const grade = kind === "grade";
    const values = grade
      ? {
          ...blankSheet("Преподаватель"),
          ...base,
          type: "differentiated",
          date: "2026-12-10",
          rows: [{ name, ticket: "", grade: "5" }],
        }
      : {
          ...blankSemester("2026/27"),
          ...base,
          term: 1,
          course: "2",
          curator: "Куратор",
          start: "2026-09-01",
          end: "2026-12-25",
          hours: 180,
          students: [{ name, marks: ["4"], excused: 0, unexcused: 0 }],
        };
    const draft = await call(
      a,
      route,
      201,
      "POST",
      grade ? {} : { ...values, curator: "" },
    );
    const url = shared + "/" + kind + "/" + draft.id,
      privateUrl = route + "/" + draft.id;
    const change = (user, sheet, enabled, status = 200) =>
      call(user, url, status, "PUT", {
        published: enabled,
        revision: sheet.revision,
      });
    await change(a, draft, true, 400);
    const complete = await call(a, privateUrl, 200, "PUT", {
      ...draft,
      ...values,
      published: true,
    });
    assert.deepEqual(await call(b, shared), []);
    await call(b, url, 404);
    await change(b, complete, true, 404);
    await change(a, draft, true, 409);
    assert.deepEqual((await call(b, selected)).entries, []);
    await call(
      a,
      privateUrl + (grade ? "/export/pdf" : "/xlsx") + "?revision=999",
      409,
    );
    const published = await change(a, complete, true);
    const result = await call(b, selected);
    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0].kind, kind);
    assert.deepEqual(Object.keys(result.entries[0]).sort(), [
      "date",
      "kind",
      "subject",
      "teacher",
      "title",
    ]);
    assert.equal(JSON.stringify(result).includes("Проверкин"), false);
    assert.equal(result.groups.find((g) => g.name === base.group).count, 1);
    assert.deepEqual((await call(b, selected + "&term=2")).entries, []);
    assert.deepEqual(
      (await call(b, selected.replace("2026%2F27", "2025%2F26"))).entries,
      [],
    );
    assert.deepEqual((await call(b, register + "?group=other")).entries, []);
    assert.equal((await call(a, selected)).entries[0].id, published.id);
    assert.deepEqual(await call(b, shared), []);
    await call(b, url, 404);
    assert.equal((await call(owner, selected)).entries[0].id, published.id);
    assert.equal((await call(owner, shared)).length, 1);
    assert.equal((await call(owner, url)).rows[0][0], "Проверкин И.А.");
    await call(owner, privateUrl, 404);
    await call(owner, privateUrl, 404, "PUT", published);
    await call(owner, privateUrl, 404, "DELETE", published);
    await change(owner, published, false, 404);
    await call(owner, curators, 200, "PUT", assignment);
    await call(owner, curators, 409, "PUT", assignment);
    assert.equal((await call(b, shared)).length, 1);
    assert.equal((await call(b, selected)).entries[0].id, published.id);
    const item = (await call(owner, curators)).assignments.find(
      (a) => a.year === assignment.year && a.group === assignment.group,
    );
    const revoke = () =>
      call(owner, curators, 200, "PUT", {
        ...assignment,
        revision: item.revision,
        userId: "",
      });
    if (grade) {
      const transfer = shared + "/transfer";
      const dest = {
        ...blankSemester("2026/27"),
        ...base,
        term: 1,
        curator: "Тест",
        students: [
          { name: "Другой А.А.", marks: ["3"], excused: 1, unexcused: 0 },
          { name: "Проверкин И.А.", marks: [""], excused: 0, unexcused: 0 },
        ],
      };
      const ownTarget = await call(
        owner,
        "/semester-sheets",
        201,
        "POST",
        dest,
      );
      assert.deepEqual(
        (await call(owner, transfer, 200, "POST", ownTarget)).sources,
        [],
      );
      const saveDraft = (s) => call(b, "/semester-sheets", 201, "POST", s);
      const { id, revision } = await saveDraft(dest);
      const lookup = { id, revision };
      const { sources, review } = await call(b, transfer, 200, "POST", lookup);
      assert.deepEqual(review.changes, [{ r: 1, col: 0, mark: "5" }]);
      assert.equal(sources.length, 1);
      assert.equal(
        (await call(b, "/semester-sheets/" + id)).students[1].marks[0],
        "",
      );
      const apply = { ...lookup, selection: sources, apply: true };
      await call(a, transfer, 404, "POST", apply);
      await call(b, transfer, 409, "POST", {
        ...apply,
        selection: [{ id: sources[0].id, revision: 0 }],
      });
      for (const alt of [
        { term: 2 },
        { year: "2025/26" },
        { group: "ТЕСТ-2026" },
      ]) {
        const other = await saveDraft({ ...dest, ...alt });
        assert.deepEqual(
          (await call(b, transfer, 200, "POST", other)).sources,
          [],
        );
        await call(b, transfer, 409, "POST", { ...apply, id: other.id });
      }
      const { saved } = await call(b, transfer, 200, "POST", apply);
      assert.deepEqual(
        saved.students.map((s) => s.marks[0]),
        ["3", "5"],
      );
      assert.equal(saved.students[0].excused, 1);
      assert.equal((await call(a, privateUrl)).revision, published.revision);
      await call(b, transfer, 409, "POST", apply);
      await revoke();
      await call(b, transfer, 409, "POST", {
        ...apply,
        revision: saved.revision,
      });
      await call(b, url, 404);
    } else await revoke();
    await call(owner, curators, 200, "PUT", assignment);
    const preview = await call(b, url);
    assert.equal(preview.rows[0][0], "Проверкин И.А.");
    assert.equal(JSON.stringify(preview).includes("Александрович"), false);
    await call(b, privateUrl, 404);
    await call(b, privateUrl, 404, "PUT", published);
    await call(b, privateUrl, 404, "DELETE", published);
    const hidden = await change(a, published, false);
    await call(owner, url, 404);
    assert.deepEqual((await call(owner, selected)).entries, []);
    await call(b, url, 404);
    const again = await change(a, hidden, true);
    await call(a, privateUrl, 200, "PUT", {
      ...again,
      ...(grade ? { date: "" } : { hours: null }),
    });
    await call(b, url, 404);
    assert.deepEqual(await call(b, shared), []);
    assert.deepEqual((await call(b, selected)).entries, []);
    const last = (await call(owner, curators)).assignments.find(
      (a) => a.group === assignment.group && a.year === assignment.year,
    );
    await call(owner, curators, 200, "PUT", {
      ...assignment,
      userId: "",
      revision: last.revision,
    });
  }
});

test("empty marks, missing tickets, missing attendance and incomplete module protocols stay private", () => {
  const sheet = {
    ...blankSheet("Педагог"),
    group: "1",
    specialty: "Профессия",
    subjects: ["Предмет"],
    date: "2026-12-10",
    rows: [{ name: "Студент А.А.", grade: "", ticket: "" }],
  };
  const missing = () => missingForPublication("grade", sheet);
  assert.ok(missing().length);
  sheet.rows[0].grade = "5";
  assert.ok(missing().length);
  sheet.rows[0].ticket = "1";
  assert.deepEqual(missing(), []);
  sheet.subjects = ["ПМ.01 Модуль"];
  assert.ok(missing().length);
  const term = {
    ...blankSemester("2026/27"),
    group: "1",
    specialty: "Специальность",
    course: "1",
    curator: "Куратор",
    start: "2026-09-01",
    end: "2026-12-10",
    hours: 100,
    subjects: ["Предмет"],
    students: [
      { name: "Студент А.А.", marks: [""], excused: null, unexcused: 0 },
    ],
  };
  assert.equal(missingForPublication("semester", term).length, 2);
});

test("Н/А completes an exam without a ticket or module result and transfers as a status", () => {
  const sheet = {
    ...blankSheet("Педагог"), group: "1", specialty: "Специальность",
    subjects: ["ОП.01 Право"], date: "2026-12-10",
    rows: [{name: "Примеров Иван Иванович", grade: "unattested", ticket: ""}],
  };
  assert.deepEqual(missingForPublication("grade", sheet), []);
  const term = {subjects: sheet.subjects, students: [{name: "Примеров И.И.", marks: [""]}]};
  const result = semesterTransfer(term, [sheet]);
  assert.deepEqual(result.students[0].marks, ["н/а"]);
  assert.deepEqual(result.review.issues, []);
  assert.deepEqual(missingForPublication("grade", {
    ...sheet, subjects: ["ПМ.01 Модуль"], chair: "Председатель", deputy: "Заместитель",
  }), []);
});

test("transfer respects existing marks, subject codes, duplicates, conflicting full names and statuses", () => {
  const students = [
    "Первый И.И.",
    "Второй П.П.",
    "Третий В.В.",
    "Четвертый Г.Г.",
    "Пятый И.И.",
    "Шестой С.С.",
    "Шестой С.С.",
    "Седьмой Антон Александрович",
    "Восьмой В.В.",
  ];
  const target = {
    subjects: ["ОП.01 Право", "ОП.02 Право"],
    students: students.map((name, i) => ({
      name,
      marks: [i === 0 ? "3" : "", ""],
    })),
  };
  const source = {
    type: "exam",
    subjects: ["ОП 01 Право*"],
    rows: students.map((name, i) => ({
      name: i === 7 ? "Седьмой Андрей Александрович" : name,
      grade: ["5", "excluded", "absent", "pass", "fail", "5", "4", "3", "4"][i],
    })),
  };
  const conflict = { ...source, rows: [{ name: students[8], grade: "5" }] };
  const { students: filled, review } = semesterTransfer(target, [
    source,
    conflict,
  ]);
  assert.deepEqual(
    filled.map((s) => s.marks[0]),
    ["3", "н/д", "н/я", "зачт.", "н/зач.", "", "", "", ""],
  );
  assert.ok(filled.every((s) => s.marks[1] === ""));
  assert.equal(review.issues.length, 5);
  assert.equal(review.changes.length, 4);
  assert.equal(review.gaps[0].rows.length, 4);
  for (const subjects of [
    ["Право"],
    ["ОП.03 Право"],
    ["ОП.01 Право", "ОП.02 Право"],
  ])
    assert.equal(
      semesterTransfer(target, [{ ...source, subjects }]).review.changes.length,
      0,
    );
  const ambiguous = ["Иван Иванович", "Илья Иванович"].map((name) => ({
    ...source,
    rows: [{ name: "Первый " + name, grade: "5" }],
  }));
  assert.match(
    semesterTransfer(target, ambiguous).review.issues[0].reason,
    /ФИО/,
  );
  assert.equal(target.students[1].marks[0], "");
});

test("administrative catch-up publishes only complete unchanged active college sheets in the selected period", async (t) => {
  const storageDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "register-publish-"),
  );
  const app = createApp({ storageDir });
  t.after(async () => {
    await app.close();
    fs.rmSync(storageDir, { recursive: true, force: true });
  });
  const owner = await app.service.setup({
    setupCode: app.store.meta("setupSecret"),
    login: "owner",
    name: "Владелец",
    password: "local-only",
  });
  const teacher = await app.service.acceptInvite({
    invitation: app.service.invite(owner.user).invitation,
    login: "teacher",
    name: "Автор ведомости",
    password: "local-test",
  });
  const put = (key, changes = {}) =>
    app.store.put("grade_sheet", key, teacher.user.id, {
      ...grade,
      ...changes,
    });
  const grade = {
    ...blankSheet("Преподаватель"),
    group: "1-ТД-24",
    specialty: "Профессия",
    type: "differentiated",
    subjects: ["ОП.10 Право"],
    date: "2026-12-20",
    rows: [{ name: "Тестов П.П.", grade: "4", ticket: "" }],
  };
  put("ready");
  put("legacy", { published: true });
  put("withdrawn", { published: false });
  put("earlier");
  app.store.audit(teacher.user.id, "sheet.withdrawn", "earlier");
  put("incomplete", {
    rows: [{ name: "Проверкин А.А.", grade: "", ticket: "" }],
  });
  put("unknown", { group: "ПРОВЕРКА" });
  put("summer", { date: "2027-06-18" });
  put("last", { date: "2025-12-18" });
  put("edited");
  app.store.put("semester_sheet", "term", teacher.user.id, {
    ...blankSemester("2026/27"),
    group: grade.group,
    specialty: "Профессия",
    course: "3",
    term: 1,
    start: "2026-09-01",
    end: "2026-12-30",
    curator: "Куратор",
    hours: 100,
    subjects: ["Дисциплина"],
    students: [{ name: "Тестов П.П.", marks: ["4"], excused: 0, unexcused: 0 }],
  });
  const backup = await app.store.backup();
  put("edited", { number: "1" });
  put("new");
  const run = () => publishCompleted(storageDir, backup, "2026/27", 1);
  const result = run();
  assert.equal(result.grade, 1);
  assert.equal(result.semester, 1);
  assert.equal(result.withdrawn, 2);
  assert.equal(result.incomplete, 1);
  assert.equal(result.groups, 1);
  assert.equal(app.store.get("semester_sheet", "term").published, true);
  const saved = app.store.get("grade_sheet", "ready");
  assert.deepEqual(saved.rows, grade.rows);
  assert.equal(saved.owner, teacher.user.id);
  assert.equal(saved.published, true);
  for (const key of [
    "withdrawn",
    "earlier",
    "incomplete",
    "unknown",
    "summer",
    "last",
    "edited",
    "new",
  ])
    assert.notEqual(app.store.get("grade_sheet", key).published, true);
  assert.equal(run().grade, 0);
  assert.equal(app.store.get("grade_sheet", "ready").revision, saved.revision);
});
