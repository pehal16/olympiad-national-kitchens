import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
import { moveRow } from "../shared/grade-roster.mjs";
import { load } from "cheerio";
import { blankDocx } from "../server/grade-blank-data.mjs";
import { formLayouts } from "../server/grade-blank-layout.mjs";
import { createApp, API } from "../server/index.mjs";
import {
  blankSheet,
  readRoster,
  readGrades,
  readTicketGrades,
  gradeLabel,
  gradeOptions,
  gradeWords,
  sheetSummary,
  numberWords,
  SHEET_TYPES,
  hasSheetTemplate,
} from "../shared/grade-sheet.mjs";
import { validateSheet, sheetDocx, sheetPdf } from "../server/grade-sheets.mjs";

test("changing a student position keeps complete rows, even with identical names", () => {
  const first = { name: "А. А.", grade: "5", ticket: "2", competency: "да" };
  const second = { name: "А. А.", marks: ["4", "3"], excused: 5, unexcused: 1 };
  const last = { name: "Б. Б.", academic: "+", note: "отличник", autoNote: false };
  const rows = [first, second, last];
  const down = moveRow(rows, 0, 2);
  assert.deepEqual(down, [second, last, first]);
  assert.equal(down[2], first);
  assert.deepEqual(rows, [first, second, last]);
  assert.deepEqual(moveRow(down, 2, 0), rows);
  assert.deepEqual(moveRow(["А", "Б", "В"], 2, 1), ["А", "В", "Б"]);
  for (const invalid of [-1, 0, 0.5, NaN, 3]) assert.equal(moveRow(rows, 0, invalid), rows);
  assert.equal(moveRow(rows, 3, 1), rows);
});

test("rosters, grade words and template-specific states preserve exact student order", () => {
  assert.deepEqual(
    readRoster("1. Иванов Иван Иванович\n2\tПетрова Анна Сергеевна\t5"),
    ["Иванов Иван Иванович", "Петрова Анна Сергеевна"],
  );
  assert.throws(() => readRoster("Иванов Иван\nиванов иван"), /одинаковые/u);
  assert.deepEqual(readGrades("5\n4\nн/я", "exam"), ["5", "4", "absent"]);
  assert.throws(() => readGrades("5", "credit"), /Неизвестная/u);
  assert.equal(gradeLabel("3"), "3 (удовлетворительно)");
  assert.equal(numberWords(101), "сто один");
  assert.equal(numberWords(200), "двести");
  assert.throws(
    () => validateSheet({ ...blankSheet(), date: "2026-02-31" }),
    /дату/u,
  );
  assert.throws(
    () => validateSheet({ ...blankSheet(), date: "2026-99-99" }),
    /дату/u,
  );
  for (const [type] of SHEET_TYPES) {
    const sheet = validateSheet({
      ...blankSheet("Проверочный Преподаватель"),
      type,
      group: "ТЕСТ-26",
      subjects: ["Дисциплина <тест>", "Вторая дисциплина"],
      rows: [
        {
          name: "Проверочный Студент Иванович",
          grade: type === "credit" ? "pass" : "5",
          ticket: "7",
        },
      ],
    });
    if (!hasSheetTemplate(type)) {
      assert.throws(() => sheetDocx(sheet), /исходный бланк/u);
      continue;
    }
    const doc = strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]);
    const contents = load(doc, { xml: true })("w\\:t").text();
    assert.match(contents, /Проверочный С\. И\.|Проверочный Студент Иванович/u);
    assert.ok(contents.includes(type === "credit" ? "зачтено" : "5 (отлично)"));
    assert.ok(contents.includes("Вторая дисциплина"));
    assert.match(contents, /Дисциплина <тест>/u);
  }
});

