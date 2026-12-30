import {
  programType,
  nextPeriod,
  newStudent,
  result,
} from "../shared/scholarships.mjs";
import { combineRoster, scholarshipDocx } from "../server/scholarships.mjs";
import { unzipSync, strFromU8 } from "fflate";
import ExcelJS from "exceljs";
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
  const draft = await call(b, base, 200, "POST", { ...sheet, published: true });
  const access = base + "/access",
    shared = base + "/shared";
  const grant = { group, year, userId: a.user.id, enabled: true };
  const publish = (actor, entry, published, status = 200) =>
    call(actor, base + "/" + entry.id + "/publication", status, "PUT", {
      published,
      revision: entry.revision,
    });
  const readerUrl = (entry, file = "") =>
    shared + "/" + entry.id + file + "?revision=" + entry.revision;
  await call(null, access, 401);
  await call(a, access, 403);
  await call(a, access, 403, "PUT", grant);
  await call({ ...owner, csrf: "" }, access, 403, "PUT", grant);
  await call(owner, access, 200, "PUT", grant);
  await call(owner, access, 409, "PUT", grant);
  assert.deepEqual(await call(a, shared), []);
  await call(a, readerUrl(draft), 404);
  await call(a, readerUrl(draft, "/word"), 404);
  await call(a, readerUrl(draft, "/xlsx"), 404);
  await publish(a, draft, true, 404);
  const saved = await publish(b, draft, true);
  await publish(b, draft, false, 409);
  const second = await publish(
    b,
    await call(b, base, 200, "POST", { ...sheet, group: "1-ПКД-24" }),
    true,
  );
  const last = await publish(
    b,
    await call(b, base, 200, "POST", { ...sheet, year: "2025/26" }),
    true,
  );
  await call(a, readerUrl(second), 404);
  await call(a, readerUrl(last, "/word"), 404);
  assert.deepEqual(
    (await call(a, shared)).map((r) => r.id),
    [saved.id],
  );
  const view = await call(a, readerUrl(saved));
  const sharedExport = (suffix) => fetch(
    "http://127.0.0.1:" + server.address().port + API + readerUrl(saved, suffix),
    { headers: { Cookie: "constructor_session=" + a.token } },
  );
  const excel = await sharedExport("/xlsx");
  assert.equal(excel.status, 200);
  assert.match(excel.headers.get("cache-control"), /no-store/u);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await excel.arrayBuffer());
  const page = book.worksheets[0];
  assert.equal(book.worksheets.length, 1);
  assert.equal(page.columnCount, 6);
  assert.equal(page.pageSetup.printArea, "A1:F9");
  assert.equal(page.pageSetup.fitToHeight, 1);
  assert.equal(page.getCell("B6").text, fullNames[0]);
  assert.equal(page.getCell("D7").text, "+");
  assert.equal(page.getCell("F7").text, "отказ от стипендии");
  assert.match(page.getCell("A9").text, /Куратор/u);
  assert.equal(view.students[1].orphan, "+");
  assert.equal(view.students[0].note, "отличник");
  assert.ok(!JSON.stringify(view).includes("marks"));
  assert.ok(!("source" in view));
  const file = await fetch(
    "http://127.0.0.1:" +
      server.address().port +
      API +
      readerUrl(saved, "/word"),
    { headers: { Cookie: "constructor_session=" + a.token } },
  );
  assert.equal(file.status, 200);
  assert.equal(
    Buffer.from(await file.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    "PK",
  );
  const [entry] = (await call(owner, access)).grants;
  await call(owner, access, 200, "PUT", { ...entry, enabled: false });
  await call(a, readerUrl(saved), 404);
  await call(a, readerUrl(saved, "/word"), 404);
  await call(a, readerUrl(saved, "/xlsx"), 404);
  await call(owner, access, 200, "PUT", grant);
  await call(owner, access, 409, "PUT", { ...entry, enabled: false });
  const incomplete = await call(b, base, 200, "POST", {
    ...sheet,
    curator: "",
  });
  await publish(b, incomplete, true, 400);
  const withdrawn = await publish(b, last, false);
  await call(owner, readerUrl(withdrawn), 404);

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
  assert.deepEqual(await call(a, shared), []);
  await call(a, readerUrl(saved, "/word"), 404);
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
  assert.match(xml, /ОБРАТИТЬ ВНИМАНИЕ/u);
  const print = strFromU8(unzipSync(scholarshipDocx(sheet, { formOnly: true }))["word/document.xml"]);
  assert.doesNotMatch(print, /ОБРАТИТЬ ВНИМАНИЕ|pageBreakBefore/u);
  assert.match(print, /Куратор/u);
  assert.match(print, /w:keepNext/u);
  assert.equal(print.match(/<w:cantSplit\/>/gu).length, 5);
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
  for (const marks of ["5 2", "5 н/а", "5 Н/А", "5 н/зач."])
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
