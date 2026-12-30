import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { load } from "cheerio";
import ExcelJS from "exceljs";
import { printTableWorkbook } from "../server/print-table-workbook.mjs";
import { createApp, API } from "../server/index.mjs";
import {
  gradesLine,
  results,
  hoursLine,
  loadTotals,
  annualRows,
  reportTables,
  problems,
  reviewReport,
} from "../shared/teacher-reports.mjs";
import { exportReport, validateReport } from "../server/teacher-reports.mjs";
const setupBook = () => {
  const hours = [1, 2].map((n) =>
    hoursLine(n, "1-ТД-24", "ОП.03 Технология & учёт"),
  );
  hours[0].tariff = 30;
  hours[0].months[0] = [12, 2, 4];
  hours[0].months[1] = [20, null, null];
  hours[0].replacement = "По вакансии";
  hours[1].tariff = 20.5;
  hours[1].months[5] = [20.5, null, null];
  const grades = [1, 2].map((term) => ({
    ...gradesLine(term, "1-ТД-24", "ОП.03"),
    counts: [0, 3, 7, 2, 2],
    total: 14,
  }));
  return {
    year: 2026,
    teacher: "Проверка <A> & {year}",
    secretary: "Секретарь",
    revision: null,
    hours,
    grades,
  };
};
test("semester totals reconcile actual hours once across annual tables and replacement notes", () => {
  const b = setupBook();
  assert.deepEqual(loadTotals(b.hours), {
    tariff: 50.5,
    actual: 52.5,
    removed: 2,
    replacement: 4,
    difference: 0,
  });
  const [bySubject, byGroup] = annualRows(b.hours);
  assert.deepEqual(bySubject.rows[0], [
    "ОП.03 Технология & учёт",
    "50,5",
    "2",
    "4 По вакансии",
    "52,5",
  ]);
  assert.equal(bySubject.footer.at(-1), byGroup.footer.at(-1));
  assert.equal(byGroup.rows.length, 1);
  assert.deepEqual(byGroup.rows[0].slice(2), [
    "12",
    "20",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "20,5",
    "52,5",
  ]);
  assert.equal(reportTables(b, "term", 1)[0].footer.at(-1), "32");
  b.hours.push({ ...hoursLine(1, "1-ТД-24", "Экзамен по ПМ"), tariff: 12 });
  assert.equal(loadTotals(b.hours).difference, null);
  assert.equal(
    annualRows(b.hours)[0].rows.find((r) => r[0] === "ЭКЗАМЕН")[1],
    "12",
  );
  b.hours[0].months[0][2] = 13;
  assert.equal(problems(b, "term", 1).length, 1);
  assert.throws(() => exportReport(b, "year", 1), /превышают/u);
});
test("the second semester shows the annual total only after hours are recorded in both terms", () => {
  const b = setupBook();
  b.hours[0].months.forEach((m) => m.fill(null));
  const xml = () =>
    strFromU8(unzipSync(exportReport(b, "term", 2))["word/document.xml"]);
  assert.match(xml(), /Всего за год: ___/u);
  b.hours[0].months[0][0] = 0;
  assert.match(xml(), /Всего за год: 20,5/u);
});
test("student performance percentages use the whole class, keep unclassified results for review", () => {
  const b = setupBook();
  const result = results(b.grades[0]);
  assert.equal(result.quality, "64,3");
  assert.equal(result.pass, "85,7");
  assert.equal(result.cells[14], "14,3");
  const r = gradesLine(
    1,
    "1-ТД-24",
    "МДК 01.01",
    ["5", "4", "2", "н/а", "", "н/я", "зачт."].map((grade, i) => ({
      grade,
      name:
        ["Иванов", "Петров", "Васин", "Никитин", "Белов", "Павлов", "Яковлев"][
          i
        ] + " А.Б.",
    })),
  );
  assert.equal(results(r).missing, 3);
  assert.ok(!("best" in r));
  assert.equal(r.absent, "Никитин А.Б.");
  assert.equal(results(r).recorded, 4);
  assert.equal(results(r).quality, "28,6");
  const draft = { ...b, grades: [r] };
  assert.deepEqual(problems(draft, "grades", 1), []);
  assert.match(reviewReport(draft, "grades", 1).warnings[0], /учтено 4 из 7/u);
  const xml = strFromU8(unzipSync(exportReport(draft, "grades", 1))["word/document.xml"]);
  assert.match(xml, /28,6/u);
  assert.match(xml, /Никитин/u);
  assert.equal(
    results({ ...r, total: 16, counts: [0, 5, 10, 1, 0] }).quality,
    "68,8",
  );
});
test("old and new performance rows keep counts and only print names under Н/А", () => {
  const book = setupBook();
  book.grades[0].best = "Архивная А.Б.";
  for (const row of book.grades) row.absent = "Примеров В.Г., Тестова Д.Е.";
  const saved = validateReport(book);
  assert.equal(saved.grades[0].best, book.grades[0].best);
  assert.ok(!("best" in saved.grades[1]));
  const xml = strFromU8(unzipSync(exportReport(saved, "grades", 0))["word/document.xml"]);
  const $ = load(xml, { xml: true });
  assert.doesNotMatch($.root().text(), /Архивная|которые имеют достаточный и высокий/u);
  $("w\\:tbl").each((_, table) => {
    const rows = $(table).find("w\\:tr");
    const grid = $(table).find("w\\:gridCol").toArray().map((c) => Number($(c).attr("w:w")));
    assert.equal(grid.length, 18);
    assert.equal(grid.reduce((a, b) => a + b, 0), Number($(table).find("w\\:tblW").attr("w:w")));
    rows.each((_, row) => {
      let index = 0;
      $(row).find("w\\:tc").each((_, cell) => {
        const span = Number($(cell).find("w\\:gridSpan").attr("w:val") ?? 1);
        const width = grid.slice(index, index + span).reduce((a, b) => a + b, 0);
        assert.equal(Number($(cell).find("w\\:tcW").attr("w:w")), width);
        index += span;
      });
      assert.equal(index, grid.length);
    });
    assert.deepEqual(
      rows.last().find("w\\:tc").toArray().slice(11).map((c) => $(c).text()),
      ["9", "64,3", "2", "14,3", book.grades[0].absent, "12", "85,7"],
    );
  });
});