test("Н/А is an explicit grade, distinct from a missing result, absence or non-admission", () => {
  const variants = [
    "Н/А", "н\\а", "н.а.", "н / а", "Н/A", "N/A", "неаттестация",
    "неатестация", "не аттестована", "не аттестован",
  ];
  for (const [type] of SHEET_TYPES) {
    assert.ok(gradeOptions(type).some(([key, text]) => key === "unattested" && text === "Н/А"));
    assert.deepEqual(
      readGrades(variants.join("\n"), type, variants.length),
      variants.map(() => "unattested"),
    );
  }
  assert.equal(gradeWords("unattested"), "не аттестован");
  assert.equal(gradeLabel("unattested"), "Н/А");
  assert.deepEqual(readTicketGrades("№ 17А н / а\n—\tН/А\n2;5\n12 не аттестован", "exam", 4), {
    tickets: ["17А", "", "2", "12"],
    grades: ["unattested", "unattested", "5", "unattested"],
  });
  assert.throws(() => readGrades("н/а\nн/а 5", "credit"), /строке 2/u);
  const summary = sheetSummary({
    rows: ["unattested", "excluded", "absent", "", "2"].map((grade) => ({ name: grade, grade })),
  });
  assert.equal(summary.counts.unattested, 1);
  assert.equal(summary.counts["2"], 1);
  assert.equal(summary.counts.absent, 1);
  assert.deepEqual(summary.absent, ["unattested", "absent"]);
  assert.equal(summary.admitted, 4);
  assert.equal(summary.missing, 1);
});

test("all supplied assessment blanks and the module protocol print Н/А in Word and PDF", async () => {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  for (const [type] of SHEET_TYPES) {
    const sheet = validateSheet({
      ...blankSheet("Проверяющий А.Б."),
      type,
      subjects: type === "qualification" ? ["ПМ.01 Практика"] : ["Учебная дисциплина"],
      rows: [
        { name: "Лин Анна Викторовна", grade: "unattested", ticket: "" },
        { name: "Рой Иван Петрович", grade: "absent", ticket: "" },
      ],
    });
    const xml = strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]);
    const word = load(xml, { xml: true })("w\\:t").text();
    const footer = /два,\s*Лин[^,]*,\s*Рой/u;
    assert.match(word, /Н\/А/u, type);
    assert.match(word, footer, type);
    const task = getDocument({ data: new Uint8Array(await sheetPdf(sheet)), verbosity: 0 });
    try {
      const pdf = await task.promise;
      let text = "";
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        text += (await page.getTextContent()).items.map((item) => item.str).join("");
      }
      assert.match(text, /Н\/А/u, type);
      assert.match(text, footer, type);
    } finally {
      await task.destroy();
    }
  }
});

test("a long list of non-attestations still prints with its count in the footer", async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    name: "Проверочный" + (i + 1) + " Иван Петрович", grade: i ? "unattested" : "", ticket: "",
  }));
  for (const type of Object.keys(formLayouts)) {
    const sheet = { ...blankSheet(), type, rows };
    const xml = strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]);
    const text = load(xml, { xml: true })("w\\:t").text();
    assert.equal(text.match(/Н\/А/gu)?.length, 29, type);
    assert.ok(text.includes("двадцать девять"), type);
    assert.equal((await PDFDocument.load(await sheetPdf(sheet))).getPageCount(), 1, type);
  }
});

test("professional module exams use the commission protocol for preview, PDF and Word", async () => {
  const subject = "ПМ.03 Приготовление холодных блюд и кулинарных изделий";
  const draft = {
    ...blankSheet(),
    group: "УЧЕБНАЯ-26",
    subjects: [subject],
    chair: "Проверочный А.Б.",
    deputy: "Проверочная В.Г.",
    teachers: ["Членов Д.Е."],
    rows: [
      { name: "Проверочный Студент Иванович", grade: "5", ticket: "73", competency: "mastered" },
      { name: "Проверочная Студентка Ивановна", grade: "2", ticket: "", competency: "not-mastered" },
    ],
  };
  assert.equal(hasSheetTemplate("qualification", [subject]), true);
  assert.equal(hasSheetTemplate("qualification", ["СГ.02 Иностранный язык"]), false);
  for (const [type, subjects] of [["exam", [subject]], ["qualification", ["Э.03 Экзамен по модулю — " + subject]]]) {
    const sheet = validateSheet({ ...draft, type, subjects });
    const data = unzipSync(sheetDocx(sheet));
    assert.equal(data["docProps/core.xml"], undefined);
    const word = load(strFromU8(data["word/document.xml"]), { xml: true });
    const text = word("w\\:t").map((_, el) => word(el).text()).get().join(" ");
    for (const expected of ["ПРОТОКОЛ", "Председатель комиссии", "Освоен", "Не освоен",
      "5 (отлично)", "2 (неудовлетворительно)", "УЧЕБНАЯ-26", "ПМ.03", "Проверочный А.Б."])
      assert.ok(text.includes(expected), expected);
    assert.ok(!text.includes("73"));
    const pdf = await PDFDocument.load(await sheetPdf(sheet));
    assert.equal(pdf.getPageCount(), 2);
  }
  assert.throws(() => validateSheet({ ...draft, rows: [{ ...draft.rows[0], competency: "unchecked" }] }), /освоения/u);
});

