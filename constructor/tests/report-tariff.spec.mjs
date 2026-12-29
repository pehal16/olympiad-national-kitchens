import assert from "node:assert/strict";
import test from "node:test";
import { strFromU8, unzipSync } from "fflate";
import catalog from "../shared/semester-curriculum.json" with { type: "json" };
import {
  newReportHours,
  reportPlan,
  tariffHint,
  withPlanTariff,
} from "../shared/report-tariff.mjs";
import {
  hoursLine,
  annualRows,
  gradesLine,
  reportTables,
} from "../shared/teacher-reports.mjs";
import { reportSubject } from "../shared/report-plan.mjs";
import { validateReport, exportReport } from "../server/teacher-reports.mjs";

test("the 2026/27 hours catalog resolves every entry in its own group and semester, including subgroups", () => {
  let assigned = 0,
    empty = 0;
  for (const plan of catalog.plans)
    for (const term of [1, 2]) {
      const { all, semester } = reportPlan(2026, plan.groups[0], term);
      assert.equal(semester, (plan.course - 1) * 2 + term);
      let total = 0;
      for (const item of all) {
        for (const group of plan.groups)
          assert.equal(
            newReportHours(2026, term, group, item.title).tariff,
            item.hours ?? null,
            group + " " + item.title,
          );
        if (item.hours == null) {
          empty++;
          continue;
        }
        assert.ok(Number.isSafeInteger(item.hours) && item.hours > 0);
        total += item.hours;
        assigned++;
      }
      assert.ok(total <= plan.plannedHours[term - 1]);
    }
  assert.equal(assigned, 869);
  assert.equal(empty, 33);
});
test("use explicit semester hours only, with separate contact columns on scanned schedules", () => {
  const lookup = (group, t, title) =>
    tariffHint(2026, group, t, title)?.hours ?? null;
  assert.equal(lookup("1-ТД-24", 1, "ОП.08"), 60);
  assert.equal(lookup("1 тд 24", 2, "торговый менеджмент"), 62);
  assert.equal(lookup("1-ПКД-23", 1, "ОП 11"), 36);
  assert.equal(lookup("1-ПК-24б", 1, "мдк 03.02"), 96);
  assert.equal(lookup("1-ПК-24а", 1, "Экзамен по ПМ 03"), 12);
  assert.equal(lookup("1-ТД-24", 1, "Экзамен по ПМ.03"), 6);
  assert.equal(lookup("1-ТИК-25", 1, "СГ.02"), 80);
  assert.equal(lookup("3-ТИК-25з", 2, "МДК.01.03"), 21);
  assert.equal(lookup("2-ТИК-24з", 2, "ПП.01"), null);
  assert.equal(lookup("1-ПК-24а", 1, "Учебная практика"), null);
  assert.equal(lookup("1-ПКД-23", 1, "ОП.10"), null);
  assert.equal(lookup("1-ПКД-23", 2, "ОП.10"), 48);
  assert.equal(lookup("1-ПКД-23", 2, "Сторонний курс"), null);
  assert.equal(tariffHint(2025, "1-ТД-24", 1, "ОП.08"), null);
});
test("subject labels include the name for the correct intake and term, even without a tariff", () => {
  const resolve = (group, term, subject, year = 2026) =>
    reportSubject(year, { term, group, subject });
  const cuisine = "ОП.11 Технология приготовления блюд национальной кухни*";
  assert.equal(resolve("1пкд23", 1, "оп 11"), cuisine);
  assert.equal(
    resolve("1-ПКД-23", 1, "Технология приготовления блюд национальной кухни"),
    cuisine,
  );
  assert.match(resolve("1-ТД-24", 2, "ОП.11"), /^ОП.11 Маркетинг в торговле/);
  assert.equal(resolve("1-ПКД-23", 2, "ОП.11"), "ОП.11");
  assert.equal(resolve("1-ПКД-23", 1, "ОП.11", 2025), "ОП.11");
  assert.equal(resolve("1-ПКД-23", 1, "ОП.11 Спецкурс"), "ОП.11 Спецкурс");
  assert.equal(resolve("1-ПК-24а", 1, "Учебная практика"), "Учебная практика");
  assert.match(
    resolve("1-ПКД-23", 1, "ПМ 05"),
    /^ПМ\.05 Организация.*обслуживания$/u,
  );
  assert.match(
    resolve("1-ПКД-23", 1, "ОП.11, ОП.10"),
    /^ОП\.11 Технология.+, ОП\.10 Эстетика/u,
  );
  assert.equal(
    resolve("1-ПКД-23", 1, "ОП.11, своя программа"),
    "ОП.11, своя программа",
  );
  const noTariff = newReportHours(2026, 1, "1-ПКД-23", "ОП.10");
  assert.match(noTariff.subject, /^ОП\.10 Эстетика/);
  assert.equal(noTariff.tariff, null);
  assert.equal(gradesLine(1, "1-ПКД-23", cuisine).subject, cuisine);
  assert.equal(hoursLine(1, "1-ПКД-23", cuisine).subject, cuisine);
});