test("partial reports print on either semester without converting blanks to results", () => {
  const book = setupBook();
  const row = book.grades[1];
  row.total = 15;
  assert.equal(results(row).missing, 1);
  assert.equal(results(row).pass, "80");
  const xml = term => strFromU8(unzipSync(exportReport(book, "grades", term))["word/document.xml"]);
  assert.match(xml(0), /85,7/u);
  assert.match(xml(0), /60/u);
  assert.match(xml(2), /80/u);
  row.total = 0;
  assert.equal(results(row).pass, "85,7");
  assert.equal(results(row).cells[1], "");
  assert.ok(reviewReport(book, "grades", 2).warnings.length);
  assert.match(xml(2), /85,7/u);
  row.total = 13;
  assert.throws(() => xml(0), /лишних оценок/u);
  row.counts.fill(0);
  assert.equal(results(row).pass, "");
  assert.equal(results(row).quality, "");
  assert.ok(xml(2));
  book.grades.pop();
  assert.throws(() => xml(0), /Добавьте хотя бы одну строку/u);
});

test("Н/А in either source fills the report's non-attested column by name", () => {
  for (const grade of ["unattested", "н/а", "Н/А"]) {
    const line = gradesLine(1, "Группа", "Предмет", [
      { name: "Примеров А.Б.", grade },
      { name: "Учебная И.В.", grade: "4" },
    ]);
    assert.deepEqual(line.counts, [0, 0, 1, 0, 1]);
    assert.equal(line.absent, "Примеров А.Б.");
    assert.equal(results(line).missing, 0);
    assert.equal(results(line).pass, "50");
  }
});