test("long commission and module text wraps at fourteen points in both exports", async () => {
  const moduleTitle =
    "ПМ.03 " +
    "Подготовка, организация и контроль работы учебной мастерской. ".repeat(5) +
    "Итоговый раздел";
  const members = Array.from(
    { length: 5 },
    (_, i) =>
      "Преподаватель А.Б., руководитель учебной мастерской и специалист по подготовке производства " +
      (i + 1),
  );
  const draft = validateSheet({
    ...blankSheet(),
    group: "УЧЕБНАЯ-26",
    subjects: [moduleTitle],
    teachers: members,
    rows: [
      {
        name: "Контрольная И.О.",
        grade: "5",
        ticket: "",
        competency: "mastered",
      },
    ],
  });
  const doc = load(
    strFromU8(unzipSync(sheetDocx(draft))["word/document.xml"]),
    { xml: true },
  );
  const findRuns = (pattern) =>
    doc("w\\:r")
      .toArray()
      .filter((node) => pattern.test(doc(node).children("w\\:t").text()));
  const wordRuns = findRuns(/Преподаватель|Итоговый/u);
  assert.ok(wordRuns.length >= members.length);
  assert.ok(
    wordRuns.every((node) => doc(node).find("w\\:sz").attr("w:val") === "28"),
  );
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = getDocument({
    data: new Uint8Array(await sheetPdf(draft)),
    verbosity: 0,
  });
  try {
    const file = await pdf.promise;
    const items = [];
    for (let i = 1; i <= file.numPages; i++)
      items.push(...(await (await file.getPage(i)).getTextContent()).items);
    const lines = items.filter((item) =>
      /Преподаватель|Итоговый/u.test(item.str ?? ""),
    );
    assert.ok(lines.length >= members.length);
    assert.ok(lines.every((item) => Math.round(item.height) === 14));
    assert.ok(items.some((item) => item.str?.includes("Контрольная И.О.")));
    assert.ok(
      items.some((item) => item.str?.includes("Председатель комиссии")),
    );
  } finally {
    await pdf.destroy();
  }
});

test("the PM protocol prints both dates and preserves full names", async () => {
  const name = "Александрова-Мирошниченко Александра Константиновна";
  const draft = validateSheet({
    ...blankSheet(),
    subjects: ["ПМ.03 Профессиональный модуль"],
    date: "2026-12-09",
    secondDate: "2026-12-10",
    rows: [{name, grade:"5", ticket:""}],
  });
  const doc = load(strFromU8(unzipSync(sheetDocx(draft))["word/document.xml"]), { xml: true });
  const text = doc("w\\:t").toArray().map((node) => doc(node).text()).join(" ");
  assert.match(text, /Александрова-Мирошниченко Александра Константиновна/u);
  assert.match(text, /«9» декабря 2026 г\. и «10» декабря 2026 г\./u);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({data: new Uint8Array(await sheetPdf(draft)), verbosity: 0});
  try {
    const pdf = await task.promise;
    const allText = [];
    for (let i=1;i<=pdf.numPages;i++) {
      const page = await pdf.getPage(i);
      allText.push(...(await page.getTextContent()).items.map((item)=>item.str));
    }
    const printable = allText.join(" ").replace(/\s+/gu, " ");
    assert.match(printable, /Александрова-Мирошниченко Александра Константиновна/u);
    assert.match(printable, /и «10» декабря 2026 г\./u);
  } finally { await task.destroy(); }
  assert.throws(() => validateSheet({...draft, secondDate:"2026-02-31"}), /дату/u);
});

