// Column metadata belongs to a particular position, never to a display title.
export const assessmentNames = {
  semester: "Семестровая оценка",
  credit: "Зачёт",
  differentiated: "Дифзачёт",
  exam: "Экзамен",
  "complex-credit": "Комплексный зачёт",
  "complex-exam": "Комплексный экзамен",
  qualification: "Квалификационный экзамен",
};

export const activityNames = [
  ...Object.values(assessmentNames),
  "Пара",
  "Занятие",
  "Лекция",
  "Семинар",
  "Практическое занятие",
  "Лабораторная работа",
  "Консультация",
  "Практика",
  "Контрольная работа",
  "Курсовая работа",
  "Промежуточная аттестация",
  "ГИА",
];

export function columnFromPlan(row) {
  return {
    activity: assessmentNames[row?.kind] ?? "",
    hours: Number.isInteger(row?.hours) ? row.hours : null,
    print: false,
    ...(row?.title ? { planTitle: row.title } : {}),
  };
}

export function semesterColumns(sheet, plan = []) {
  return sheet.subjects.map(
    (title, i) =>
      sheet.subjectDetails?.[i] ??
      columnFromPlan(plan.find((row) => row.title === title)),
  );
}

export function activityLabel(info) {
  return [info?.activity, info?.hours != null ? info.hours + " ч" : ""]
    .filter(Boolean)
    .join(" · ");
}

export function semesterCaptions(sheet) {
  return sheet.subjects.map((title, i) => {
    const details = sheet.subjectDetails?.[i];
    const label = details?.print ? activityLabel(details) : "";
    return label ? title + " (" + label + ")" : title;
  });
}

export function placeColumn(sheet, index, title, details) {
  const subjects = [...sheet.subjects],
    subjectDetails = semesterColumns(sheet);
  const adding = index === subjects.length;
  subjects[index] = title;
  subjectDetails[index] = details;
  return {
    subjects,
    subjectDetails,
    ...(adding
      ? {
          students: sheet.students.map((row) => ({
            ...row,
            marks: [...row.marks, ""],
          })),
        }
      : {}),
  };
}