test("Word keeps original header grids, signatures and dynamic rows without external references", () => {
  const b = setupBook();
  for (const [kind, term, columns] of [
    ["term", 1, [16]],
    ["term", 2, [22]],
    ["year", 1, [5, 13]],
    ["grades", 1, [18]],
    ["grades", 2, [18]],
    ["term", 0, [16, 22]],
    ["grades", 0, [18, 18]],
  ]) {
    const archive = unzipSync(exportReport(b, kind, term));
    assert.ok(!Object.keys(archive).some((n) => /customXml|docProps/u.test(n)));
    const xml = strFromU8(archive["word/document.xml"]);
    assert.match(xml, /w:orient="landscape"/u);
    assert.match(xml, /Проверка &lt;A&gt; &amp; \{year\}/u);
    assert.match(xml, /2026-2027/u);
    assert.doesNotMatch(xml, /<!--repeat|<!--end|\{\d+\}/u);
    const $ = load(xml, { xml: true });
    assert.equal($("w\\:sectPr").length, 1);
    assert.deepEqual(
      $("w\\:tbl")
        .toArray()
        .map((t) => $(t).find("w\\:tblGrid w\\:gridCol").length),
      columns,
    );
    if (term === 0) assert.equal($("w\\:pageBreakBefore").length, 1);
    if (kind === "year" || (kind === "term" && term !== 1))
      assert.match(xml, /52,5/u);
    if (kind === "grades") assert.match(xml, /85,7/u);
  }
});
test("Excel print copies preserve Word grids, signed totals and both semester headings", async () => {
  const b = setupBook();
  for (const [mode, term, widths] of [
    ["term", 0, [16, 22]], ["year", 1, [5, 13]], ["grades", 0, [18, 18]],
  ]) {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await printTableWorkbook(exportReport(b, mode, term), mode, term));
    assert.deepEqual(book.worksheets.map((s) => s.columnCount), widths);
    for (const sheet of book.worksheets) {
      assert.equal(sheet.pageSetup.paperSize, 9);
      assert.equal(sheet.pageSetup.fitToWidth, 1);
      assert.equal(sheet.pageSetup.fitToHeight, 1);
      assert.equal(sheet.pageSetup.printArea, "A1:" + sheet.lastColumn.letter + sheet.rowCount);
      const content = sheet.getSheetValues().flat().join(" ");
      assert.match(content, /2026-2027/u);
      assert.match(content, /Проверка <A> & \{year\}/u);
      if (mode === "grades") assert.match(content, /85\.7/u);
    }
  }
});

test("a long non-attestation list continues without clipping or double-counting", async () => {
  const b = setupBook();
  const absent = Array.from({ length: 45 }, (_, i) => "Примеровый" + i + " А.В.").join(", ");
  Object.assign(b.grades[0], { absent, total: 45, counts: [0, 0, 0, 0, 45] });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await printTableWorkbook(exportReport(b, "grades", 1), "grades", 1));
  const sheet = book.worksheets[0];
  const printed = sheet.getColumn("P").values
    .filter((_, r) => r >= 7 && !sheet.getCell(r, 16).isMerged).join("");
  assert.equal(printed, absent);
  assert.equal(sheet.getCell("B7").value, 45);
  assert.equal(sheet.getCell("B8").value, null);
  sheet.eachRow((row) => assert.ok(row.height < 409));
});