test("replacing initials in a PM draft retains only unambiguous results", async () => {
  const { hasFullStudentName, matchSheetRoster } = await import("../shared/grade-roster.mjs");
  const first = { name: "Проверочная А.Б.", grade: "5", competency: "mastered" };
  const full = { name: "Проверочная Анна Борисовна" };
  assert.equal(hasFullStudentName(first.name), false);
  assert.equal(hasFullStudentName(full.name), true);
  assert.equal(matchSheetRoster([first], [full], true)[0], first);
  assert.equal(matchSheetRoster([first, {...first}], [full], true)[0], undefined);
  assert.deepEqual(matchSheetRoster([first], [full, {name:"Проверочная Алла Борисовна"}], true), [undefined, undefined]);
});

test("grade column paste keeps blank student positions and validates row count", () => {
  assert.deepEqual(readGrades("\n5\n4\n", "exam", 4), ["", "5", "4", ""]);
  assert.deepEqual(readGrades("\r\n5\r\n\r\n4\r\n", "exam", 4), [
    "",
    "5",
    "",
    "4",
  ]);
  assert.deepEqual(readGrades("\uFEFF\t5\t—\t3\t", "exam", 4), [
    "",
    "5",
    "",
    "3",
  ]);
  assert.deepEqual(readGrades("\nзачтено\nне зачтено\n", "credit", 3), [
    "",
    "pass",
    "fail",
  ]);
  assert.throws(() => readGrades("5\n4", "exam", 3), /студентов 3/u);
  assert.throws(() => readGrades("\n6\n3", "exam", 3), /строке 2/u);
});

test("pasting tickets and grades together keeps blanks and validates both columns", () => {
  assert.deepEqual(
    readTicketGrades(
      "Билет\tОценка\r\n007А\t5\r\n\t3\r\n12/2\t\r\n",
      "exam",
      3,
    ),
    { tickets: ["007А", "", "12/2"], grades: ["5", "3", ""] },
  );
  assert.deepEqual(readTicketGrades("3 5\n\n— 4\n", "exam", 3), {
    tickets: ["3", "", ""],
    grades: ["5", "", "4"],
  });
  assert.throws(() => readTicketGrades("12\t2", "exam", 2), /студентов: 2/u);
  assert.throws(() => readTicketGrades("12\t6", "exam", 1), /строке 1/u);
  assert.throws(() => readTicketGrades("текст\t5", "exam", 1), /номер билета/u);
});

