import multer from "multer";
import { inspectFile } from "./upload-policy.mjs";
import {
  academicDate,
  MAX_SEMESTER_STUDENTS,
  MAX_SEMESTER_SUBJECTS,
  MAX_SEMESTER_SUBJECT_TITLE,
  semesterMark,
  semesterYear,
} from "../shared/semester-sheet.mjs";
import {
  inspectSemesterWorkbook,
  semesterFileLimit,
} from "./semester-import.mjs";
import { exportSemesterWorkbook } from "./semester-export.mjs";
import {
  semesterTemplate,
  semesterTemplateOptions,
  withSemesterPlan,
} from "./semester-template.mjs";
import { fail, id } from "./util.mjs";

const kind = "semester_sheet";
const text = (value, limit, required = false) => {
  fail(
    typeof value === "string" &&
      value.length <= limit &&
      (!required || value.trim()),
    "Проверьте заполнение и длину полей ведомости.",
  );
  return value.trim();
};
const hours = (value) => {
  fail(
    value === null || (Number.isInteger(value) && value >= 0 && value <= 10000),
    "Введите целое число часов от 0 до 10 000.",
  );
  return value;
};

export function validateSemesterSheet(input) {
  fail(
    input && [1, 2].includes(input.term),
    "Выберите первый или второй семестр.",
  );
  fail(
    Array.isArray(input.subjects) &&
      input.subjects.length <= MAX_SEMESTER_SUBJECTS,
    "Добавьте до 60 граф дисциплин.",
  );
  const subjects = input.subjects.map((title) =>
    text(title, MAX_SEMESTER_SUBJECT_TITLE, true),
  );
  fail(
    Array.isArray(input.students) &&
      input.students.length <= MAX_SEMESTER_STUDENTS,
    "Добавьте до 200 учащихся.",
  );
  let subjectDetails;
  if (input.subjectDetails !== undefined) {
    fail(Array.isArray(input.subjectDetails) && input.subjectDetails.length === subjects.length,
      "Проверьте количество граф и видов занятий.");
    subjectDetails = input.subjectDetails.map(info => {
      fail(info && typeof info.print === "boolean", "Проверьте параметры графы.");
      return {
        activity: text(info.activity, 100),
        hours: hours(info.hours),
        print: info.print,
        ...(info.planTitle ? {planTitle: text(info.planTitle, MAX_SEMESTER_SUBJECT_TITLE, true)} : {}),
      };
    });
  }
  const students = input.students.map((student) => {
    fail(
      student &&
        Array.isArray(student.marks) &&
        student.marks.length === subjects.length,
      "Количество оценок в строке должно совпадать с количеством дисциплин.",
    );
    const marks = student.marks.map((value) => {
      fail(
        typeof value === "string" && value.length <= 24,
        "Проверьте значение оценки.",
      );
      const mark = semesterMark(value);
      fail(
        mark !== null,
        "Используйте оценку 2–5 или выберите предусмотренный статус.",
      );
      return mark;
    });
    const name = text(student.name, 160, true);
    fail(/\p{L}/u.test(name), "Укажите Ф.И.О. студента.");
    return {
      name,
      marks,
      excused: hours(student.excused),
      unexcused: hours(student.unexcused),
    };
  });
  const year = semesterYear(input.year);
  const start = academicDate(input.start);
  const end = academicDate(input.end);
  fail(!input.year || year, "Введите учебный год, например 2026/27.");
  fail(
    (!input.start || start) &&
      (!input.end || end) &&
      (!start || !end || start <= end),
    "Проверьте даты начала и окончания семестра.",
  );
  if (year) {
    const years = [year.slice(0, 4), "20" + year.slice(-2)];
    fail(
      [start, end].every((date) => !date || years.includes(date.slice(0, 4))),
      "Даты семестра должны входить в указанный учебный год.",
    );
  }
  const course = text(input.course, 1);
  fail(!course || /^[1-6]$/u.test(course), "Курс должен быть от 1 до 6.");
  return {
    group: text(input.group, 80),
    ...(input.label ? { label: text(input.label, 80) } : {}),
    year,
    term: input.term,
    course,
    ...(input.manualCourse === true && course ? {manualCourse:true} : {}),
    specialty: text(input.specialty, 200),
    curator: text(input.curator, 160),
    start,
    end,
    hours: hours(input.hours),
    plannedHours: hours(input.plannedHours ?? null),
    ...(input.manualPlannedHours === true ? {manualPlannedHours:true} : {}),
    ...(subjectDetails ? {subjectDetails} : {}),
    subjects,
    students,
  };
}

