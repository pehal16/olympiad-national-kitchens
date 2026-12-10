import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import { strFromU8, unzipSync } from "fflate";
import { readChatUploads } from "../server/assistant-upload.mjs";
import { artifactDownload, readArtifact } from "../shared/assistant-artifact.mjs";
import { openAssistantHistory } from "../shared/assistant-history.mjs";
import {
  directReconciliationEdit,
  readReconciliation,
  reconciliationArtifact,
  reconciliationMode,
  reconciliationSources,
  reviseReconciliation,
} from "../shared/assistant-reconciliation.mjs";
import { sourceChunkBytes, sourceTypes } from "../shared/assistant-sources-files.mjs";

test("chat reads visible Excel sheets, cached values and Word paragraph locators", async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Первый").addRow(["Участники", 18]);
  const other = book.addWorksheet("Второй");
  other.addRow(["Комплекты", { formula: "12+2", result: 14 }]);
  other.addRow(["Заявки", { formula: "A1" }]);
  const hidden = book.addWorksheet("Черновик");
  hidden.state = "hidden";
  hidden.addRow(["Внутренняя запись"]);
  const word = await artifactDownload({
    format: "docx", title: "Смета", summary: "",
    sections: [{ heading: "Итоги", paragraphs: ["Выдано комплектов: 13."], bullets: [] }],
  });
  const [excel, document] = await readChatUploads([
    { originalname: "Учёт.xlsx", buffer: Buffer.from(await book.xlsx.writeBuffer()) },
    { originalname: "Отчёт.docx", buffer: Buffer.from(word.bytes) },
  ]);
  assert.deepEqual(excel.document.pages, [
    { locator: "лист «Первый», строка 1", text: "A1 = Участники | B1 = 18" },
    { locator: "лист «Второй», строка 1", text: "A1 = Комплекты | B1 = 14" },
    { locator: "лист «Второй», строка 2", text: "A2 = Заявки | B2 = [формула без сохранённого значения]" },
  ]);
  assert.ok(document.document.pages.some(({ locator, text }) =>
    locator === "абз. 3" && text === "Выдано комплектов: 13."));
  assert.deepEqual(document.bytes, Buffer.from(word.bytes));
});

test("original bytes become available with their chat and survive until that chat is removed", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "chat-source-test-"));
  const history = openAssistantHistory(join(folder, "history.sqlite"));
  t.after(() => {
    history.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const owner = "owner_1234", thread = "thread_1234", id = "source_1234";
  const bytes = Buffer.concat([Buffer.alloc(sourceChunkBytes, 65), Buffer.from("ещё")]);
  const hash = createHash("sha256").update(bytes).digest("hex");
  const send = (operation, value) => history.perform({ operation, value });
  const scope = { owner, thread, id };
  for (const [part, offset] of [0, sourceChunkBytes].entries()) {
    const encoded = bytes.subarray(offset, offset + sourceChunkBytes).toString("base64");
    const value = { ...scope, part, encoded, size: bytes.length, title: "Источники.txt", mime: sourceTypes[".txt"], hash };
    assert.equal(send("source_put", value), true);
    assert.equal(send("source_put", value), true);
  }
  assert.equal(send("source_get", { ...scope, part: 0 }), null);
  const data = JSON.stringify({ title: "Сверка", messages: [] });
  assert.throws(() => send("put", { id: thread, owner, revision: null, data, sources: ["wrong_1234"] }));
  assert.equal(send("get", { id: thread, owner }), null);
  assert.equal(send("put", { id: thread, owner, revision: null, data, sources: [id] }).revision, 0);
  assert.equal(send("source_get", { ...scope, owner: "owner_4321", part: 0 }), null);
  assert.equal(send("source_get", { ...scope, thread: "thread_4321", part: 0 }), null);
  assert.deepEqual(history.sources.read(owner, thread, id).bytes, bytes);
  send("remove", { id: thread, owner, revision: 0 });
  assert.equal(history.sources.read(owner, thread, id), null);
});

test("reconciliation rejects invented values and Word revisions retain verified source links", async () => {
  const attachments = [
    { sourceId: "source_1111", title: "Книга.xlsx", excerpts: [{ text: "A3 = Комплекты | B3 = 14", locator: "лист «Учёт», строка 3" }] },
    { sourceId: "source_2222", title: "Отчёт.docx", excerpts: [{ text: "Комплекты: 13.", locator: "абз. 4" }] },
    { sourceId: "source_3333", title: "Скан.pdf", scanPages: [1], excerpts: [] },
  ];
  const scans = [{ id: "source_3333", incomplete: false, excerpts: [{ text: "Комплекты: 12.", locator: "с. 1 (распознано)" }] }];
  const report = readReconciliation({ title: "Сверка", rows: [
    { label: "Комплекты", readings: [
      { source: "S2", quote: "Комплекты: 13.", value: "13" },
      { source: "S3", quote: "Комплекты: 12.", value: "12" },
    ] },
    { label: "Итог", readings: [
      { source: "S2", quote: "Комплекты: 13.", value: "3" },
      { source: "S3", quote: "Комплекты: 41.", value: "41" },
    ] },
  ] }, reconciliationSources(attachments, scans));
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].status, "different");
  assert.match(report.rows[0].readings[0].locator, /B3/);
  assert.equal(reconciliationMode("Сверь вложения и подготовь Word", 3, null, true), "compare");
  assert.equal(reconciliationMode("Объясни, откуда берутся облака", 3, report), "");
  const message = "Переименуй отчёт в «Итоги проверки»";
  assert.equal(reconciliationMode(message, 3, report), "revise");
  const finalReport = reviseReconciliation(directReconciliationEdit(message, report), report);
  assert.deepEqual(finalReport.rows, report.rows);
  assert.deepEqual(finalReport.files, report.files);
  const artifact = readArtifact(reconciliationArtifact(finalReport));
  assert.equal(artifact.title, "Итоги проверки");
  assert.match(artifact.sections[0].table.rows[0].join(" "), /14.*13.*12.*Расхождение/u);
  const references = finalReport.files.map(({ id, title }) => ({ title, url: "https://example.org/cabinet/sources/" + id }));
  const word = await artifactDownload(artifact, { references });
  const zip = unzipSync(word.bytes);
  const rels = strFromU8(zip["word/_rels/document.xml.rels"]);
  const xml = strFromU8(zip["word/document.xml"]);
  for (const [index, reference] of references.entries()) {
    assert.ok(rels.includes(reference.url));
    assert.ok(xml.includes('w:hyperlink r:id="source' + (index + 1) + '"'));
  }
});