test("private saved sheets reject foreign access and stale revisions and download printable PDF", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gkts-grade-sheets-"));
  const instance = createApp({
    storageDir: root,
    assetRoot: path.resolve("constructor/public"),
  });
  const server = instance.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await instance.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const owner = await instance.service.setup({
    setupCode: instance.store.meta("setupSecret"),
    login: "sheet-owner",
    name: "Проверочный преподаватель",
    password: "Disposable-sheet-test-1",
  });
  const user = instance.service.authenticate(owner.token);
  const invitation = instance.service.invite(user, {
    name: "Другой преподаватель",
  });
  const other = await instance.service.acceptInvite({
    invitation: invitation.invitation,
    login: "sheet-other",
    password: "Disposable-other-test-1",
  });
  const base = `http://127.0.0.1:${server.address().port}${API}`;
  async function call(
    route,
    session = owner,
    body,
    method = body ? "POST" : "GET",
    expected = 200,
  ) {
    const response = await fetch(base + route, {
      method,
      headers: {
        Cookie: "constructor_session=" + session.token,
        "X-CSRF-Token": session.csrf,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.status, expected, route);
    return response;
  }
  const roster = "/grade-sheets/rosters";
  const groupPath = roster + "/group?group=" + encodeURIComponent("гр. Тест—26");
  const missing = await call(groupPath, other);
  assert.match(missing.headers.get("cache-control"), /no-store/u);
  assert.deepEqual((await missing.json()).data.names, []);
  const importData = {
    groups: [{ group: "ТЕСТ-26", names: ["Примеров Артём Ильич", "Примерова Н.П."] }],
  };
  const invalidImport = await call(roster + "/import", owner, {
    groups: [...importData.groups, { group: "Тест—26", names: ["Примеров А.Я."] }],
  }, "POST", 400);
  assert.ok((await invalidImport.json()).error);
  assert.deepEqual((await (await call(roster)).json()).data, []);
  const imported = await call(roster + "/import", owner, importData);
  assert.deepEqual((await imported.json()).data, { added: 1, existing: 0, students: 2 });
  const firstRoster = (await (await call(groupPath)).json()).data;
  assert.deepEqual(firstRoster.names, ["Примеров А.И.", "Примерова Н.П."]);
  assert.equal(firstRoster.owner, undefined);
  const edited = await call(roster + "/group", owner, {
    ...firstRoster, names: [firstRoster.names[1], "Проверочная И.В."],
  }, "PUT");
  assert.deepEqual((await edited.json()).data.names, ["Примерова Н.П.", "Проверочная И.В."]);
  await call(roster + "/group", owner, firstRoster, "PUT", 409);
  const repeated = await call(roster + "/import", owner, importData);
  assert.deepEqual((await repeated.json()).data, { added: 0, existing: 1, students: 0 });
  assert.deepEqual((await (await call(groupPath)).json()).data.names, [
    "Примерова Н.П.", "Проверочная И.В.",
  ]);
  assert.deepEqual((await (await call(roster, other)).json()).data, []);
  assert.deepEqual((await (await call(groupPath, other)).json()).data.names, []);
  const unauthenticated = await fetch(base + groupPath);
  assert.equal(unauthenticated.status, 401);
  const sharedImport = roster + "/import?scope=college";
  const sharedGroup = groupPath + "&scope=college";
  const sharedData = {
    groups: [{ group: "ТЕСТ-26", names: ["Общая П.Р.", "Общий С.Т."] }],
  };
  await call(sharedImport, other, sharedData, "POST", 403);
  await call(sharedImport, owner, sharedData);
  const shared = (await (await call(sharedGroup, other)).json()).data;
  assert.deepEqual(shared.names, ["Общая П.Р.", "Общий С.Т."]);
  assert.deepEqual((await (await call(groupPath, other)).json()).data, shared);
  assert.deepEqual((await (await call(groupPath, owner)).json()).data, shared);
  assert.deepEqual((await (await call(roster, other)).json()).data, [
    { group: "ТЕСТ-26", count: 2 },
  ]);
  await call(roster + "/group?scope=college", other, { ...shared, names: [] }, "PUT", 403);
  await call(roster + "/group?scope=personal", other, {
    group: shared.group, names: ["Личный С.Т."], revision: null,
  }, "PUT");
  assert.deepEqual((await (await call(groupPath + "&scope=personal", other)).json()).data.names, ["Личный С.Т."]);
  assert.deepEqual((await (await call(groupPath, other)).json()).data, shared);
  assert.deepEqual((await (await call(groupPath + "&scope=personal", owner)).json()).data.names,
    ["Примерова Н.П.", "Проверочная И.В."]);
  assert.equal((await fetch(base + sharedGroup)).status, 401);
  const fullImport = sharedImport + "&format=full";
  const fullGroup = sharedGroup + "&format=full";
  const fullData = {
    groups: [{ group: "Тест—26", names: [
      "Общий Сергей Тимофеевич",
      "Общая Полина Романовна",
      "Новый Студент Иванович",
    ] }],
  };
  await call(fullImport, other, fullData, "POST", 403);
  await call(fullImport, owner, {
    groups: [{ group: "Тест—26", names: ["Общая П.Р."] }],
  }, "POST", 400);
  assert.deepEqual((await (await call(fullImport, owner, fullData)).json()).data, {
    added: 0, enriched: 1, existing: 0, students: 2,
  });
  assert.deepEqual((await (await call(sharedGroup, other)).json()).data.names, shared.names);
  assert.deepEqual((await (await call(fullGroup, other)).json()).data.names, [
    "Общая Полина Романовна", "Общий Сергей Тимофеевич",
  ]);
  assert.equal((await fetch(base + fullGroup)).status, 401);
  const rosterWithFullNames = (await (await call(sharedGroup, owner)).json()).data;
  await call(roster + "/group?scope=college", owner, {
    ...rosterWithFullNames, names: ["Общий С.Т.", "Другой В.Н."],
  }, "PUT");
  assert.deepEqual((await (await call(fullGroup, other)).json()).data.names, [
    "Общий Сергей Тимофеевич", "Другой В.Н.",
  ]);
  const latestRoster=(await (await call(fullGroup,owner)).json()).data;
  const editedNames=["Общий Сергей Тимофеевич","Новая Анна Викторовна"];
  const updatedRoster=await call(roster+"/group?scope=college&format=full",owner,{...latestRoster,names:editedNames},"PUT");
  assert.deepEqual((await updatedRoster.json()).data.names,editedNames);
  assert.deepEqual((await (await call(sharedGroup,other)).json()).data.names,["Общий С.Т.","Новая А.В."]);
  const made = (
    await (await call("/grade-sheets", owner, {}, "POST", 201)).json()
  ).data;
  const rows = Array.from({ length: 26 }, (_, i) => ({
    name: `Проверочный${i + 1} Студент Иванович`,
    grade:
      i === 0 ? "absent" : i === 1 ? "excluded" : ["2", "3", "4", "5"][i % 4],
    ticket: "",
  }));
  rows[2].grade = "unattested";
  const saved = (
    await (
      await call(
        "/grade-sheets/" + made.id,
        owner,
        {
          ...made,
          type: "differentiated",
          group: "ТЕСТ-26",
          date: "2026-12-02",
          specialty: "Проверочная специальность",
          subjects: ["Учебная дисциплина"],
          rows,
        },
        "PUT",
      )
    ).json()
  ).data;
  const moduleDraft = (
    await (await call("/grade-sheets", owner, {}, "POST", 201)).json()
  ).data;
  const moduleSaved = (await (await call("/grade-sheets/" + moduleDraft.id, owner, {
    ...moduleDraft, subjects: ["ПМ.03 Проверочный модуль"], date: "2026-12-09",
    secondDate: "2026-12-10", rows: [{name:"Проверочная А.Б.",grade:"4",ticket:""}],
  }, "PUT")).json()).data;
  assert.equal(moduleSaved.secondDate, "2026-12-10");
  await call("/grade-sheets/preview", owner, moduleSaved);
  const images = "/grade-sheets/preview?format=images";
  const before = (await (await call("/grade-sheets", other)).json()).data;
  const rendered = await call(images, other, { ...moduleSaved, rows: moduleSaved.rows.map(r => ({...r, grade: "unattested"})) });
  assert.match(rendered.headers.get("cache-control"), /no-store/);
  const {pages} = (await rendered.json()).data;
  assert.equal(pages.length, 2);
  for (const png of pages) {
    const bytes = Buffer.from(png, "base64");
    assert.ok(bytes.length > 15000);
    assert.equal(bytes.subarray(1, 4).toString(), "PNG");
    assert.ok(bytes.readUInt32BE(16) >= 960);
  }
  assert.deepEqual((await (await call("/grade-sheets", other)).json()).data, before);
  await call(images, other, { ...moduleSaved, rows: [{ name: "А.", grade: "invalid" }] }, "POST", 400);
  assert.equal((await fetch(base + images, { method: "POST" })).status, 401);
  await call("/grade-sheets/" + moduleDraft.id + "/export/docx", owner, undefined, "GET", 400);
  await call("/grade-sheets/" + moduleDraft.id, owner, {
    ...moduleSaved, rows:[{name:"Проверочная Анна Борисовна",grade:"4",ticket:""}],
  }, "PUT");
  await call("/grade-sheets/" + moduleDraft.id + "/export/docx");
  await call("/grade-sheets/" + made.id, other, undefined, "GET", 404);
  await call("/grade-sheets/" + made.id, other, { ...saved }, "PUT", 404);
  await call("/grade-sheets/" + made.id, owner, { ...made, rows }, "PUT", 409);
  await call(
    "/grade-sheets/" + made.id + "/export/docx",
    other,
    undefined,
    "GET",
    404,
  );
  const preview = await call("/grade-sheets/preview", owner, {
    ...saved,
    rows: [],
  });
  assert.match(preview.headers.get("cache-control"), /no-store/u);
  assert.equal(
    (await PDFDocument.load(await preview.arrayBuffer())).getPageCount(),
    1,
  );
  assert.equal(
    (await (await call("/grade-sheets/" + made.id)).json()).data.rows.length,
    26,
  );
  const pdfResponse = await call("/grade-sheets/" + made.id + "/export/pdf");
  const pdf = await PDFDocument.load(await pdfResponse.arrayBuffer());
  assert.equal(
    pdf.getPageCount(),
    1,
    "26-row blank must fit the supplied A4 layout",
  );
  const long = (
    await (
      await call(
        "/grade-sheets/" + made.id,
        owner,
        {
          ...saved,
          rows: [
            ...rows,
            ...rows.map((r) => ({ ...r, name: r.name + " Второй" })),
          ],
        },
        "PUT",
      )
    ).json()
  ).data;
  const second = await PDFDocument.load(
    await (
      await call("/grade-sheets/" + long.id + "/export/pdf")
    ).arrayBuffer(),
  );
  assert.equal(second.getPageCount(), 2);
  const reopened = (await (await call("/grade-sheets/" + made.id)).json()).data;
  assert.equal(reopened.rows[0].grade, "absent");
  assert.equal(reopened.rows[2].grade, "unattested");
  assert.equal(reopened.rows.length, 52);
  const bytes = await (
    await call("/grade-sheets/" + made.id + "/export/docx")
  ).arrayBuffer();
  const word = strFromU8(unzipSync(new Uint8Array(bytes))["word/document.xml"]);
  assert.match(load(word, { xml: true })("w\\:t").text(), /Не сдавали/u);
  assert.match(word, /<w:t>52<\/w:t>/u);
  const pathToSheet = "/grade-sheets/" + long.id;
  const version = { revision: reopened.revision };
  await call(pathToSheet, other, version, "DELETE", 404);
  await call(pathToSheet, owner, { revision: saved.revision }, "DELETE", 409);
  await call(pathToSheet, owner, version, "DELETE");
  await call(pathToSheet, owner, undefined, "GET", 404);
  await call(pathToSheet, owner, reopened, "PUT", 404);
  assert.ok(!(await (await call("/grade-sheets")).json()).data.some((item) => item.id === long.id));
});

test("large groups share one A4 table with continuous numbering and a single summary", async () => {
  for (const [type, form] of Object.entries(formLayouts)) {
    for (const count of [form.rows.length + 1, 30, 40]) {
      const rows = Array.from({ length: count }, (_, index) => ({
        name: `Студент${index + 1} А.Б.`,
        grade: type === "credit" ? "pass" : "5",
        ticket: String(index + 1),
      }));
      const sheet = { ...blankSheet(), type, rows };
      const pdf = await PDFDocument.load(await sheetPdf(sheet));
      assert.equal(pdf.getPageCount(), 1, type + " " + count);
      const doc = load(strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]), { xml: true });
      const table = doc("w\\:body > w\\:tbl");
      assert.equal(table.length, 1);
      const data = table.children("w\\:tr").slice(form.firstRow);
      assert.equal(data.length, count);
      assert.equal(data.last().find("w\\:t").first().text(), String(count));
      const text = doc("w\\:t").text();
      assert.ok(text.includes(rows.at(-1).name));
      assert.ok(text.includes(numberWords(count)));
      if (count <= 27) {
        const name = doc("w\\:t").filter((_, node) => doc(node).text() === rows[0].name);
        assert.equal(name.parent().find("w\\:sz").attr("w:val"), "24");
      }
    }
  }
});

