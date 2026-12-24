import {
  programType,
  nextPeriod,
  newStudent,
  result,
} from "../shared/scholarships.mjs";
import { combineRoster, scholarshipDocx } from "../server/scholarships.mjs";
import { unzipSync, strFromU8 } from "fflate";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { createApp, API } from "../server/index.mjs";

test("scholarship sources respect curator assignments and working lists remain private", async (t) => {
  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "stipend-test-"));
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
          : { "Content-Type": "application/json" },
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

  const { store } = app,
    author = a.user;
  const group = "1-ТД-24",
    year = "2026/27";
  const fullNames = [
    "Примерова Анна Петровна",
    "Образцов Иван Викторович",
    "Учебная Яна Игоревна",
  ];
  store.put("grade_roster", "grade_roster:college:1ТД24", "college", {
    group,
    names: ["Примерова А.П.", "Образцов И.В.", "Учебная Я.И."],
    fullNames,
  });
  const semester = {
    group,
    year,
    term: 1,
    course: "3",
    curator: "Примеров А. В.",
    start: "2026-09-01",
    end: "2026-12-25",
    hours: 172,
    subjects: ["История", "Технология", "Практика"],
    specialty: "38.02.08 Торговое дело",
    published: true,
    students: [
      {
        name: "Учебная Я.И.",
        marks: ["5", "4", "4"],
        excused: 0,
        unexcused: 0,
      },
      {
        name: "Примерова А.П.",
        marks: ["5", "5", "5"],
        excused: 0,
        unexcused: 0,
      },
      {
        name: "Образцов И.В.",
        marks: ["3", "5", "5"],
        excused: 0,
        unexcused: 0,
      },
    ],
  };
  store.put("semester_sheet", "semester_1", author.id, semester);
  const base = "/scholarships",
    prepare =
      base +
      "/prepare?group=" +
      encodeURIComponent(group) +
      "&source=semester_1";
  await call(null, base, 401);
  await call(b, prepare, 404);
  await call(owner, prepare, 404);
  await call(owner, "/shared-sheets/curators", 200, "PUT", {
    group,
    year,
    userId: b.user.id,
    revision: null,
  });
  const { sheet, unmatched } = await call(b, prepare);
  assert.equal(sheet.term, 2);
  assert.equal(sheet.year, year);
  assert.equal(sheet.program, "specialty");
  assert.deepEqual(unmatched, []);
  assert.deepEqual(
    sheet.students.map((x) => x.name),
    fullNames,
  );
  assert.deepEqual(
    sheet.students.map((x) => result(sheet, x).academic),
    ["+", "-", "+"],
  );
  assert.equal(result(sheet, sheet.students[0]).note, "отличник");
  sheet.students[1].note = "отказ от стипендии";
  sheet.students[1].autoNote = false;
  sheet.students[1].orphan = "+";
  const saved = await call(b, base, 200, "POST", sheet);
  assert.equal(
    (await call(b, base + "/" + saved.id)).students[1].note,
    "отказ от стипендии",
  );
  assert.deepEqual((await call(a, base)).sheets, []);
  await call(a, base + "/" + saved.id, 404);
  await call(a, base, 404, "POST", saved);
  await call(a, base + "/" + saved.id, 404, "DELETE", {
    revision: saved.revision,
  });
  const edited = await call(b, base, 200, "POST", {
    ...saved,
    students: saved.students.slice(1),
  });
  assert.equal(edited.students.length, 2);
  await call(b, base, 409, "POST", saved);
  await call(b, base + "/" + saved.id, 409, "DELETE", {
    revision: saved.revision,
  });
  await call(b, base + "/" + saved.id, 200, "DELETE", {
    revision: edited.revision,
  });
  assert.equal(store.get("semester_sheet", "semester_1").students.length, 3);
  store.put("semester_sheet", "semester_1", author.id, {
    ...semester,
    published: false,
  });
  await call(b, prepare, 404);
  const xml = strFromU8(
    unzipSync(scholarshipDocx({ ...sheet, curator: "А & Б" }))[
      "word/document.xml"
    ],
  );
  assert.ok(
    xml.includes("А &amp; Б") &&
      xml.includes("Примерова Анна Петровна") &&
      xml.includes("отличник") &&
      xml.includes("отказ от стипендии") &&
      !xml.includes("{{"),
  );
  assert.equal(xml.match(/<w:tr>/g).length, 5);
  assert.equal(xml.match(/<w:gridCol /g).length, 6);
  assert.ok(!xml.includes("Общежитие") && !xml.includes("Учебная Я.И."));
});
test("scholarship grade suggestions, empty or mixed results and manual decisions", () => {
  const r = { ...newStudent("Тест"), marks: "3 4 5" };
  for (const g of ["1-ПК-24а", "ОБМ-25", "ОБ-26"])
    assert.equal(result({ program: programType(g) }, r).academic, "+");
  for (const g of ["1-ПКД-24", "ТДМ-23", "1-ТД-24"])
    assert.equal(result({ program: programType(g) }, r).academic, "-");
  assert.equal(result({}, r).academic, "");
  for (const marks of ["", "5 пропуск", "зачт.", "5 н/я", "5 н/д"])
    assert.equal(result({}, { ...r, marks }).academic, "");
  for (const marks of ["5 2", "5 н/а", "5 н/зач."])
    assert.equal(result({}, { ...r, marks }).academic, "-");
  assert.equal(result({ expected: 3 }, { ...r, marks: "5 5" }).academic, "");
  assert.equal(
    result({ course: "1", term: 1 }, { ...r, marks: "5", orphan: "+" })
      .academic,
    "",
  );
  assert.equal(
    result({ program: "specialty" }, { ...r, academic: "+" }).academic,
    "+",
  );
  assert.deepEqual(nextPeriod("2026/27", 2), { year: "2027/28", term: 1 });
  const names = ["Тестов Игорь Александрович", "Тестов Иван Александрович"];
  const { unmatched, students } = combineRoster(names, [
    { name: "Тестов И.А.", marks: ["5"] },
  ]);
  assert.equal(unmatched.length, 1);
  assert.ok(students.every((s) => !s.marks));
});
