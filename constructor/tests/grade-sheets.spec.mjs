import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument } from "pdf-lib";
import { createApp, API } from "../server/index.mjs";
import {
  blankSheet,
  readRoster,
  readGrades,
  gradeLabel,
  numberWords,
  SHEET_TYPES,
} from "../shared/grade-sheet.mjs";
import {
  validateSheet,
  sheetDocx,
  sheetHtml,
} from "../server/grade-sheets.mjs";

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
    const doc = strFromU8(unzipSync(sheetDocx(sheet))["word/document.xml"]);
    assert.match(doc, /Проверочный С\. И\.|Проверочный Студент Иванович/u);
    assert.ok(doc.includes(type === "credit" ? "зачтено" : "5 (отлично)"));
    assert.ok(doc.includes("Вторая дисциплина"));
    assert.match(doc, /Дисциплина &lt;тест&gt;/u);
    assert.match(sheetHtml(sheet), /Дисциплина &lt;тест&gt;/u);
  }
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
  const made = (
    await (await call("/grade-sheets", owner, {}, "POST", 201)).json()
  ).data;
  const rows = Array.from({ length: 26 }, (_, i) => ({
    name: `Проверочный${i + 1} Студент Иванович`,
    grade:
      i === 0 ? "absent" : i === 1 ? "excluded" : ["2", "3", "4", "5"][i % 4],
    ticket: "",
  }));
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
  assert.equal(reopened.rows.length, 52);
  const bytes = await (
    await call("/grade-sheets/" + made.id + "/export/docx")
  ).arrayBuffer();
  assert.ok(
    strFromU8(unzipSync(new Uint8Array(bytes))["word/document.xml"]).includes(
      "Не явились 2 (два)",
    ),
  );
});
