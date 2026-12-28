import { gradeLabel, readGrades, readTicketGrades } from "./grade-sheet.mjs";
import { readTickets, groupKey } from "./grade-roster.mjs";
import { semesterMark, semesterMarkLabel } from "./semester-sheet.mjs";

export function groupInRequest(query, groups) {
  const text = groupKey(query);
  const matches = groups.filter(
    (g) => groupKey(g).length >= 4 && text.includes(groupKey(g)),
  );
  const unique = matches.filter(
    (g) =>
      !matches.some(
        (other) => other !== g && groupKey(other).includes(groupKey(g)),
      ),
  );
  return unique.length === 1 ? unique[0] : "";
}

export function assessmentInRequest(q) {
  if (/кдз|комплексн.*зач/iu.test(q)) return "complex-credit";
  if (/комплексн.*экз/iu.test(q)) return "complex-exam";
  if (/квалификац/iu.test(q)) return "qualification";
  if (/диф.*зач|(?<!\p{L})дз(?!\p{L})/iu.test(q)) return "differentiated";
  if (/зач[её]т/iu.test(q)) return "credit";
  return "exam";
}

export function planMarks({ raw, kind, first, rows, type, column }) {
  if (!Number.isInteger(first) || first < 1 || first > rows.length)
    throw Error("Укажите первую строку в списке.");
  const clean = raw
    .replace(
      /^(?:(?:поставь|внеси|вставь|заполни|выставь)\s+)?(?:билеты и оценки|оценки|билеты)\s*[:—-]?\s*/iu,
      "",
    )
    .replace(/\r\n?/gu, "\n")
    .replace(/\n$/u, "");
  if (!clean.trim()) throw Error("Вставьте свои значения по порядку списка.");
  const lines = clean.split("\n");
  let grades, tickets;
  if (kind === "both") {
    ({ grades, tickets } = readTicketGrades(clean, type, lines.length));
  } else {
    const cells = lines
      .flatMap((line) =>
        /[;\t,]/u.test(line)
          ? line.split(/[;\t,]/u)
          : line
              .trim()
              .replace(
                /не\s+(явил(?:ся|ась)|допущен[а]?|зачтено|аттестован[а]?)/giu,
                "не~$1",
              )
              .split(/\s+/u)
              .map((x) => x.replaceAll("~", " ")),
      )
      .map((s) => s.trim());
    if (kind === "semester") {
      grades = cells.map((s, i) => {
        const mark = semesterMark(s);
        if (mark === null)
          throw Error("Проверьте отметку для строки " + (first + i) + ".");
        return mark;
      });
    } else if (kind === "grades")
      grades = readGrades(cells.join("\n"), type, cells.length);
    else if (kind === "tickets")
      tickets = readTickets(cells.join("\n"), cells.length);
    else throw Error("Выберите способ вставки.");
  }
  const count = (grades || tickets).length;
  if (first + count - 1 > rows.length)
    throw Error("Значений больше, чем оставшихся строк. Проверьте порядок.");
  const changes = [];
  const next = rows.map((row, i) => {
    const pos = i - first + 1;
    const grade = grades?.[pos],
      ticket = tickets?.[pos];
    if (!grade && !ticket) return row;
    if (!row.name.trim())
      throw Error("Укажите студента в строке " + (i + 1) + ".");
    const update = { ...row };
    const values = [];
    if (kind === "semester") {
      if (!Number.isInteger(column) || column < 0 || column >= row.marks.length)
        throw Error("Выберите предмет.");
      if (grade !== row.marks[column]) {
        values.push([
          semesterMarkLabel(row.marks[column]),
          semesterMarkLabel(grade),
        ]);
        update.marks = row.marks.map((v, j) => (j === column ? grade : v));
      }
    } else {
      if (ticket && ticket !== row.ticket) {
        values.push([row.ticket ? "№ " + row.ticket : "", "№ " + ticket]);
        update.ticket = ticket;
      }
      if (grade && grade !== row.grade) {
        values.push([gradeLabel(row.grade), gradeLabel(grade)]);
        update.grade = grade;
      }
    }
    if (values.length) changes.push({ index: i + 1, name: row.name, values });
    return update;
  });
  if (!changes.length)
    throw Error("Отличий нет. Пропуски и тире оставляют строку без изменений.");
  return { next, changes };
}
