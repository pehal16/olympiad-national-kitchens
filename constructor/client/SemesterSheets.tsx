import { useEffect, useMemo, useRef, useState } from "react";
import { SemesterColumn, HoursPair, type ColumnInfo } from "./SemesterColumn";
import { semesterColumns, semesterCaptions, placeColumn, activityLabel, columnFromPlan } from "../shared/semester-columns.mjs";
import { reportPlan } from "../shared/report-tariff.mjs";
import { StudentPosition } from "./StudentPosition";
import { moveRow } from "../shared/grade-roster.mjs";
import type { ClipboardEvent } from "react";
import {
  ChevronDown,
  Maximize2,
  Pencil,
  Minimize2,
  Pin,
  ArrowDown,
  ArrowRight,
  ClipboardList,
  Download,
  Eye,
  FileUp,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { api, blobRequest, download } from "./api";
import { Button, IconButton, Input, Modal, Select, Textarea } from "./ui";
import { rosterPath } from "./GradeRosterEditor";
import type { GradeRoster } from "./GradeRosterEditor";
import {
  groupKey,
  inspectRoster,
  rosterNameKey,
  rosterAdditions,
  rosterInitials,
} from "../shared/grade-roster.mjs";
import {
  blankSemester,
  currentSemesterPeriod,
  MAX_SEMESTER_STUDENTS,
  MAX_SEMESTER_SUBJECTS,
  MAX_SEMESTER_SUBJECT_TITLE,
  readSemesterPaste,
  SEMESTER_ABSENCE_HEADERS,
  SEMESTER_GRADE_TOTALS,
  SEMESTER_MARKS,
  semesterCourse,
  semesterLabel,
  semesterMark,
  semesterMarkLabel,
  semesterNumber,
  semesterPersonHours,
  semesterStudent,
  semesterSummary,
  semesterYear,
} from "../shared/semester-sheet.mjs";
import "./semester-sheets.css";
import {ChefTools} from "./ChefSlot";
import {ChefCreate,ChefMarks} from "./ChefSheet";
import { SemesterTransfer } from "./SemesterTransfer";
import { printSheet } from "./print-sheet";
import { missingForPublication } from "../shared/sheet-completion.mjs";
import { PublishSheet } from "./SharedSheets";

type Student = {
  name: string;
  marks: string[];
  excused: number | null;
  unexcused: number | null;
};
export type Sheet = {
  label?: string;
  manualCourse?: boolean;
  id?: string;
  revision?: number;
  group: string;
  year: string;
  term: number;
  course: string;
  specialty: string;
  curator: string;
  start: string;
  end: string;
  hours: number | null;
  plannedHours: number | null;
  manualPlannedHours?: boolean;
  subjectDetails?: ColumnInfo[];
  subjects: string[];
  students: Student[];
};
type Saved = {
  label?: string;
  id: string;
  group: string;
  year: string;
  term: number;
  course: string;
  count: number;
};
type StudentTab = {
  kind: "students";
  name: string;
  draft: Sheet;
  issues: string[];
  reviewCount: number;
};
type AggregateTab = {
  kind: "aggregate";
  name: string;
  rows: {
    row: number;
    group: string;
    subject: string;
    size: number | null;
    distribution: (number | null)[];
    missing: number | null;
    passRate: number | null;
    qualityRate: number | null;
    issues: string[];
  }[];
};
type WorkbookReview = {
  tabs: (StudentTab | AggregateTab)[];
  skipped: string[];
};
type Flush = (callback: (() => Promise<void>) | null) => void;
type Template = {
  draft: Sheet;
  forms: string[];
  source: { title: string; url: string; coverage: string } | null;
};
type SemesterOptions = { year: string; term: number; groups: string[] };


const markOptions = SEMESTER_MARKS.map((mark) => (
  <option key={mark} value={mark}>
    {mark === "н/а" ? "Н/А — не аттестован" : mark || "—"}
  </option>
));
const route = "/semester-sheets";
const pct = new Intl.NumberFormat("ru", {
  style: "percent",
  maximumFractionDigits: 1,
});
const decimal = new Intl.NumberFormat("ru", { maximumFractionDigits: 2 });
const integer = new Intl.NumberFormat("ru");
const percent = (value: number | null) =>
  value === null ? "—" : pct.format(value);
const mean = (value: number | null) =>
  value === null ? "—" : decimal.format(value);
const hours = (value: string) => (value === "" ? null : Number(value));
const documents =
  "https://gorlkts.gosuslugi.ru/svedeniya-ob-obrazovatelnoy-organizatsii/dokumenty/";

function AggregateReview({ report }: { report: AggregateTab }) {
  return (
    <article className="semester-review-tab">
      <h3>{report.name}</h3>
      <p>
        Свод по дисциплинам. Проценты пересчитаны по численности группы и
        распределению оценок.
      </p>
      <div
        className="semester-table-region"
        tabIndex={0}
        role="region"
        aria-label="Свод по дисциплинам"
      >
        <table className="semester-table semester-analysis-table">
          <thead>
            <tr>
              {[
                "Строка",
                "Группа",
                "Дисциплина",
                "Студентов",
                "2",
                "3",
                "4",
                "5",
                "Н/А",
                "Успеваемость",
                "Доля «4» и «5»",
                "Проверка",
              ].map((label) => (
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.row}>
                <td>{row.row}</td>
                <td>{row.group || "—"}</td>
                <th scope="row">{row.subject || "—"}</th>
                <td>{row.size ?? "—"}</td>
                {row.distribution.map((amount, index) => (
                  <td key={index}>{amount ?? "—"}</td>
                ))}
                <td>{row.missing ?? "—"}</td>
                <td>{percent(row.passRate)}</td>
                <td>{percent(row.qualityRate)}</td>
                <td>{row.issues.join(" ") || "Расхождений нет"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function RegisterPreview({
  sheet,
  stats,
}: {
  sheet: Sheet;
  stats: ReturnType<typeof semesterSummary>;
}) {
  const personHours = semesterPersonHours(sheet);
  const dates = [sheet.start, sheet.end]
    .filter(Boolean)
    .map((date) => date.split("-").reverse().join("."));
  return (
    <div
      className="semester-print-scroll"
      role="region"
      aria-label="Бланк ведомости"
      tabIndex={0}
    >
      <article className="semester-paper">
        <header>
          <h3>ВЕДОМОСТЬ</h3>
          <strong>о посещаемости и успеваемости</strong>
        </header>
        <div className="semester-paper-details">
          <span>Группа {sheet.group}</span>
          <span>{sheet.year} учебный год</span>
          <span>{semesterLabel(sheet)}</span>
          {sheet.course && <span>{sheet.course}-й курс</span>}
          {sheet.specialty && <span>{sheet.specialty}</span>}
          {dates.length > 0 && <span>{dates.join(" — ")}</span>}
          {sheet.curator && <span>Куратор {sheet.curator}</span>}
          {sheet.plannedHours !== null && (
            <span>
              По плану {integer.format(sheet.plannedHours)} акад. ч. на студента
            </span>
          )}
          {personHours !== null && (
            <span>{integer.format(personHours)} чел.-ч по группе</span>
          )}
          {sheet.hours !== null && (
            <span>Проведено {integer.format(sheet.hours)} ч</span>
          )}
        </div>
        <table
          className="semester-paper-table"
          aria-label="Оценки в печатной ведомости"
        >
          <thead>
            <tr>
              <th colSpan={2}>Список группы</th>
              <th colSpan={sheet.subjects.length}>
                Дисциплины, МДК и практики
              </th>
              <th colSpan={5}>Итоги по студенту</th>
              <th colSpan={3}>Пропущено занятий, ч</th>
            </tr>
            <tr>
              <th scope="col">№</th>
              <th scope="col" className="semester-paper-name">
                Ф.И.О. студента
              </th>
              {[
                ...semesterCaptions(sheet),
                ...SEMESTER_GRADE_TOTALS.map((mark) => `Кол-во «${mark}»`),
                "Средний балл",
                ...SEMESTER_ABSENCE_HEADERS,
              ].map((title, i) => (
                <th scope="col" key={i} className="semester-paper-vertical">
                  <span>{title}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.students.map((student, r) => (
              <tr key={r}>
                <td>{r + 1}</td>
                <th scope="row">{student.name}</th>
                {student.marks.map((mark, c) => (
                  <td key={c}>{semesterMarkLabel(mark)}</td>
                ))}
                {SEMESTER_GRADE_TOTALS.map((mark) => (
                  <td key={mark}>{stats.students[r].counts[mark]}</td>
                ))}
                <td>
                  {stats.students[r].average === null
                    ? ""
                    : mean(stats.students[r].average)}
                </td>
                {SEMESTER_ABSENCE_HEADERS.map((title) => (
                  <td key={title} />
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="semester-mean-row">
              <th scope="row" colSpan={2}>Средний балл группы</th>
              <td colSpan={sheet.subjects.length + SEMESTER_GRADE_TOTALS.length} />
              <td>{mean(stats.grades.average)}</td>
              <td colSpan={SEMESTER_ABSENCE_HEADERS.length} />
            </tr>
            {[...SEMESTER_GRADE_TOTALS, "н/а"].map((mark) => (
              <tr key={mark}>
                <th scope="row" colSpan={2}>
                  Количество «{semesterMarkLabel(mark)}»
                </th>
                {sheet.subjects.map((_, i) => (
                  <td key={i}>{stats.subjects[i].counts[mark]}</td>
                ))}
                <td colSpan={8} />
              </tr>
            ))}
          </tfoot>
        </table>
        <dl className="semester-paper-totals">
          <dt>Студентов по списку</dt>
          <dd>{stats.total}</dd>
          {stats.gradedRows < stats.total && (
            <>
              <dt>Учтено в процентах</dt>
              <dd>{stats.gradedRows} из {stats.total}</dd>
            </>
          )}
          <dt>Успеваемость группы</dt>
          <dd>{percent(stats.groupPassRate)}</dd>
          <dt>Качество знаний</dt>
          <dd>{percent(stats.groupQualityRate)}</dd>
        </dl>
        <div className="semester-paper-signatures">
          <p>Куратор ________________________</p>
          <p>Заведующий отделением ________________________</p>
        </div>
      </article>
    </div>
  );
}

function StudentName({name,index,change}:{name:string;index:number;change:(value:string)=>void}){
  const [editing,setEditing]=useState(false);
  if(!editing)return <button type="button" className="semester-student-rename" aria-label={"Изменить ФИО студента "+(index+1)} onClick={()=>setEditing(true)}>{name}</button>;
  return <input aria-label={"Новое ФИО студента "+(index+1)} autoFocus maxLength={160}
    defaultValue={name} onFocus={e=>e.target.select()}
    onKeyDown={event=>{
      if(event.key==="Escape") {event.currentTarget.value=name;event.currentTarget.blur()}
      if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur()}
    }}
    onBlur={event=>{
      const value=event.currentTarget.value.trim();
      if(value!==name && /\p{L}/u.test(value))change(rosterInitials(value)||value);
      setEditing(false);
    }}/>;
}
export default function SemesterSheets({
  registerFlush,
}: {
  registerFlush: Flush;
}) {
  const [list, setList] = useState<Saved[]>([]);
  const [options, setOptions] = useState<SemesterOptions>(() => ({
    ...currentSemesterPeriod(),
    groups: [],
  }));
  const [sheet, setSheet] = useState<Sheet>(() => ({
    ...blankSemester(options.year),
    term: options.term,
  }));
  const [guided, setGuided] = useState(true);
  const [template, setTemplate] = useState<Template | null>(null);
  const [groupText, setGroupText] = useState("");
  const [customGroup, setCustomGroup] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [across, setAcross] = useState(false);
  const [column, setColumn] = useState(0);
  const [editing, setEditing] = useState<number|null>(null);
  const [showAttendance, setShowAttendance] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [report, setReport] = useState<WorkbookReview | null>(null);
  const [checks, setChecks] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [student, setStudent] = useState("");
  const [rosterPaste, setRosterPaste] = useState("");
  const current = useRef<Sheet | null>(sheet);
  const changed = useRef(false);
  const saving = useRef<Promise<void> | null>(null);
  const rosterRequest = useRef<Promise<void> | null>(null);
  const choosing = useRef(false);
  const startSeparate = useRef(false);
  const refresh = async () => setList(await api(route));
  const reportFailure = (cause: unknown) => setError((cause as Error).message);

  useEffect(() => {
    if (editing !== null || (!expanded && !showPreview)) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (showPreview) setShowPreview(false);
      else setExpanded(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded, showPreview, editing]);

  function resetGrid() {
    setColumn(0);
    setShowAttendance(false);
    grid.current?.scrollTo(0, 0);
  }
  function replace(next: Sheet, isDirty: boolean) {
    current.current = next;
    changed.current = isDirty;
    setSheet(next);
    setDirty(isDirty);
    setNotice("");
  }
  function edit(patch: Partial<Sheet>) {
    if (current.current) replace({ ...current.current, ...patch }, true);
  }
  async function save() {
    if (rosterRequest.current) await rosterRequest.current;
    if (saving.current) return saving.current;
    if (!current.current || !changed.current) return;
    saving.current = (async () => {
      while (current.current && changed.current) {
        const draft = current.current;
        const saved: Sheet = draft.id
          ? await api(route + "/" + draft.id, draft, "PUT")
          : await api(route, draft);
        if (current.current === draft) replace(saved, false);
        else
          replace(
            { ...current.current!, id: saved.id, revision: saved.revision },
            true,
          );
      }
      setNotice("");
      await refresh();
    })();
    try {
      await saving.current;
    } finally {
      saving.current = null;
    }
  }
  useEffect(() => {
    void refresh().catch(reportFailure);
    void api(route + "/options")
      .then(setOptions)
      .catch(reportFailure);
    registerFlush(save);
    const unload = (event: BeforeUnloadEvent) => {
      if (changed.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", unload);
    return () => {
      registerFlush(null);
      window.removeEventListener("beforeunload", unload);
    };
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      reportFailure(cause);
    } finally {
      setBusy(false);
    }
  }
  async function open(
    next: Sheet | string,
    issues: string[] = [],
    fromPlan = false,
  ) {
    await save();
    replace(
      typeof next === "string" ? await api(route + "/" + next) : next,
      typeof next !== "string" && next.students.length > 0,
    );
    resetEditor(issues, fromPlan);
  }
  function resetEditor(issues: string[], fromPlan: boolean) {
    startSeparate.current = false;
    setChecks(issues);
    setSubject("");
    setStudent("");
    setRosterPaste("");
    setShowImport(false);
    setGuided(fromPlan);
    setTemplate(null);
    resetGrid();
    setCustomGroup(false);
    setGroupText("");
  }
  async function begin() {
    await open({ ...blankSemester(options.year), term: options.term }, [], true);
    startSeparate.current = true;
    setNotice("Новая ведомость. Ранее сохранённые ведомости доступны в списке.");
  }
  async function deleteSheet() {
    const draft = current.current;
    if (!draft?.id || saving.current) return;
    const label = [draft.group || "Черновик", semesterLabel(draft), draft.year]
      .filter(Boolean)
      .join(" · ");
    if (
      !window.confirm(
        "Удалить ведомость «" +
          label +
          "» из вашего кабинета? Восстановить её и оценки будет нельзя.",
      )
    )
      return;
    saving.current = api(
      route + "/" + draft.id,
      { revision: draft.revision },
      "DELETE",
    ).then(() => {
      setList((items) => items.filter((item) => item.id !== draft.id));
      replace({ ...blankSemester(options.year), term: options.term }, false);
      resetEditor([], true);
      setReport(null);
      setNotice("Ведомость удалена");
    });
    try {
      await saving.current;
    } finally {
      saving.current = null;
    }
  }
  function getTemplate(group: string, term: number): Promise<Template> {
    return api(
      route + "/template?group=" + encodeURIComponent(group) + "&term=" + term,
    );
  }
  function chooseTemplate(group: string, term: number) {
    const snapshot = current.current;
    if (!snapshot || choosing.current) return;
    if (!group.trim()) {
      if (!snapshot.group) replace({ ...snapshot, term }, changed.current);
      return;
    }
    if (
      groupKey(snapshot.group) === groupKey(group) &&
      snapshot.term === term
    ) {
      setCustomGroup(false);
      return;
    }
    choosing.current = true;
    void run(async () => {
      try {
        const result = await getTemplate(group, term);
        // A teacher can enter columns or students before choosing the first group.
        // Keep that draft and fill only the missing parts from the catalog.
        if (!snapshot.id && !snapshot.group && (snapshot.subjects.length ||
            snapshot.students.length || snapshot.manualPlannedHours || snapshot.manualCourse ||
            snapshot.specialty || snapshot.start || snapshot.end || snapshot.hours !== null)) {
          const draft = result.draft;
          const custom = snapshot.subjects.length > 0;
          const subjects = custom ? snapshot.subjects : draft.subjects;
          const people = snapshot.students.length ? snapshot.students : draft.students;
          replace({
            ...snapshot, group: draft.group, term, subjects,
            subjectDetails: custom ? semesterColumns(snapshot) : draft.subjectDetails,
            students: people.map(row => ({
              ...row, marks: snapshot.students.length && custom ? row.marks : subjects.map(()=>""),
            })),
            specialty: snapshot.specialty || draft.specialty,
            course: snapshot.manualCourse ? snapshot.course : draft.course,
            plannedHours: snapshot.manualPlannedHours ? snapshot.plannedHours : draft.plannedHours,
          }, true);
          setTemplate(result);
          setCustomGroup(false);
          setGuided(true);
          setNotice("Группа выбрана. Введённые вручную данные оставлены в этой ведомости.");
          return;
        }
        const sameGroup =
          groupKey(snapshot.group) === groupKey(result.draft.group);
        const separate = !snapshot.id && (startSeparate.current || !!snapshot.label?.trim());
        const candidates = separate ? [] : list.filter(
          (entry) =>
            entry.year === result.draft.year &&
            entry.term === term &&
            groupKey(entry.group) === groupKey(result.draft.group),
        );
        const hasResults = snapshot.students.some(
          (row) =>
            row.marks.some(Boolean) ||
            row.excused !== null ||
            row.unexcused !== null,
        );
        const manuallyChanged =
          template &&
          (snapshot.manualPlannedHours || snapshot.manualCourse ||
            snapshot.specialty !== template.draft.specialty ||
            JSON.stringify(snapshot.subjectDetails) !== JSON.stringify(template.draft.subjectDetails) ||
            snapshot.subjects.length !== template.draft.subjects.length ||
            snapshot.subjects.some(
              (title, i) => title !== template.draft.subjects[i],
            ) ||
            snapshot.students.length !== template.draft.students.length ||
            snapshot.students.some(
              (row, i) => row.name !== template.draft.students[i]?.name,
            ));
        if (
          snapshot.id ||
          (!template && (snapshot.subjects.length || snapshot.students.length || snapshot.manualPlannedHours)) ||
          hasResults ||
          manuallyChanged ||
          (snapshot.group && snapshot.curator && !sameGroup) ||
          snapshot.hours !== null ||
          snapshot.start ||
          snapshot.end
        )
          await save();
        const target =
          candidates.length === 1
            ? await api(route + "/" + candidates[0].id)
            : {
                ...result.draft,
                label: !snapshot.group || sameGroup ? snapshot.label : "",
                curator: !snapshot.group || sameGroup ? snapshot.curator : "",
              };
        resetGrid();
        replace(target, !target.id);
        setCustomGroup(false);
        setGroupText("");
        setGuided(true);
        setTemplate(result);
        setChecks([]);
        setRosterPaste("");
        setStudent("");
        setSubject("");
        if (candidates.length > 1)
          setNotice(
            "Для группы есть несколько сохранённых ведомостей. Выберите нужную в списке «Сохранённые ведомости».",
          );
      } finally {
        choosing.current = false;
      }
    });
  }
  function loadGroupRoster() {
    if (rosterRequest.current) return rosterRequest.current;
    const draft = current.current;
    if (!draft?.group.trim()) return;
    let task: Promise<void>;
    task = api(rosterPath(draft.group))
      .then((record: GradeRoster) => {
        if (current.current !== draft) return;
        const additions=rosterAdditions(draft.students.map(r=>r.name),record.names);
        if (additions.length) {
          edit({students:[...draft.students,...additions.map(name=>semesterStudent(name,draft.subjects.length))]});
          setNotice("Добавлено студентов — "+additions.length+".");
        } else setNotice(record.names.length?"Все студенты группы уже в ведомости.":"Список группы пока пуст. Добавьте студентов вручную.");
      })
      .catch(reportFailure)
      .finally(() => {
        if (rosterRequest.current === task) rosterRequest.current = null;
      });
    rosterRequest.current = task;
    return task;
  }
  function appendSubjects(titles: string[], fromPlan = false) {
    if (!sheet) return;
    const known = new Set(sheet.subjects.map(rosterNameKey));
    if (fromPlan) for (const info of columns) if (info.planTitle) known.add(rosterNameKey(info.planTitle));
    const added = titles
      .map((title) => title.trim())
      .filter((title) => {
        const key = rosterNameKey(title);
        if (!key || known.has(key)) return false;
        known.add(key);
        return true;
      });
    if (!added.length) {
      setNotice("Эти дисциплины уже есть в ведомости.");
      return;
    }
    if (sheet.subjects.length + added.length > MAX_SEMESTER_SUBJECTS) {
      setError("В ведомости может быть до 60 граф дисциплин.");
      return;
    }
    edit({
      subjects: [...sheet.subjects, ...added],
      subjectDetails: [...columns,...added.map(title=>columnFromPlan(planRows.find(row=>row.title===title)))],
      students: sheet.students.map((row) => ({
        ...row,
        marks: [...row.marks, ...added.map(() => "")],
      })),
    });
    setSubject("");
    setError("");
  }
  async function addPlan() {
    if (!sheet) return;
    const result = await getTemplate(sheet.group, sheet.term);
    if (
      !result.draft.subjects.length ||
      semesterYear(sheet.year) !== result.draft.year
    )
      throw Error(
        "Для выбранной группы, семестра и учебного года нет подтверждённого плана.",
      );
    setTemplate(result);
    if (!sheet.manualPlannedHours) edit({ plannedHours: result.draft.plannedHours });
    appendSubjects(result.draft.subjects, true);
  }
  function removeSubject(index: number) {
    if (
      !sheet ||
      (sheet.students.some((row) => row.marks[index]) &&
        !window.confirm("Удалить дисциплину и все результаты по ней?"))
    )
      return;
    setColumn(0);
    edit({
      subjects: sheet.subjects.filter((_, i) => i !== index),
      subjectDetails: columns.filter((_, i) => i !== index),
      students: sheet.students.map((row) => ({
        ...row,
        marks: row.marks.filter((_, i) => i !== index),
      })),
    });
  }
  function moveItem(target: "students" | "subjects", from: number, to: number) {
    const active = current.current!;
    if (to < 0 || to >= active[target].length) return;
    if (target === "students") return edit({students: moveRow(active.students, from, to)});
    resetGrid();
    edit({
      subjects: moveRow(active.subjects, from, to),
      subjectDetails: moveRow(columns, from, to),
      students: active.students.map(row => ({...row, marks:moveRow(row.marks, from, to)})),
    });
  }
  function arrows(target:"students"|"subjects", index:number) {
    const label = target === "subjects" ? "дисциплину" : "студента";
    return <span className="semester-move">
      {[-1,1].map(delta => <button key={delta} type="button"
        aria-label={`Переместить ${label} ${index+1} ${delta < 0 ? "вверх" : "вниз"}`}
        disabled={index+delta < 0 || index+delta >= sheet[target].length}
        onClick={()=>moveItem(target,index,index+delta)}>{delta < 0 ? "↑" : "↓"}</button>)}
    </span>;
  }
  function removeStudent(index:number) {
    const draft=current.current;
    const row=draft?.students[index];
    if(!draft||!row)return;
    if((row.marks.some(Boolean)||row.excused!==null||row.unexcused!==null)&&
      !window.confirm("Удалить студента и внесённые результаты только из этой ведомости?"))return;
    edit({students:draft.students.filter((_,i)=>i!==index)});
  }
  function appendStudents(names: string[]) {
    if (!sheet) return;
    const existing = new Set(
      sheet.students.map((row) => rosterNameKey(row.name)),
    );
    const newNames = names
      .map((name) => rosterInitials(name) || name.trim())
      .filter((name) => {
        const key = rosterNameKey(name);
        if (!key || existing.has(key)) return false;
        existing.add(key);
        return true;
      });
    if (
      !newNames.length ||
      newNames.some((name) => name.length > 160 || !/\p{L}/u.test(name))
    ) {
      setError("Проверьте Ф.И.О. и повторы в списке.");
      return;
    }
    if (sheet.students.length + newNames.length > MAX_SEMESTER_STUDENTS) {
      setError("В ведомости может быть до 200 студентов.");
      return;
    }
    edit({
      students: [
        ...sheet.students,
        ...newNames.map((name) => semesterStudent(name, sheet.subjects.length)),
      ],
    });
    setStudent("");
    setRosterPaste("");
    setError("");
    if (newNames.length !== names.length)
      setNotice("Студенты, которые уже были в ведомости, пропущены.");
  }
  function editStudent(index: number, patch: Partial<Student>) {
    const active = current.current;
    if (!active) return;
    edit({
      students: active.students.map((row, i) =>
        i === index ? { ...row, ...patch } : row,
      ),
    });
  }
  function editMark(row: number, column: number, mark: string) {
    const student = current.current?.students[row];
    if (!student) return;
    editStudent(row, {
      marks: student.marks.map((value, i) => (i === column ? mark : value)),
    });
  }
  function focusMark(row: number, col: number) {
    const target = grid.current?.querySelector<HTMLInputElement>(
      '[data-semester-row="' + row + '"][data-semester-col="' + col + '"]',
    );
    if (!target) return false;
    target.focus({ preventScroll: true });
    target.select();
    // Keep the dropdown visible as well as the input when moving horizontally.
    (target.closest("td") ?? target).scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    if (row === 0 && grid.current) grid.current.scrollTop = 0;
    return true;
  }
  function advance(row: number, col: number, horizontal = across, step = 1) {
    const width = sheet.subjects.length,
      height = sheet.students.length;
    const index = (horizontal ? row * width + col : col * height + row) + step;
    if (index < 0 || index >= width * height) return false;
    return horizontal
      ? focusMark(Math.floor(index / width), index % width)
      : focusMark(index % height, Math.floor(index / height));
  }
  function jumpToSubject(c: number) {
    setColumn(c);
    const first = sheet.students.findIndex((student) => !student.marks[c]);
    focusMark(Math.max(first, 0), c);
  }
  function pasteMarks(
    event: ClipboardEvent<HTMLInputElement | HTMLSelectElement>,
    r: number,
    c: number,
  ) {
    if (!sheet) return;
    const text = event.clipboardData.getData("text/plain");
    if (!text) return;
    event.preventDefault();
    try {
      const block = readSemesterPaste(
        text,
        sheet.students.length - r,
        sheet.subjects.length - c,
      );
      edit({
        students: sheet.students.map((row, i) =>
          block[i - r]
            ? {
                ...row,
                marks: row.marks.map(
                  (value, j) => block[i - r][j - c] ?? value,
                ),
              }
            : row,
        ),
      });
      setError("");
      setNotice("Оценки вставлены. Проверьте заполненный диапазон.");
    } catch (cause) {
      reportFailure(cause);
    }
  }
  async function inspect(file: File) {
    setReport(null);
    if (!/\.xlsx$/iu.test(file.name) || file.size > 5 * 1024 * 1024)
      throw Error("Выберите .xlsx размером до 5 МБ.");
    const form = new FormData();
    form.append("file", file);
    setReport(await api(route + "/inspect", form));
  }
  async function exportWorkbook(print = false) {
    await save();
    const draft = current.current;
    if (!draft?.id) return;
    const filename = `Семестровая ведомость ${draft.group} (${semesterNumber(draft)} семестр)${draft.label ? " — " + draft.label.replace(/[\\/:*?"<>|]/g, "-") : ""}.xlsx`;
    if (print) {
      const {saved,message}=await printSheet("semester",draft,filename);
      if(current.current !== draft) return;
      if(saved) replace(saved,false);
      setShowPreview(false);
      setNotice(message);
      return;
    }
    const file = await blobRequest(route + "/" + draft.id + "/xlsx");
    download(file,filename);
  }
  const stats = useMemo(() => (sheet ? semesterSummary(sheet) : null), [sheet]);
  const plan = reportPlan(Number(semesterYear(sheet.year).slice(0,4)),sheet.group,sheet.term);
  const planRows: {title:string;kind?:string;hours?:number|null}[] = plan?.all ?? [];
  const columns: ColumnInfo[] = semesterColumns(sheet,planRows);
  const canExport = !!(
    sheet?.group &&
    semesterYear(sheet.year) &&
    sheet.subjects.length &&
    sheet.students.length
  );
  const knownGroup = options.groups.find(
    (group) => groupKey(group) === groupKey(sheet.group),
  );
  const groups =
    sheet.group && !knownGroup
      ? [sheet.group, ...options.groups]
      : options.groups;
  const personHours = semesterPersonHours(sheet);
  const cellCount = sheet.subjects.length * sheet.students.length;
  return (
    <div className={"semester-layout" + (expanded ? " semester-expanded" : "")}>
      <ChefTools>
        {sheet.students.length>0 && sheet.subjects.length>0 && <ChefMarks
          key={JSON.stringify([sheet.id,sheet.group,sheet.term,sheet.subjects])}
          rows={sheet.students} type="semester" group={sheet.group} subjects={sheet.subjects}
          busy={busy} apply={students=>edit({students})}/>}
        <ChefCreate mode="semester" groups={options.groups} busy={busy} defaultTerm={sheet.term}
          prepare={({group,term})=>void run(async()=>{
            const result=await getTemplate(group,term);
            await open(result.draft,[],true);
            setTemplate(result);
            startSeparate.current=true;
            setNotice("Подготовлена новая ведомость. Проверьте студентов и предметы.");
          })}/>
      </ChefTools>
      <section className="panel semester-editor" aria-busy={busy}>
        <header className="semester-heading">
          <h1>Семестровые ведомости</h1>
          {list.length > 0 && (
            <select
              aria-label="Сохранённые ведомости"
              disabled={busy}
              value={sheet.id || ""}
              onChange={(event) => {
                const id = event.target.value;
                if (id) void run(() => open(id));
              }}
            >
              <option disabled value="">
                Сохранённые ведомости ({list.length})
              </option>
              {list.map((item, index) => (
                <option key={item.id} value={item.id}>
                  {item.label ? item.label + " · " : ""}{item.group || "Черновик"} · {semesterLabel(item)} ·{" "}
                  {item.year} · № {index + 1}
                </option>
              ))}
            </select>
          )}
          <Button onClick={() => run(begin)} disabled={busy}>
            <Plus size={16} /> {dirty ? "Сохранить и начать новую" : "Новая ведомость"}
          </Button>
          <Button
            kind="secondary"
            disabled={busy}
            aria-expanded={showImport}
            onClick={() => setShowImport(!showImport)}
          >
            <FileUp size={17} /> Разобрать Excel
          </Button>
          {sheet.id && (
            <Button
              kind="danger quiet"
              disabled={busy}
              onClick={() => run(deleteSheet)}
            >
              <Trash2 size={16} /> Удалить ведомость
            </Button>
          )}
        </header>
        {showImport && (
          <section className="semester-section">
            <h2>Разбор ведомости Excel</h2>
            <label className="sheet-import-file">
              <span>Файл .xlsx</span>
              <input
                aria-label="Файл Excel для разбора"
                type="file"
                accept=".xlsx"
                disabled={busy}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void run(() => inspect(file));
                }}
              />
            </label>
            {report?.skipped.length ? (
              <p>
                Листы без распознанной ведомости: {report.skipped.join(", ")}.
              </p>
            ) : null}
            {report?.tabs.map((tab, index) =>
              tab.kind === "aggregate" ? (
                <AggregateReview key={index} report={tab} />
              ) : (
                <article className="semester-review-tab" key={index}>
                  <h3>{tab.name}</h3>
                  <p>
                    {tab.draft.group || "Группа не указана"} ·{" "}
                    {semesterLabel(tab.draft)} · {tab.draft.students.length}{" "}
                    студ. · {tab.draft.subjects.length} дисциплин
                  </p>
                  {tab.issues.length > 0 && (
                    <details>
                      <summary>Что проверить перед сохранением</summary>
                      <ul>
                        {tab.issues.map((issue, i) => (
                          <li key={i}>{issue}</li>
                        ))}
                      </ul>
                      {tab.reviewCount > 45 && (
                        <p>Всего замечаний к ячейкам: {tab.reviewCount}.</p>
                      )}
                    </details>
                  )}
                  <Button
                    kind="secondary"
                    disabled={busy}
                    onClick={() => run(() => open(tab.draft, tab.issues))}
                  >
                    Открыть лист в редакторе
                  </Button>
                </article>
              ),
            )}
          </section>
        )}
        {!sheet || !stats ? (
          <div className="semester-empty">
            <ClipboardList size={33} aria-hidden="true" />
            <p>Создайте ведомость или загрузите таблицу с оценками.</p>
            <Button disabled={busy} onClick={() => run(begin)}>
              Создать ведомость
            </Button>
          </div>
        ) : (
          <fieldset className="semester-fieldset" disabled={busy}>
            <PublishSheet kind="semester" sheet={sheet} dirty={dirty} busy={busy}
              change={(published)=>run(async()=>{
                await save();
                const active=current.current!;
                if (!active.id) throw new Error("Сначала сохраните ведомость.");
                const saved=await api("/shared-sheets/semester/"+active.id,{published,revision:active.revision},"PUT");
                replace(saved,false);
                setNotice(published ? "Ведомость готова для куратора группы" : "Ведомость возвращена в черновики");
              })}/>
            <section className="semester-meta" aria-label="Реквизиты">
              {checks.length > 0 && (
                <details className="semester-import-checks">
                  <summary>
                    Замечания к исходной таблице ({checks.length})
                  </summary>
                  <ul>
                    {checks.map((issue, index) => (
                      <li key={index}>{issue}</li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="semester-form semester-basic">
                <div className="semester-group-picker">
                  <Select
                    label="Группа"
                    value={customGroup ? "__other" : knownGroup || sheet.group}
                    options={[
                      ["", "Выберите группу"],
                      ...groups.map((label) => [label, label]),
                      ["__other", "Ввести другую группу"],
                    ]}
                    onChange={(group: string) => {
                      if (group === "__other") {
                        setCustomGroup(true);
                        setGroupText("");
                      } else if (group) chooseTemplate(group, sheet.term);
                      else setCustomGroup(false);
                    }}
                  />
                  {customGroup && (
                    <form
                      className="semester-custom-group"
                      onSubmit={(event) => {
                        event.preventDefault();
                        chooseTemplate(groupText.trim(), sheet.term);
                      }}
                    >
                      <Input
                        label="Обозначение группы"
                        value={groupText}
                        onChange={setGroupText}
                        maxLength={80}
                        required
                      />
                      <Button type="submit" disabled={!groupText.trim()}>
                        Выбрать
                      </Button>
                    </form>
                  )}
                </div>
                <Select
                  label="Семестр"
                  value={String(sheet.term)}
                  options={[1, 2].map((term) => [
                    String(term),
                    sheet.group
                      ? semesterLabel({ ...sheet, term })
                      : term === 1
                        ? "Осенний семестр"
                        : "Весенний семестр",
                  ])}
                  onChange={(value: string) =>
                    guided || sheet.year === options.year
                      ? chooseTemplate(sheet.group, Number(value))
                      : edit({ term: Number(value), plannedHours: null, manualPlannedHours:false })
                  }
                />
                <Input
                  label="Название в кабинете"
                  placeholder="Например, отделение № 1"
                  value={sheet.label || ""}
                  onChange={(label: string) => edit({ label })}
                  maxLength={80}
                />
                <Input
                  label="Куратор группы"
                  value={sheet.curator}
                  onChange={(curator: string) => edit({ curator })}
                  maxLength={160}
                />
              </div>
              <p className="semester-identity">
                {sheet.year && <span>{sheet.year} учебный год</span>}
                {sheet.course && <span>{sheet.course}-й курс</span>}
                {sheet.specialty && <span>{sheet.specialty}</span>}
                {sheet.plannedHours !== null && (
                  <>
                    <span>
                      {integer.format(sheet.plannedHours)} ч на студента
                    </span>
                    {personHours !== null && sheet.students.length > 0 && (
                      <span>
                        {integer.format(personHours)} чел.-ч по группе
                      </span>
                    )}
                  </>
                )}
                {template?.source && (
                  <span>
                    <a
                      href={template.source.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {template.source.title}
                    </a>
                    {template.source.coverage === "confirmed-scan" &&
                      " · Из скана взяты подтверждённые графы. Сверьте полный перечень."}
                  </span>
                )}
              </p>
              {guided && template && !template.source && (
                <p className="semester-help">
                  Для этой группы на выбранный год нет подтверждённого учебного
                  плана. Дисциплины можно добавить ниже.
                </p>
              )}
              {guided && template && !sheet.students.length && (
                <p className="semester-help">
                  В справочнике пока нет списка этой группы. Его можно вставить
                  ниже.
                </p>
              )}
              <div className="semester-options">
                <details className="semester-extra">
                  <summary>Дополнительные реквизиты</summary>
                  <div className="semester-form">
                    <Input
                      label="Учебный год"
                      value={sheet.year}
                      maxLength={12}
                      onChange={(year: string) => {
                        if (year === sheet.year) return;
                        setTemplate(null);
                        setGuided(false);
                        edit({
                          year,
                          manualCourse: false,
                          manualPlannedHours: false,
                          course:
                            semesterCourse(sheet.group, year) || sheet.course,
                          plannedHours: null,
                        });
                      }}
                      placeholder="2026/27"
                    />
                    <Select
                      label="Курс"
                      value={sheet.course}
                      options={[
                        ["", "—"],
                        ...[1, 2, 3, 4, 5, 6].map((n) => [
                          String(n),
                          String(n),
                        ]),
                      ]}
                      onChange={(course: string) => edit({ course, manualCourse: !!course })}
                    />
                    <Input
                      label="Начало периода"
                      type="date"
                      value={sheet.start}
                      onChange={(start: string) => edit({ start })}
                    />
                    <Input
                      label="Конец периода"
                      type="date"
                      value={sheet.end}
                      onChange={(end: string) => edit({ end })}
                    />
                    <Input
                      label="Специальность / профессия"
                      value={sheet.specialty}
                      onChange={(specialty: string) => edit({ specialty })}
                      maxLength={200}
                    />
                    <div className="semester-planned-edit">
                      <HoursPair label="План на студента" value={sheet.plannedHours}
                        onChange={plannedHours=>edit({plannedHours,manualPlannedHours:true})}/>
                      {sheet.manualPlannedHours && plan?.plannedHours!=null && <Button onClick={()=>edit({
                        plannedHours:plan.plannedHours,manualPlannedHours:false,
                      })}>Вернуть по плану · {plan.plannedHours} ч</Button>}
                    </div>
                    <HoursPair label="Проведено на студента" value={sheet.hours}
                      onChange={hours=>edit({hours})}/>
                  </div>
                </details>
                <details
                  className="semester-extra"
                  open={
                    sheet.group &&
                    (!sheet.students.length || !sheet.subjects.length)
                      ? true
                      : undefined
                  }
                >
                  <summary>Редактировать студентов ({sheet.students.length}) и предметы ({sheet.subjects.length})</summary>
                  <p>Меняйте названия и ФИО прямо в списках. Стрелки перемещают строки и дисциплины вместе с оценками.</p>
                  <div className="semester-section-title">
                    {sheet.group && (
                      <Button
                        kind="secondary"
                        disabled={!sheet.group}
                        onClick={() => run(addPlan)}
                      >
                        Добавить по учебному плану
                      </Button>
                    )}
                  </div>
                  <div className="semester-entry">
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        appendSubjects([subject]);
                      }}
                    >
                      <Input
                        label="Дисциплина, МДК или модуль"
                        value={subject}
                        onChange={setSubject}
                        maxLength={MAX_SEMESTER_SUBJECT_TITLE}
                      />
                      <Button
                        kind="secondary"
                        type="submit"
                        disabled={!subject.trim()}
                      >
                        <Plus size={16} /> Добавить дисциплину
                      </Button>
                    </form>
                  </div>
                  <div className="semester-roster-tools">
                    <div>
                      {sheet.subjects.map((title, i) => (
                        <div key={i}>
                          {" "}
                          <div className="semester-column">
                            <div className="semester-order-controls">
                              {arrows("subjects",i)}
                              <IconButton title={"Настроить графу "+(i+1)} onClick={()=>setEditing(i)}><Pencil size={14}/></IconButton>
                            </div>
                            <textarea
                              aria-label={`Дисциплина ${i + 1}`}
                              key={title}
                              defaultValue={title}
                              maxLength={MAX_SEMESTER_SUBJECT_TITLE}
                              rows={2}
                              onBlur={(event) => {
                                const value =
                                  event.currentTarget.value.trim() || title;
                                if (value !== title)
                                  edit({
                                    subjects: sheet.subjects.map((entry, j) =>
                                      i === j ? value : entry,
                                    ),
                                  });
                                event.currentTarget.value = value;
                              }}
                            />
                            <IconButton
                              title={"Удалить дисциплину " + (i + 1)}
                              onClick={() => removeSubject(i)}
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div>
                      {sheet.students.map((row, r) => (
                        <div key={r} data-student-row>
                          <div className="semester-person">
                            <StudentPosition rows={sheet.students} index={r}
                              change={students => edit({students})} />
                            {arrows("students",r)}
                            <input
                              aria-label={"Ф.И.О. студента " + (r + 1)}
                              key={row.name}
                              defaultValue={row.name}
                              maxLength={160}
                              onBlur={(event) => {
                                const value = event.currentTarget.value.trim();
                                if (/\p{L}/u.test(value) && value !== row.name)
                                  editStudent(r, { name: value });
                                else event.currentTarget.value = row.name;
                              }}
                            />
                            <IconButton
                              title={"Удалить студента " + (r + 1)}
                              onClick={() => removeStudent(r)}
                            >
                              <Trash2 size={14} />
                            </IconButton>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <details className="sheet-import">
                    <summary>Вставить список студентов</summary>
                    <Textarea
                      label="Список студентов"
                      value={rosterPaste}
                      onChange={setRosterPaste}
                      rows={4}
                      maxLength={45000}
                    />
                    <Button
                      kind="secondary"
                      disabled={!rosterPaste.trim()}
                      onClick={() => {
                        try {
                          const parsed = inspectRoster(rosterPaste);
                          if (parsed.skipped.length || parsed.duplicates.length)
                            throw Error(
                              "Проверьте строки и повторы в списке перед добавлением.",
                            );
                          appendStudents(parsed.names);
                        } catch (cause) {
                          reportFailure(cause);
                        }
                      }}
                    >
                      Добавить список
                    </Button>
                  </details>
                </details>
              </div>
            </section>
            <section className="semester-workspace" aria-label="Ввод оценок">
              <div className="semester-command">
                <div className="semester-progress">
                  {expanded && (
                    <strong>
                      {sheet.group} · {semesterLabel(sheet)}
                    </strong>
                  )}
                  {sheet.students.length && sheet.subjects.length ? (
                    <>
                      <strong>
                        Заполнено {cellCount - stats.grades.counts[""]} из{" "}
                        {cellCount}
                      </strong>
                      <progress
                        aria-label="Заполнено оценок"
                        value={cellCount - stats.grades.counts[""]}
                        max={cellCount}
                      />
                    </>
                  ) : (
                    <span>
                      Выберите группу или добавьте список и дисциплины
                    </span>
                  )}
                </div>
                <footer className="semester-actions semester-quick">
                  <Button kind="secondary" disabled={sheet.subjects.length>=MAX_SEMESTER_SUBJECTS}
                    onClick={()=>setEditing(sheet.subjects.length)}>
                    <Plus size={16}/> Предмет или занятие
                  </Button>
                  <SemesterTransfer sheet={sheet} prepare={async()=>{
                    setBusy(true);
                    try { await save(); return current.current!; }
                    finally {setBusy(false);}
                  }} done={(saved,count)=>{
                    replace(saved,false);
                    setNotice("Оценки перенесены и сохранены — "+count+".");
                  }}/>
                  <Button
                    kind="secondary"
                    disabled={!canExport}
                    onClick={() => {
                      setError("");
                      setShowPreview(true);
                    }}
                  >
                    <Eye size={16} /> Предпросмотр
                  </Button>
                  <Button disabled={!dirty} onClick={() => run(save)}>
                    <Save size={16} /> Сохранить
                  </Button>
                  <Button
                    kind="primary"
                    disabled={!canExport}
                    onClick={() => run(exportWorkbook)}
                  >
                    <Download size={16} /> Скачать Excel
                  </Button>
                  <small role="status">
                    {dirty
                      ? "Не сохранено"
                      : sheet.id
                        ? "Сохранено"
                        : "Новый черновик"}
                  </small>
                </footer>
              </div>
              <form className="semester-student-add" onSubmit={event=>{event.preventDefault();appendStudents([student]);}}>
                <div className="semester-student-summary">
                  <strong>Студенты · {sheet.students.length}</strong>
                  <output title="Учитываются все введённые оценки от 2 до 5. Пропуски и текстовые отметки не влияют на средний балл.">
                    Средний балл группы <b>{mean(stats.grades.average)}</b>
                  </output>
                </div>
                <input aria-label="Фамилия и инициалы студента" placeholder="Фамилия И. О." maxLength={160} required
                  value={student} onChange={e=>setStudent(e.target.value)}/>
                <Button kind="secondary" type="submit" disabled={sheet.students.length>=MAX_SEMESTER_STUDENTS}>
                  <Plus size={16}/> Добавить студента
                </Button>
                {!!sheet.group && <Button kind="secondary" onClick={()=>run(async()=>{await loadGroupRoster()})}>
                  {sheet.students.length?"Дополнить из группы":"Подставить список группы"}
                </Button>}
              </form>
              {error && !showPreview && (
                <p className="error semester-message" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <p className="semester-message" role="status">
                  {notice}
                </p>
              )}

              {cellCount > 0 && (
                <div className="semester-tools">
                  <select
                    aria-label="Перейти к дисциплине"
                    title={sheet.subjects[column]}
                    value={String(column)}
                    onChange={(e) => jumpToSubject(Number(e.target.value))}
                  >
                    {sheet.subjects.map((title, i) => (
                      <option key={i} value={i}>
                        {i + 1}. {title}
                      </option>
                    ))}
                  </select>
                  <div
                    className="semester-directions"
                    role="group"
                    aria-label="Переход после ввода оценки"
                  >
                    <button
                      type="button"
                      aria-pressed={!across}
                      onClick={() => setAcross(false)}
                      title="К следующему студенту"
                    >
                      <ArrowDown size={16} />
                      Вниз
                    </button>
                    <button
                      type="button"
                      aria-pressed={across}
                      onClick={() => setAcross(true)}
                      title="К следующей дисциплине"
                    >
                      <ArrowRight size={16} />
                      Вправо
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-pressed={pinned}
                    onClick={() => setPinned(!pinned)}
                  >
                    <Pin size={15} />
                    {pinned ? "Открепить шапку" : "Закрепить шапку"}
                  </button>
                  <button
                    type="button"
                    aria-pressed={expanded}
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded ? (
                      <Minimize2 size={16} />
                    ) : (
                      <Maximize2 size={16} />
                    )}
                    {expanded ? "Свернуть" : "На весь экран"}
                  </button>
                </div>
              )}
              {(sheet.students.length > 0 || sheet.subjects.length > 0) && (
                <div
                  ref={grid}
                  className={
                    "semester-table-region semester-grade-grid" +
                    (pinned ? " is-pinned" : "")
                  }
                  tabIndex={0}
                  role="region"
                  aria-label="Таблица оценок и пропусков"
                >
                  <table className="semester-table">
                    <thead>
                      <tr>
                        <th scope="col">Студент</th>
                        {sheet.subjects.map((title, i) => (
                          <th
                            key={i}
                            scope="col"
                            className={column === i ? "is-current" : ""}
                          >
                            <button
                              type="button"
                              className="semester-subject"
                              title={title}
                              onClick={() => sheet.students.length ? jumpToSubject(i) : setEditing(i)}
                            >
                              {title}
                            </button>
                            <button type="button" className="semester-change-column"
                              title={[title, activityLabel(columns[i]), "Изменить графу"].filter(Boolean).join(" · ")}
                              aria-label={"Изменить графу "+(i+1)+" · "+title} onClick={()=>setEditing(i)}>
                              <Pencil size={13}/><span>{activityLabel(columns[i]) || "Изменить"}</span>
                            </button>
                          </th>
                        ))}
                        <th scope="col">Средний балл</th>
                        {showAttendance && (
                          <>
                            <th scope="col">Уваж. часы</th>
                            <th scope="col">Неув. часы</th>
                            <th scope="col">Всего часов</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.students.map((row, r) => (
                        <tr key={r}>
                          <th scope="row">
                            <div className="semester-name" title={row.name}>
                              <StudentPosition rows={sheet.students} index={r}
                                change={students => edit({students})} />
                              <StudentName name={row.name} index={r} change={name=>editStudent(r,{name})}/>
                              <button type="button" className="semester-student-remove" title="Убрать из этой ведомости"
                                aria-label={"Убрать студента "+(r+1)} onClick={()=>removeStudent(r)}><Trash2 size={15}/></button>
                            </div>
                          </th>
                          {row.marks.map((value, c) => (
                            <td
                              key={c}
                              className={
                                value === "2" || value.startsWith("н/")
                                  ? "semester-review-mark"
                                  : ""
                              }
                            >
                              <div className="semester-mark-control">
                                <input
                                  data-semester-row={r}
                                  data-semester-col={c}
                                  aria-label={`Оценка, студент ${r + 1}, дисциплина ${c + 1}`}
                                  inputMode="numeric"
                                  placeholder="—"
                                  title="Введите 2–5, нажмите Н для Н/А или выберите статус"
                                  value={semesterMarkLabel(value)}
                                  onFocus={(event) => {
                                    setColumn(c);
                                    event.currentTarget.select();
                                  }}
                                  onChange={(event) => {
                                    const entered = event.currentTarget.value;
                                    const mark = /^[нН]$/u.test(entered) ? "н/а" : semesterMark(entered);
                                    if (mark === null) return;
                                    editMark(r, c, mark);
                                    if (mark) advance(r, c);
                                  }}
                                  onPaste={(event) => pasteMarks(event, r, c)}
                                  onKeyDown={(event) => {
                                    if (
                                      event.altKey &&
                                      event.key === "ArrowDown"
                                    ) {
                                      const menu =
                                        event.currentTarget.parentElement?.querySelector(
                                          "select",
                                        );
                                      if (menu) {
                                        event.preventDefault();
                                        menu.focus();
                                        menu.showPicker?.();
                                      }
                                      return;
                                    }
                                    if (
                                      event.ctrlKey ||
                                      event.metaKey ||
                                      event.altKey
                                    )
                                      return;
                                    const { key } = event;
                                    if (
                                      /^[2-5нН]$/u.test(key) ||
                                      key === "Enter"
                                    ) {
                                      event.preventDefault();
                                      if (key !== "Enter")
                                        editMark(r, c, /^[нН]$/u.test(key) ? "н/а" : key);
                                      advance(
                                        r,
                                        c,
                                        across,
                                        event.shiftKey ? -1 : 1,
                                      );
                                    } else if (
                                      key === "Delete" ||
                                      key === "Backspace"
                                    ) {
                                      event.preventDefault();
                                      editMark(r, c, "");
                                    } else if (key === "Tab") {
                                      if (
                                        advance(
                                          r,
                                          c,
                                          true,
                                          event.shiftKey ? -1 : 1,
                                        )
                                      )
                                        event.preventDefault();
                                    } else if (
                                      [
                                        "ArrowUp",
                                        "ArrowDown",
                                        "ArrowLeft",
                                        "ArrowRight",
                                      ].includes(key)
                                    ) {
                                      event.preventDefault();
                                      focusMark(
                                        r +
                                          Number(key === "ArrowDown") -
                                          Number(key === "ArrowUp"),
                                        c +
                                          Number(key === "ArrowRight") -
                                          Number(key === "ArrowLeft"),
                                      );
                                    }
                                  }}
                                />
                                <span
                                  className="semester-mark-choice"
                                  title="Выбрать оценку или статус"
                                >
                                  <ChevronDown size={15} aria-hidden="true" />
                                  <select
                                    aria-label={`Выбрать оценку, студент ${r + 1}, дисциплина ${c + 1}`}
                                    value={value}
                                    onFocus={() => setColumn(c)}
                                    onChange={(event) => {
                                      editMark(r, c, event.currentTarget.value);
                                      advance(r, c);
                                    }}
                                    onPaste={(event) => pasteMarks(event, r, c)}
                                  >
                                    {markOptions}
                                  </select>
                                </span>
                              </div>
                            </td>
                          ))}
                          <td>{mean(stats.students[r].average)}</td>
                          {showAttendance &&
                            (["excused", "unexcused"] as const).map(
                              (field, i) => (
                                <td key={field}>
                                  <input
                                    type="number"
                                    min={0}
                                    max={10000}
                                    step={1}
                                    aria-label={`${i ? "Неуважительные" : "Уважительные"} пропуски, студент ${r + 1}`}
                                    value={row[field] ?? ""}
                                    onChange={(event) =>
                                      editStudent(r, {
                                        [field]: hours(event.target.value),
                                      })
                                    }
                                  />
                                </td>
                              ),
                            )}
                          {showAttendance && (
                            <td
                              className={
                                sheet.hours &&
                                (stats.students[r].missed ?? 0) > sheet.hours
                                  ? "semester-review-mark"
                                  : ""
                              }
                            >
                              {stats.students[r].missed ?? "—"}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                    {sheet.students.length > 0 && (
                      <tfoot>
                        <tr className="semester-mean-row">
                          <th scope="row">Средний балл группы</th>
                          {sheet.subjects.length > 0 && <td colSpan={sheet.subjects.length} />}
                          <td>{mean(stats.grades.average)}</td>
                          {showAttendance && <td colSpan={3} />}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              )}
              {sheet.subjects.length > 0 && !sheet.students.length && (
                <p className="semester-help">
                  Графы можно настроить до добавления студентов. Нажмите на карандаш под названием.
                </p>
              )}
              <div className="semester-hints">
                {cellCount > 0 && (
                  <small>
                    2–5 · Клавиша «Н» для Н/А · Стрелки для перехода · Ctrl+V для
                    вставки из Excel
                  </small>
                )}
                {sheet.students.length > 0 && (
                  <Button
                    kind="secondary"
                    aria-expanded={showAttendance}
                    onClick={() => {
                      if (!showAttendance)
                        requestAnimationFrame(() => {
                          const table = grid.current;
                          if (table) table.scrollLeft = table.scrollWidth;
                        });
                      setShowAttendance(!showAttendance);
                    }}
                  >
                    {showAttendance
                      ? "Скрыть графы пропусков"
                      : "Показать графы пропусков"}
                  </Button>
                )}
              </div>
            </section>
            {cellCount > 0 && (
              <details className="semester-section semester-results">
                <summary>
                  Показатели группы · Средний балл {mean(stats.grades.average)}{" "}
                  · Успеваемость {percent(stats.groupPassRate)}
                  {stats.gradedRows < stats.total &&
                    ` · Учтено ${stats.gradedRows} из ${stats.total} студентов`}
                </summary>
                {stats.gradedRows < stats.total && (
                  <p className="semester-help">
                    {stats.gradedRows
                      ? "Предварительные проценты по группе учитывают только студентов с результатами по всем дисциплинам."
                      : "Для процентов по группе заполните все дисциплины хотя бы у одного студента."}{" "}
                    Средний балл и показатели по дисциплинам уже учитывают введённые оценки.
                  </p>
                )}
                <dl className="semester-metrics">
                  <div>
                    <dt>Студентов</dt>
                    <dd>{stats.total}</dd>
                  </div>
                  <div>
                    <dt>Средний балл</dt>
                    <dd>{mean(stats.grades.average)}</dd>
                  </div>
                  <div>
                    <dt>Успеваемость</dt>
                    <dd>{percent(stats.groupPassRate)}</dd>
                  </div>
                  <div>
                    <dt>Качество знаний</dt>
                    <dd>{percent(stats.groupQualityRate)}</dd>
                  </div>
                  {showAttendance && (
                    <div>
                      <dt>Посещаемость</dt>
                      <dd>{percent(stats.attendanceRate)}</dd>
                      {stats.attendanceRows < stats.total && (
                        <small>Обе графы заполнены у {stats.attendanceRows} из {stats.total}</small>
                      )}
                    </div>
                  )}
                </dl>
                <p className="semester-help">
                  Отметок «Н/А» — {stats.grades.counts["н/а"]}. Пустых оценок: {stats.grades.counts[""]}. Студентов с «2» или
                  «н/зач.»: {stats.failingStudents}. С пропусками оценок или
                  статусами для проверки: {stats.reviewStudents}.
                </p>
                {sheet.subjects.length > 0 && (
                  <details className="semester-breakdown">
                    <summary>По дисциплинам</summary>
                    <div
                      className="semester-table-region"
                      tabIndex={0}
                      role="region"
                      aria-label="Показатели по дисциплинам"
                    >
                      <table className="semester-table semester-analysis-table">
                        <thead>
                          <tr>
                            {[
                              "Дисциплина",
                              "5",
                              "4",
                              "3",
                              "2",
                              "Н/А",
                              "Пусто",
                              "Средний балл",
                              "Успеваемость",
                              "Доля «4» и «5»",
                            ].map((label) => (
                              <th key={label} scope="col">
                                {label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {sheet.subjects.map((title, i) => {
                            const result = stats.subjects[i];
                            return (
                              <tr key={i}>
                                <th scope="row">{title}</th>
                                {["5", "4", "3", "2", "н/а", ""].map((mark) => (
                                  <td key={mark}>{result.counts[mark]}</td>
                                ))}
                                <td>{mean(result.average)}</td>
                                <td>{percent(result.passRate)}</td>
                                <td>{percent(result.qualityRate)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
                <details className="semester-breakdown">
                  <summary>Как считаются показатели</summary>
                  <p>
                    Средний балл считается по оценкам от 2 до 5. Успеваемость
                    группы — доля студентов, сдавших все дисциплины. Качество
                    знаний — доля студентов, сдавших всё без «3» и получивших
                    хотя бы одну «4» или «5». В расчёт входят студенты с оценкой
                    или статусом по каждому предмету.
                  </p>
                  <p>
                    По дисциплине успеваемость считается по заполненным
                    результатам без «осв.». Доля «4» и «5» считается среди
                    числовых оценок. Для посещаемости укажите проведённые часы.
                    В расчёт входят студенты с обеими заполненными графами
                    пропусков. Если пропусков нет, укажите 0.
                  </p>
                  <p>
                    Оценки переносятся из журнала. Поля «Н/А», «зачт.» и «осв.»
                    предусмотрены правилами колледжа. Поля пропусков ведутся в
                    часах.{" "}
                    <a
                      href={
                        documents +
                        "polozhenie-o-vedenii-zhurnala-ucheta-uchebnyh-zanyatiy.html"
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      Положение о ведении журнала
                    </a>
                  </p>
                </details>
              </details>
            )}
          </fieldset>
        )}
      </section>
      {editing!==null && <SemesterColumn index={editing} initial={sheet.subjects[editing]}
        info={columns[editing]??columnFromPlan(null)} plan={planRows}
        close={()=>setEditing(null)}
        commit={(title,info)=>{
          edit(placeColumn(sheet,editing,title,info));
          setEditing(null);
          setColumn(editing);
          requestAnimationFrame(()=>grid.current?.querySelectorAll(".semester-change-column")[editing]?.scrollIntoView({block:"nearest",inline:"nearest"}));
          setError("");
          setNotice(editing===sheet.subjects.length?"Графа добавлена.":"Графа изменена. Оценки остались в тех же строках.");
        }}
        remove={()=>{removeSubject(editing);setEditing(null);}}/>}
      {showPreview && canExport && stats && (
        <Modal
          title="Предпросмотр семестровой ведомости"
          wide
          onClose={() => setShowPreview(false)}
        >
          <RegisterPreview sheet={sheet} stats={stats} />
          {missingForPublication("semester", sheet).length > 0 && (
            <p className="semester-help">
              Можно распечатать сейчас. Незаполненная ведомость останется в черновиках.
            </p>
          )}
          {error && (
            <p className="error semester-message" role="alert">
              {error}
            </p>
          )}
          <footer className="semester-actions">
            <Button kind="secondary" onClick={() => setShowPreview(false)}>
              Вернуться к редактированию
            </Button>
            <Button disabled={busy} onClick={() => run(()=>exportWorkbook(true))}>
              <Download size={16} /> Excel для печати
            </Button>
            <Button disabled={busy} kind="secondary" onClick={() => run(exportWorkbook)}>
              <Download size={16} /> Скачать Excel
            </Button>
          </footer>
        </Modal>
      )}
    </div>
  );
}