test("older books expand in all Word and preview tables without modifying the saved originals", () => {
  const full = "ОП.08 Торговый менеджмент";
  const a = {
    ...hoursLine(1, "1-ТД-24", "ОП.08"),
    title: full,
    tariff: 55,
    tariffSource: "manual",
  };
  const b = {
    ...newReportHours(2026, 2, "1-ТД-24", "ОП 08"),
    tariff: 32,
    tariffSource: "manual",
  };
  const g = {
    ...gradesLine(1, a.group, "ОП.08"),
    counts: [1, 1, 4, 5, 1],
    total: 12,
  };
  const book = {
    year: 2026,
    teacher: "Проверка",
    secretary: "",
    hours: [a, b],
    grades: [g],
  };
  const before = structuredClone(book);
  const [summary, monthly] = reportTables(book, "year", 1);
  assert.deepEqual(summary.rows[0].slice(0, 2), [full, "87"]);
  assert.deepEqual(
    monthly.rows.map((r) => r[1]),
    [full],
  );
  assert.equal(reportTables(book, "grades", 1)[0].rows[0][2], full);
  assert.equal(reportTables(book, "term", 1)[0].rows[0][1], full);
  for (const mode of ["term", "year", "grades"]) {
    const xml = strFromU8(
      unzipSync(exportReport(book, mode, 1))["word/document.xml"],
    );
    assert.equal(
      xml.split(">" + full + "<").length - 1,
      mode === "year" ? 2 : 1,
    );
    assert.ok(!xml.includes(">ОП.08<"));
    assert.doesNotMatch(xml, /w:noWrap|w:tcFitText|w:hRule="exact"/u);
  }
  assert.deepEqual(book, before);
  assert.equal(reportSubject(2025, a), full);
  assert.equal(reportSubject(2025, { ...a, subject: "ОП.07" }), "ОП.07");
  const custom = { ...a, title: "Авторская программа" };
  assert.equal(annualRows([custom], 2026)[0].rows[0][0], custom.title);
});

test("legacy amounts and typed overrides survive validation; a reset and both Word forms use the selected values", () => {
  const old = hoursLine(1, "1-ТД-24", "ОП.08 Торговый менеджмент");
  const saved = (...hours) =>
    validateReport({
      hours,
      grades: [],
      year: 2026,
      teacher: "Преподаватель",
      secretary: "",
    });
  assert.equal(saved(old).hours[0].tariff, 60);
  for (const tariff of [0, 13.5, 50])
    assert.equal(saved({ ...old, tariff }).hours[0].tariff, tariff);
  const first = saved(old).hours[0];
  const second = newReportHours(2026, 2, "1-ТД-24", "ОП 08");
  assert.equal(second.tariff, 62);
  const manual = { ...second, tariff: 57, tariffSource: "manual" };
  const book = saved(first, manual);
  assert.equal(annualRows(book.hours)[0].rows[0][1], "117");
  assert.equal(
    withPlanTariff(2026, { ...manual, tariffSource: "plan" }).tariff,
    62,
  );
  assert.equal(withPlanTariff(2026, { ...manual, tariff: null }).tariff, null);
  assert.equal(withPlanTariff(2026, { ...first, subject: "ОП.09" }).tariff, 48);
  assert.equal(
    withPlanTariff(2026, { ...first, group: "Нет плана" }).tariff,
    null,
  );
  const xml = (mode) =>
    strFromU8(unzipSync(exportReport(book, mode, 2))["word/document.xml"]);
  assert.ok(xml("term").includes(">57<"));
  assert.ok(xml("year").includes(">117<"));
});