export function registerSemesterSheets(app, { api, auth, wrap, send, store }) {
  const route = api + "/semester-sheets";
  const privateResponse = (res, value) =>
    send(res.set("Cache-Control", "private, no-store"), value);
  const pick = (req, applyPlan = true) => {
    const record = store.get(kind, req.params.key);
    fail(
      record && record.owner === req.user.id,
      "Семестровая ведомость не найдена.",
      404,
    );
    return applyPlan ? withSemesterPlan(record) : record;
  };
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: semesterFileLimit, files: 1, fields: 0 },
  }).single("file");
  app.get(
    route,
    auth,
    wrap((req, res) =>
      privateResponse(
        res,
        store
          .list(kind, req.user.id)
          .map(withSemesterPlan)
          .map(({ id, group, term, year, course, students, label }) => ({
            label,
            id,
            group,
            term,
            year,
            course,
            count: students.length,
          })),
      ),
    ),
  );
  app.get(
    route + "/options",
    auth,
    wrap((req, res) =>
      privateResponse(res, semesterTemplateOptions(store, req.user.id)),
    ),
  );
  app.get(
    route + "/template",
    auth,
    wrap((req, res) => {
      const group = text(req.query.group, 80, true);
      const term = Number(req.query.term);
      fail(
        /^[\p{L}\p{M}\d №./–—−-]+$/u.test(group) && [1, 2].includes(term),
        "Выберите обозначение группы и семестр.",
      );
      privateResponse(res, semesterTemplate(store, req.user.id, group, term));
    }),
  );
  app.post(
    route + "/inspect",
    auth,
    (req, res, next) =>
      upload(req, res, (error) => {
        if (error) {
          return res
            .status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
            .set("Cache-Control", "no-store")
            .json({
              ok: false,
              error: "Выберите один файл .xlsx размером до 5 МБ.",
            });
        }
        next();
      }),
    wrap(async (req, res) => {
      fail(
        req.file && /\.xlsx$/iu.test(req.file.originalname),
        "Выберите книгу Excel .xlsx.",
      );
      inspectFile(req.file.originalname, req.file.buffer, 32 * 1024 * 1024);
      privateResponse(
        res,
        await inspectSemesterWorkbook(req.file.buffer, req.file.originalname),
      );
    }),
  );
  app.post(
    route,
    auth,
    wrap((req, res) => {
      const saved = store.put(
        kind,
        id("semester"),
        req.user.id,
        withSemesterPlan(validateSemesterSheet(req.body)),
      );
      privateResponse(res.status(201), saved);
    }),
  );
  app.get(
    route + "/:key",
    auth,
    wrap((req, res) => privateResponse(res, pick(req))),
  );
  app.delete(
    route + "/:key",
    auth,
    wrap((req, res) => {
      store.transaction(() => {
        const current = pick(req);
        fail(
          req.body?.revision === current.revision,
          "Ведомость изменилась. Откройте её заново перед удалением.",
          409,
        );
        store.remove(kind, current.id);
      });
      privateResponse(res, { deleted: true });
    }),
  );
  app.put(
    route + "/:key",
    auth,
    wrap((req, res) => {
      const values = withSemesterPlan(validateSemesterSheet(req.body));
      const saved = store.transaction(() => {
        const current = pick(req, false);
        fail(
          req.body.revision === current.revision,
          "Ведомость изменена в другой вкладке. Откройте свежую редакцию.",
          409,
        );
        if (current.label && req.body.label === undefined) values.label = current.label;
        // An old editor cannot carry manual column metadata through a reorder.
        if (req.body.subjectDetails === undefined && current.subjectDetails) {
          fail(JSON.stringify(values.subjects) === JSON.stringify(current.subjects),
            "Обновите страницу перед изменением состава дисциплин.", 409);
          values.subjectDetails = current.subjectDetails;
        }
        if (current.manualPlannedHours && req.body.manualPlannedHours === undefined) {
          values.manualPlannedHours = true;
          values.plannedHours = current.plannedHours;
        }
        return store.put(kind, current.id, current.owner, values);
      });
      privateResponse(res, saved);
    }),
  );
  app.get(
    route + "/:key/xlsx",
    auth,
    wrap(async (req, res) => {
      const sheet = pick(req);
      fail(req.query.revision === undefined || req.query.revision === String(sheet.revision),
        "Ведомость изменилась. Откройте её заново перед печатью.",409);
      fail(
        sheet.group &&
          sheet.year &&
          sheet.subjects.length &&
          sheet.students.length,
        "Для выгрузки укажите группу, учебный год, дисциплины и список студентов.",
      );
      const file = await exportSemesterWorkbook(sheet);
      res
        .set("Cache-Control", "private, no-store")
        .attachment("semestrovaya-vedomost.xlsx")
        .type(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        .send(file);
    }),
  );
}