test("split rosters have no duplicate blank numbers on consecutive pages", async () => {
  for (const [type, layout] of Object.entries(formLayouts)) {
    const rows = Array.from({ length: 41 }, (_, i) => ({
      name: "Примеров" + i + " А.В.", grade: "", ticket: "",
    }));
    const sheet = { ...blankSheet(), type, rows };
    const doc = load(strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]), { xml: true });
    const numbers = doc("w\\:body > w\\:tbl").toArray().flatMap((t) =>
      doc(t).children("w\\:tr").slice(layout.firstRow).toArray().map((r) =>
        doc(r).children("w\\:tc").first().find("w\\:t").first().text()));
    assert.deepEqual(numbers, rows.map((_, i) => String(i + 1)), type);
    assert.equal((await PDFDocument.load(await sheetPdf(sheet))).getPageCount(), 2);
  }
});

test("slightly wider full names fit on two PM pages without dropping any student", async () => {
  const rows = Array.from({ length: 32 }, (_, i) => ({
    name: "Проверочн" + String.fromCharCode(1040 + i) + "ая Александра Ивановна",
    grade: "5", ticket: "",
  }));
  const sheet = { ...blankSheet(), type: "exam", subjects: ["ПМ.03 Профессиональный модуль"], rows };
  const doc = load(strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]), { xml: true });
  const names = doc("w\\:tbl w\\:tr").slice(1).toArray().map((tr) =>
    doc(tr).children("w\\:tc").eq(1).find("w\\:t").text());
  assert.deepEqual(names, rows.map((row) => row.name));
  assert.equal((await PDFDocument.load(await sheetPdf(sheet))).getPageCount(), 2);
});

