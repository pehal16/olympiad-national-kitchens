import { fail } from "./util.mjs";
import { missingForPublication } from "../shared/sheet-completion.mjs";
import { rosterInitials } from "../shared/grade-roster.mjs";
import { gradeLabel, SHEET_TYPES, MODULE_OUTCOMES, moduleExamSubject } from "../shared/grade-sheet.mjs";
import { semesterLabel } from "../shared/semester-sheet.mjs";

const kinds = new Map([["grade","grade_sheet"],["semester","semester_sheet"]]);
const label = (kind,s) => kind === "semester" ? semesterLabel(s) :
  SHEET_TYPES.find(([key]) => key === s.type)[1];
const summary = (kind,s) => ({
  id:s.id, kind, group:s.group, title:label(kind,s),
  date:kind === "semester" ? s.year : s.date,
  teacher:kind === "semester" ? s.curator : s.teachers.join(", "),
  subject:kind === "grade" ? s.subjects.join(" / ") : "",
});
function preview(kind,s) {
  const semester = kind === "semester";
  const module = !semester && moduleExamSubject(s);
  const tickets = !semester && !module && ["exam","complex-exam"].includes(s.type);
  const columns = semester ? [...s.subjects, "Уваж. (ч)", "Неуваж. (ч)"] :
    [...(tickets ? ["Билет"] : []), "Результат", ...(module ? ["Освоение"] : [])];
  const rows = (semester ? s.students : s.rows).map((row,i) => [
    rosterInitials(row.name) || "Студент № " + (i+1),
    ...(semester ? [...row.marks, row.excused, row.unexcused] : [
      ...(tickets ? [row.ticket] : []), gradeLabel(row.grade),
      ...(module ? [MODULE_OUTCOMES.find(([k]) => k === row.competency)?.[1] || "—"] : []),
    ]),
  ]);
  return { ...summary(kind,s), specialty:s.specialty, columns, rows };
}
export function registerSharedSheets(app,{api,auth,wrap,send,store}) {
  const route = api + "/shared-sheets";
  const visible = (kind,s) => s?.published === true &&
    !missingForPublication(kind,s).length && store.user(s.owner)?.active;
  const get = (req) => {
    const type = kinds.get(req.params.kind);
    return type && store.get(type,req.params.id);
  };
  app.get(route,auth,wrap((req,res) => {
    const result = [];
    for (const [kind,type] of kinds) {
      const records = store.db.prepare(
        "SELECT id FROM objects WHERE kind=? AND json_extract(data,'$.published')=1 ORDER BY updated DESC",
      ).all(type);
      for (const {id} of records) {
        const sheet = store.get(type,id);
        if (visible(kind,sheet)) result.push(summary(kind,sheet));
      }
    }
    send(res,result);
  }));
  app.get(route+"/:kind/:id",auth,wrap((req,res) => {
    const sheet = get(req);
    fail(visible(req.params.kind,sheet),"Ведомость недоступна.",404);
    store.audit(req.user.id,"sheet.viewed",sheet.id);
    send(res,preview(req.params.kind,sheet));
  }));
  app.put(route+"/:kind/:id",auth,wrap((req,res) => {
    const {kind} = req.params;
    const saved = store.transaction(() => {
      const sheet = get(req);
      fail(sheet && sheet.owner === req.user.id,"Ведомость не найдена.",404);
      const {published,revision} = req.body || {};
      fail(typeof published === "boolean","Выберите режим доступа.");
      fail(revision === sheet.revision,"Откройте актуальную ведомость.",409);
      if (published) {
        const missing = missingForPublication(kind,sheet);
        fail(!missing.length,"Заполните поля — " + missing.join(", ") + ".");
      }
      const { id,owner,updatedAt,revision:old,...data } = sheet;
      store.audit(owner,published ? "sheet.published" : "sheet.withdrawn",id);
      return store.put(kinds.get(kind),id,owner,{...data,published},"",old);
    });
    send(res,saved);
  }));
}