test("report data is scoped by teacher and year, with conflict protection and checked exports", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gkts-report-test-"));
  const app = createApp({ storageDir: dir });
  const server = app.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const owner = await app.service.setup({
    setupCode: app.store.meta("setupSecret"),
    login: "test-reports",
    name: "Проверка",
    password: "Local-isolated-987",
  });
  const { invitation } = app.service.invite(
    app.service.authenticate(owner.token),
    { name: "Педагог" },
  );
  const teacher = await app.service.acceptInvite({
    invitation,
    login: "report-teacher",
    password: "Local-isolated-654",
  });
  const actor = app.service.authenticate(teacher.token);
  app.store.put("semester_sheet", "report_test", actor.id, {
    year: "2026/27",
    term: 1,
    group: "1-ТД-24",
    subjects: ["ОП.02"],
    students: [{ name: "Тестов А.А.", marks: ["5"] }],
  });
  app.store.put("grade_sheet", "report_grade", actor.id, {
    date: "2027-03-01",
    group: "1-ТД-24",
    type: "exam",
    subjects: ["ОП.03"],
    rows: [{ name: "Тестов А.А.", grade: "absent" }],
  });
  const call = (session, suffix = "", data) =>
    fetch(
      "http://127.0.0.1:" +
        server.address().port +
        API +
        "/teacher-reports" +
        suffix,
      {
        method: data ? "PUT" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(session && {
            Cookie: "constructor_session=" + session.token,
            "X-CSRF-Token": session.csrf,
          }),
        },
        body: data && JSON.stringify(data),
      },
    );
  assert.equal((await call(null, "/2026")).status, 401);
  const b = setupBook();
  assert.throws(() =>
    validateReport({ ...b, grades: [{ ...b.grades[0], total: -1 }] }),
  );
  assert.throws(() =>
    validateReport({ ...b, hours: [{ ...b.hours[0], months: [] }] }),
  );
  assert.equal((await call(teacher, "/2026", b)).status, 200);
  assert.equal((await call(teacher, "/2026", b)).status, 409);
  assert.equal(
    (await call(teacher, "/2026", { ...b, revision: 0 })).status,
    200,
  );
  const saved = (await (await call(teacher, "/2026")).json()).data;
  assert.equal(saved.book.revision, 1);
  assert.equal(saved.sources.length, 2);
  assert.ok(!("best" in saved.sources[0].data));
  assert.deepEqual(saved.sources[0].data.counts, [0, 0, 0, 1, 0]);
  assert.equal(results(saved.sources[1].data).missing, 1);
  assert.deepEqual(
    (await (await call(owner, "/2026")).json()).data.sources,
    [],
  );
  assert.deepEqual(
    (await (await call(teacher, "/2025")).json()).data.book.hours,
    [],
  );
  const suffix = "/2026/docx?mode=year&term=1&revision=";
  assert.equal((await call(owner, suffix + 1)).status, 404);
  assert.equal((await call(teacher, suffix + 0)).status, 409);
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  for (const [i, slot] of ids.entries()) {
    const path = "/2026?book=" + slot;
    const department = { ...b, title: "Отделение " + (i + 2), teacher: "Пример " + i };
    assert.equal((await call(teacher, path, department)).status, 200);
    assert.equal((await call(teacher, path, department)).status, 409);
    assert.equal((await call(owner, path)).status, 404);
    const doc = "/2026/docx?mode=year&term=1&revision=0&book=" + slot;
    assert.equal((await call(owner, doc)).status, 404);
    const file = await call(teacher, doc);
    assert.equal(file.status, 200);
    const xml = strFromU8(unzipSync(new Uint8Array(await file.arrayBuffer()))["word/document.xml"]);
    assert.ok(xml.includes(department.teacher));
    assert.ok(!xml.includes(department.title));
  }
  assert.equal((await call(teacher, "/2026?book=../bad")).status, 400);
  const items = (await (await call(teacher, "?catalog=1")).json()).data;
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(i => i.slot).sort(), ["", ...ids].sort());
  assert.deepEqual((await (await call(teacher)).json()).data, [2026]);
  assert.deepEqual((await (await call(owner, "?catalog=1")).json()).data, []);
  assert.equal((await (await call(teacher, "/2026?book="+ids[0])).json()).data.book.title, "Отделение 2");
  const file = await call(teacher, suffix + 1);
  assert.equal(file.status, 200);
  assert.match(file.headers.get("cache-control"), /no-store/);
  assert.ok(
    unzipSync(new Uint8Array(await file.arrayBuffer()))["word/document.xml"],
  );
  b.grades[0].total = 15;
  const partial = await call(teacher, "/2026", { ...b, revision: 1 });
  assert.equal(partial.status, 200);
  for (const term of [0, 1]) {
    const path = "/2026/docx?mode=grades&term=" + term + "&revision=";
    assert.equal((await call(teacher, path + 1)).status, 409);
    assert.equal((await call(owner, path + 2)).status, 404);
    const exported = await call(teacher, path + 2);
    const excelPath = path.replace("/docx", "/xlsx");
    assert.equal((await call(teacher, excelPath + 1)).status, 409);
    assert.equal((await call(owner, excelPath + 2)).status, 404);
    const excel = await call(teacher, excelPath + 2);
    assert.equal(excel.status, 200);
    assert.match(excel.headers.get("cache-control"), /no-store/u);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await excel.arrayBuffer());
    assert.equal(workbook.worksheets.length, term ? 1 : 2);
    assert.equal(workbook.worksheets[0].getCell("R7").value, 80);
    assert.equal(exported.status, 200);
    const xml = strFromU8(unzipSync(new Uint8Array(await exported.arrayBuffer()))["word/document.xml"]);
    assert.match(xml, /80/u);
  }
});