test("a 30-student module exam continues the same protocol on page two", async () => {
  const sheet = {
    ...blankSheet(), type: "exam", subjects: ["ПМ.03 Проверочный модуль"],
    rows: Array.from({ length: 30 }, (_, i) => ({
      name: `Студент${i + 1} Иван Петрович`, grade: "5", ticket: "",
    })),
  };
  assert.equal((await PDFDocument.load(await sheetPdf(sheet))).getPageCount(), 2);
  const doc = load(strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]), { xml: true });
  assert.equal(doc("w\\:body > w\\:tbl").length, 1);
  assert.ok(doc("w\\:t").text().includes("Студент30 Иван Петрович"));
});

test("each of the five exports keeps the submitted Word table and page setup", async () => {
  const pkg = unzipSync(Buffer.from(blankDocx, "base64"));
  const source = load(strFromU8(pkg["word/document.xml"]), { xml: true });
  const nodes = source("w\\:body").children();
  for (const [type, form] of Object.entries(formLayouts)) {
    const sheet = { ...blankSheet(), type, number: "Не добавлять в форму" };
    const generated = unzipSync(sheetDocx(sheet));
    const actual = load(strFromU8(generated["word/document.xml"]), {
      xml: true,
    });
    assert.equal(
      actual.xml(actual("w\\:body > w\\:tbl")),
      source.xml(nodes.eq(form.table)),
    );
    assert.equal(
      actual("w\\:tbl > w\\:tr").length,
      form.rows.length + form.firstRow,
    );
    assert.ok(!actual("w\\:t").text().includes(sheet.number));
    assert.deepEqual(generated["word/styles.xml"], pkg["word/styles.xml"]);
    const pdf = await PDFDocument.load(await sheetPdf(sheet));
    assert.equal(pdf.getPageCount(), 1);
    assert.deepEqual(pdf.getPage(0).getSize(), {
      width: 595.56,
      height: 842.04,
    });
  }
});
