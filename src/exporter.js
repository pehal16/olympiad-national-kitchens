const { ensureDir } = require("./utils");

let fsModule = null;
let pathModule = null;

function getFs() {
  if (!fsModule) {
    fsModule = require("fs");
  }
  return fsModule;
}

function getPath() {
  if (!pathModule) {
    pathModule = require("path");
  }
  return pathModule;
}

function csvEscape(value) {
  let text = String(value ?? "");
  if(typeof value==='string'&&/^[\s]*[=+@-]/.test(text))text="'"+text;
  const escaped = text.replace(/"/g, "\"\"");
  return `"${escaped}"`;
}

function createAttemptsCsv(rows) {
  const headers = [
    "ФИО",
    "Учреждение",
    "Группа",
    "Наставник",
    "Статус",
    "Начало",
    "Завершение",
    "Тур 1",
    "Тур 2",
    "Тур 3",
    "Тур 4",
    "Тур 5",
    "Итоговый балл",
    "Время (мс)",
    "Награда",
    "Проведение", "Редакция условий"
  ];

  const lines = [headers.map(csvEscape).join(";")];
  rows.forEach((row) => {
    lines.push(
      [
        row.fullName,
        row.institution,
        row.groupName,
        row.mentorName,
        row.status,
        row.startedAt,
        row.finishedAt,
        row.tour1,
        row.tour2,
        row.tour3,
        row.tour4,
        row.tour5,
        row.totalFinalScore,
        row.totalDurationMs,
        row.diploma, row.storyRunId, row.conditionVersion || 1
      ]
        .map(csvEscape)
        .join(";")
    );
  });

  return lines.join("\n");
}

function createProtocolCsv(rows) {
  const headers = ["№", "ФИО участника", "Организация", "Группа", "T1 (20)", "T2 (20)", "T3 (30)", "T4 (32)", "T5 (48)", "Итого (150)", "Место", "Наградной документ", "Примечание или решение по обращению"];
  const scoreCounts = new Map();
  for (const row of rows) scoreCounts.set(row.summary.totalFinalScore, 1 + (scoreCounts.get(row.summary.totalFinalScore) || 0));
  const lines = rows.map((row, index) => [
    index + 1, row.participant.fullName, row.participant.institution, row.participant.groupName,
    ...row.summary.tourScores.map(tour => tour.finalScore), row.summary.totalFinalScore,
    scoreCounts.get(row.summary.totalFinalScore) === 1 ? index + 1 : '', row.diploma,
    scoreCounts.get(row.summary.totalFinalScore) > 1 ? 'Одинаковый итоговый балл. Место определяет жюри.' : ''
  ]);
  return '\uFEFF' + [headers, ...lines].map(row => row.map(csvEscape).join(';')).join('\r\n');
}

function saveExportFile(fileName, content) {
  const { EXPORTS_DIR } = require("./store");
  ensureDir(EXPORTS_DIR);
  const filePath = getPath().join(EXPORTS_DIR, fileName);
  getFs().writeFileSync(filePath, content, "utf8");
  return filePath;
}

module.exports = {
  createAttemptsCsv,
  createProtocolCsv,
  saveExportFile
};
