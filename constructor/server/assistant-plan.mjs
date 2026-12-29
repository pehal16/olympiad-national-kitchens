import curriculum from "../shared/semester-curriculum.json" with { type: "json" };
import { groupInRequest } from "../shared/chef-marks.mjs";
import { tariffHint, reportPlan } from "../shared/report-tariff.mjs";

const groups = [...new Set(curriculum.plans.flatMap((p) => p.groups))];
const year = Number(curriculum.academicYear.slice(0, 4));
const code =
  /(?<![\p{L}\d])(?:опд?|огсэ|сг|оуд|мдк|пм|уп|пп|ен|од|пд)\s*\.?\s*\d{1,2}(?:\s*\.\s*\d{1,2})?(?![\p{L}\d])/iu;
const terms = /(?<!\d)(1|2|перв[а-яё]*|втор[а-яё]*)\s*(?:-?[йм]\s*)?сем/iu;
const norm = (s) =>
  s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^\p{L}\d]/gu, "");

// Only answer from the published plan. Teacher-specific tariffs and marks are not read.
export function planAnswer(question, previous) {
  const q = question.trim();
  if (
    q.length > 280 ||
    /(?:тест|подготовь|создай|придумай|составь|напиши|нарисуй|преподаю|отработ|прове[лд]|по факту|осталось|замен[аыу])/iu.test(
      q,
    )
  )
    return null;
  const selectedGroup = groupInRequest(q, groups);
  const follow =
    previous &&
    ((!previous.group && selectedGroup && q.length < 50) ||
      (/^(?:а |и |тогда |это |из них |на |сколько |в |за )/iu.test(q) &&
        (terms.test(q) ||
          /^(?:а |и )?(?:сколько (?:это )?пар|в парах|за год|всего|по (?:мдк|оп|пм)|у группы)/iu.test(
            q,
          ))));
  if (
    !follow &&
    !/(?:сколько|количество|об[ъь]ем|по плану|тарификац|часов на|часов по)/iu.test(
      q,
    )
  )
    return null;
  if (!follow && !/(?:час|пар(?:ы|а)?(?:\s|$|\?)|тарификац)/iu.test(q))
    return null;
  const group = selectedGroup || (follow ? previous.group : "");
  const codes = [...q.matchAll(new RegExp(code, "giu"))].map((m) => m[0]);
  if (codes.length > 1)
    return {
      text: "Уточните одну дисциплину, чтобы проверить её часы по учебному плану.",
      navigate: "teacher-reports",
    };
  const subject = codes[0];
  if (!group && !subject) return null;
  const explicitYear = q.match(/\b(20\d\d)\s*[-/–]\s*(?:20)?\d\d\b/u);
  if (explicitYear && Number(explicitYear[1]) !== year)
    return {
      text:
        "Доступен план только на " +
        curriculum.academicYear +
        " учебный год. Уточните часы по плану нужного года.",
      navigate: "teacher-reports",
    };
  if (!group)
    return {
      text:
        "Укажите группу для " +
        subject +
        ", например 1-ПКД-23. Часы зависят от учебного плана.",
      planQuery: { subject },
      navigate: "teacher-reports",
    };
  const label = subject || (follow ? previous.subject : "");
  const semester = q.match(terms)?.[1];
  const planSemester = q.match(/(?<!\d)([3-9]|10)\s*(?:-?[йм]\s*)?сем/iu)?.[1];
  const periods = semester
    ? [/^(?:1|перв)/iu.test(semester) ? 1 : 2]
    : [1, 2].filter(
        (n) =>
          !planSemester ||
          reportPlan(year, group, n)?.semester === Number(planSemester),
      );
  if (!periods.length)
    return {
      text:
        "В учебном плане " +
        curriculum.academicYear +
        " для группы " +
        group +
        " нет " +
        planSemester +
        "-го семестра. Уточните учебный год.",
      navigate: "teacher-reports",
    };
  const names = label
    ? []
    : [
        ...new Set(
          periods
            .flatMap((n) => reportPlan(year, group, n)?.all || [])
            .map((r) => r.title)
            .filter((t) => {
              const name = norm(t.replace(code, ""));
              return name.length > 7 && norm(q).includes(name);
            }),
        ),
      ];
  if (names.length > 1)
    return {
      text:
        "Уточните код дисциплины для группы " +
        group +
        ", чтобы найти часы по учебному плану.",
      navigate: "teacher-reports",
    };
  const named = label || names[0];
  if (!named) return null;
  const planQuery = { group, subject: named };
  const matches = periods
    .map((n) => ({ n, row: tariffHint(year, group, n, named) }))
    .filter((m) => m.row);
  if (!matches.length)
    return {
      text:
        "Для " +
        group +
        " в плане " +
        curriculum.academicYear +
        " по " +
        named +
        (semester ? " за " + periods[0] + "-й семестр" : "") +
        " нет однозначного числа часов. Проверьте код дисциплины в «Отчётах».",
      planQuery,
      navigate: "teacher-reports",
    };
  const total = matches.reduce((v, m) => v + m.row.hours, 0);
  const parts = matches.map(
    ({ n, row }) =>
      n +
      "-й семестр учебного года (" +
      row.semester +
      "-й по плану) — " +
      row.hours +
      " ч.",
  );
  const pairs = total / 2;
  const unit = !Number.isInteger(pairs)
    ? "пары"
    : pairs % 100 >= 11 && pairs % 100 <= 14
      ? "пар"
      : pairs % 10 === 1
        ? "пара"
        : [2, 3, 4].includes(pairs % 10)
          ? "пары"
          : "пар";
  return {
    text:
      group +
      " · " +
      matches[0].row.title.replace(/\*$/u, "") +
      "\nПо учебному плану " +
      curriculum.academicYear +
      " — " +
      total +
      " ч. (" +
      String(pairs).replace(".", ",") +
      " " +
      unit +
      ").\n" +
      parts.join(" "),
    navigate: "teacher-reports",
    planQuery,
  };
}
