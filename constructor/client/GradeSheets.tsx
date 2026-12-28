import { useEffect, useRef, useState } from "react";
import {ChefTools} from "./ChefSlot";
import {ChefCreate,ChefMarks} from "./ChefSheet";
import { StudentPosition } from "./StudentPosition";
import {
  Plus,
  FileDown,
  Printer,
  Save,
  ClipboardList,
  Eye,
  Trash2,
} from "lucide-react";
import { api, blobRequest, download } from "./api";
import { Button, Input, Select, Textarea } from "./ui";
import {
  MODULE_OUTCOMES,
  SHEET_TYPES,
  blankSheet,
  gradeOptions,
  gradeWords,
  hasSheetTemplate,
  isUnattestedMark,
  moduleExamSubject,
  readGrades,
  readTicketGrades,
  sheetSummary,
} from "../shared/grade-sheet.mjs";
import {
  expandRosterNames,
  groupKey,
  hasFullStudentName,
  inspectRoster,
  matchSheetRoster,
  readTickets,
  rosterAdditions,
  rosterInitials,
  rosterNameKey,
} from "../shared/grade-roster.mjs";
import {
  AssessmentPicker,
  GradeSheetPreview,
  PrintableGradeSheet,
  RosterReview,
  assessmentOptions,
} from "./GradeSheetTools";
import type { Catalog, Plan } from "./GradeSheetTools";
import GradeRosterEditor, { rosterPath } from "./GradeRosterEditor";
import type { GradeRoster, RosterSummary } from "./GradeRosterEditor";
import "./grade-sheets.css";
import { SheetSubjects } from "./SheetSubjects";
import { printSheet } from "./print-sheet";
import { PublishSheet } from "./SharedSheets";

type Student = {
  name: string;
  grade: string;
  ticket: string;
  competency?: string;
};
type Sheet = Omit<ReturnType<typeof blankSheet>, "rows"> & {
  id: string;
  revision: number;
  rows: Student[];
  manualSpecialty?: boolean;
};
function GradeInput({
  index,
  type,
  value,
  onChange,
}: {
  index: number;
  type: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const numeric = /^[2-5]$/u.test(value);
  return (
    <div className="sheet-grade-entry">
      {type !== "credit" && (
        <input
          aria-label={"Оценка " + (index + 1)}
          data-sheet-grade=""
          inputMode="numeric"
          placeholder="2–5"
          title="Введите оценку или нажмите Н для отметки Н/А"
          pattern="[2-5]"
          value={numeric ? value : ""}
          onChange={(event) => {
            const entered = event.target.value.trim();
            if (/^[2-5]?$/u.test(entered)) onChange(entered);
            else if (/^н$/iu.test(entered) || isUnattestedMark(entered))
              onChange("unattested");
          }}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (
              value === "unattested" &&
              ["Backspace", "Delete"].includes(event.key)
            ) {
              event.preventDefault();
              onChange("");
              return;
            }
            if (
              event.key !== "Enter" &&
              event.key !== "ArrowDown" &&
              event.key !== "ArrowUp"
            )
              return;
            event.preventDefault();
            const row = event.currentTarget.closest("tr");
            const adjacent =
              event.key === "ArrowUp"
                ? row?.previousElementSibling
                : row?.nextElementSibling;
            adjacent
              ?.querySelector<HTMLInputElement>("input[data-sheet-grade]")
              ?.focus();
          }}
        />
      )}
      <select
        aria-label={
          (type === "credit" ? "Результат " : "Статус ") + (index + 1)
        }
        value={numeric ? "" : value}
        onChange={(event) => onChange(event.target.value)}
      >
        {gradeOptions(type)
          .filter(([key]) => !/^[2-5]$/u.test(key))
          .map(([key, label]) => (
            <option key={key} value={key}>
              {key ? label : type === "credit" ? "—" : "Статус"}
            </option>
          ))}
      </select>
    </div>
  );
}

export default function GradeSheets({
  registerFlush,
  canManageCollege,
}: {
  registerFlush: (fn: (() => Promise<void>) | null) => void;
  canManageCollege: boolean;
}) {
  const [list, setList] = useState<any[]>([]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [roster, setRoster] = useState("");
  const [savedRosters, setSavedRosters] = useState<RosterSummary[]>([]);
  const [editRosters, setEditRosters] = useState(false);
  const groupOnFocus = useRef("");
  const [rosterLoading, setRosterLoading] = useState(false);
  const pendingRoster = useRef<Promise<void> | null>(null);
  const automaticRows = useRef<Student[] | null>(null);
  const typingRoster = useRef(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [review, setReview] = useState<ReturnType<typeof inspectRoster> | null>(
    null,
  );
  const [preview, setPreview] = useState(false);
  const [reviewForPreview, setReviewForPreview] = useState(false);
  const [manual, setManual] = useState(false);
  const [batch, setBatch] = useState("");
  const [showBatch, setShowBatch] = useState(false);
  const [batchKind, setBatchKind] = useState("both");
  const [rowError, setRowError] = useState("");
  const [newStudent, setNewStudent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const current = useRef(sheet);
  const changed = useRef(false);
  const pending = useRef<Promise<void> | null>(null);
  current.current = sheet;
  changed.current = dirty;
  const refresh = async () => setList(await api("/grade-sheets"));
  const refreshRosters = async () =>
    setSavedRosters(await api("/grade-sheets/rosters"));
  const report = (cause: unknown) => setError((cause as Error).message);
  async function save() {
    while (pendingRoster.current) await pendingRoster.current;
    if (pending.current) return pending.current;
    if (!current.current || !changed.current) return;
    pending.current = (async () => {
      while (current.current && changed.current) {
        const snapshot = current.current;
        const saved = await api(
          "/grade-sheets/" + snapshot.id,
          snapshot,
          "PUT",
        );
        if (current.current === snapshot) {
          current.current = saved;
          changed.current = false;
          setSheet(saved);
          setDirty(false);
        } else {
          current.current = { ...current.current!, revision: saved.revision };
          setSheet(current.current);
        }
      }
      setNotice("Ведомость сохранена");
      await refresh();
    })();
    try {
      await pending.current;
    } finally {
      pending.current = null;
    }
  }
  useEffect(() => {
    refresh().catch(report);
    refreshRosters().catch(report);
    api("/grade-sheets/catalog")
      .then(setCatalog)
      .catch(() => setCatalogError("Не удалось загрузить учебные планы."));
    registerFlush(save);
    const unload = (event: BeforeUnloadEvent) => {
      if (changed.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => {
      registerFlush(null);
      window.removeEventListener("beforeunload", unload);
    };
  }, []);
  function edit(patch: Partial<Sheet>) {
    const value = current.current;
    if (!value) return;
    current.current = { ...value, ...patch };
    const fullNames = !!moduleExamSubject(current.current);
    const formatChanged = fullNames !== !!moduleExamSubject(value);
    if (formatChanged) {
      cancelRosterFill();
      if (!fullNames) {
        current.current.rows = current.current.rows.map((row) => ({
          ...row,
          name: rosterInitials(row.name) || row.name,
        }));
        if (automaticRows.current === value.rows) automaticRows.current = current.current.rows;
      }
    }
    changed.current = true;
    setSheet(current.current);
    setDirty(true);
    setNotice("");
    if (formatChanged) fillGroupRoster();
  }
  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      report(cause);
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string) {
    await save();
    setSheet(await api("/grade-sheets/" + id));
    setShowBatch(false);
    setDirty(false);
    typingRoster.current = false;
    cancelRosterFill();
    automaticRows.current = null;
    setRoster("");
    setReview(null);
    setManual(false);
    setBatch("");
    setBatchKind("both");
    setRowError("");
    setNewStudent(null);
    setReviewForPreview(false);
    setNotice("");
  }
  async function create() {
    await save();
    const created = await api("/grade-sheets", {});
    setSheet(created);
    current.current = created;
    changed.current = false;
    setShowBatch(false);
    setDirty(false);
    typingRoster.current = false;
    cancelRosterFill();
    automaticRows.current = null;
    setRoster("");
    setReview(null);
    setManual(false);
    setBatch("");
    setBatchKind("both");
    setRowError("");
    setNewStudent(null);
    setReviewForPreview(false);
    setNotice("");
    await refresh();
  }
  async function deleteSheet() {
    const draft = current.current;
    if (!draft || pending.current) return;
    const label = [
      draft.group || "Черновик",
      SHEET_TYPES.find(([type]) => type === draft.type)?.[1],
      ...draft.subjects,
      draft.date.split("-").reverse().join("."),
    ]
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
    cancelRosterFill();
    pending.current = api(
      "/grade-sheets/" + draft.id,
      { revision: draft.revision },
      "DELETE",
    ).then(() => {
      current.current = null;
      changed.current = false;
      setSheet(null);
      setDirty(false);
      setList((items) => items.filter((item) => item.id !== draft.id));
      setNotice("Ведомость удалена");
    });
    try {
      await pending.current;
    } finally {
      pending.current = null;
    }
  }
  async function exportFile(format: string) {
    await save();
    const value = current.current;
    if (!value) return;
    const filename = `Ведомость-${value.group || "группа"}.${format}`;
    if (format === "pdf") {
      const {saved,message} = await printSheet("grade",value,filename);
      if (current.current !== value) return;
      if (saved) {
        current.current = saved;
        setSheet(saved);
      }
      setPreview(false);
      setNotice(message);
      return;
    }
    const blob = await blobRequest(`/grade-sheets/${value.id}/export/${format}`);
    download(blob,filename);
  }
  const summary = sheetSummary(sheet || { rows: [] });
  const moduleExam = !!moduleExamSubject(sheet);
  const sheetId = sheet?.id;
  useEffect(() => {
    if (sheetId && moduleExam) fillGroupRoster();
  }, [sheetId, moduleExam]);
  const ticket =
    !moduleExam &&
    sheet &&
    ["exam", "complex-exam", "qualification"].includes(sheet.type);
  const group = sheet?.group || "";
  const availableGroups = [
    ...new Map(
      [
        ...savedRosters.map((entry) => groupKey(entry.group) === "ТИК26" ? "1-ТИК-26" : entry.group),
        ...(catalog?.plans.flatMap((plan) => plan.groups.map((g) => groupKey(g) === "ТИК26" ? "1-ТИК-26" : g)) ?? []),
      ].map((name) => [groupKey(name), name]),
    ).values(),
  ].sort((a, b) => a.localeCompare(b, "ru", { numeric: true }));
  const findPlan = (group: string) =>
    catalog?.plans.find((item) =>
      item.groups.some((name) => groupKey(name) === groupKey(group) ||
        (groupKey(name) === "ТИК26" && groupKey(group) === "1ТИК26")),
    );
  const plan = findPlan(group);
  // A saved combined sheet may outlive its catalog entry. Keep the original
  // grades and let the teacher choose which independent sheet to use.
  const oldKey = sheet?.assessmentKey;
  const splitChoices =
    plan && !manual && sheet?.type === "complex-credit" && oldKey &&
    !assessmentOptions(plan, sheet.type).some((item) => item.key === oldKey)
      ? assessmentOptions(plan, "differentiated").filter((item) => {
          const [, semester, ...codes] = oldKey.split(":");
          return codes.some((code) => item.key === ["differentiated", semester, code].join(":"));
        })
      : [];
  const catalogMode =
    !!plan?.entries.length &&
    !manual &&
    (!!sheet?.assessmentKey || !sheet?.subjects.some(Boolean));
  const types = SHEET_TYPES;
  function selectionFor(plan: Plan, type: string) {
    const choices = assessmentOptions(plan, type);
    return choices.length === 1
      ? { assessmentKey: choices[0].key, subjects: choices[0].subjects }
      : { assessmentKey: "", subjects: [""] };
  }
  useEffect(() => {
    if (
      sheet &&
      plan &&
      !manual &&
      !sheet.manualSpecialty && (catalogMode || !sheet.specialty) &&
      sheet.specialty !== plan.specialty
    )
      edit({ specialty: plan.specialty });
  }, [plan, sheet, manual, catalogMode]);
  function cancelRosterFill() {
    pendingRoster.current = null;
    setRosterLoading(false);
  }
  function setGroup(group: string) {
    const value = current.current;
    if (!value) return;
    const key = groupKey(group);
    if (key === groupKey(value.group)) {
      edit({ group });
      return;
    }
    cancelRosterFill();
    const previousPlan = findPlan(value.group);
    const match = findPlan(group);
    const replaceAutomaticRows = automaticRows.current === value.rows;
    const ownSubjects = !value.assessmentKey && value.subjects.some(s=>s.trim());
    if (match || previousPlan) setManual(ownSubjects);
    if (replaceAutomaticRows) {
      automaticRows.current = null;
      setBatch("");
      setRowError("");
    }
    edit({
      group,
      ...(replaceAutomaticRows ? { rows: [] } : {}),
      ...(match
        ? {
            ...(!value.manualSpecialty && {specialty: match.specialty}),
            ...(!ownSubjects && selectionFor(match, value.type)),
          }
        : previousPlan
          ? {
              ...(!value.manualSpecialty && {specialty:""}),
              ...(!ownSubjects && {subjects:[""],assessmentKey:""}),
            }
          : {}),
    });
    if (availableGroups.some((name) => groupKey(name) === key))
      fillGroupRoster();
  }
  function fillGroupRoster() {
    if (pendingRoster.current) return pendingRoster.current;
    const snapshot = current.current;
    const group = snapshot?.group.trim();
    if (!snapshot || !group || typingRoster.current) return;
    const fullNames = !!moduleExamSubject(snapshot);
    if (
      snapshot.rows.length &&
      (!fullNames ||
        snapshot.rows.every(({ name }) => hasFullStudentName(name)))
    )
      return;
    const key = groupKey(group);
    if (!key || !/^[\p{L}\p{M}\d №./–—−-]+$/u.test(group)) return;

    setRosterLoading(true);
    const lookupGroup = key === "ТИК26" ? "1-ТИК-26" : group;
    const request: Promise<void> = api(rosterPath(lookupGroup, undefined, fullNames))
      .then((record: GradeRoster) => {
        const latest = current.current;
        if (
          pendingRoster.current !== request ||
          latest?.id !== snapshot.id ||
          groupKey(latest.group) !== key ||
          !!moduleExamSubject(latest) !== fullNames ||
          latest.rows !== snapshot.rows ||
          typingRoster.current ||
          !record.names.length
        )
          return;
        const existing = snapshot.rows;
        const names: string[] = existing.length
          ? expandRosterNames(
              existing.map(({ name }) => name),
              record.names,
            )
          : record.names;
        if (
          existing.length &&
          names.every((name, index) => name === existing[index].name)
        )
          return;
        const rows = names.map((name, index) => ({
          ...(existing[index] ?? { grade: "", ticket: "" }),
          name,
        }));
        if (!existing.length || automaticRows.current === existing)
          automaticRows.current = rows;
        edit({ rows });
      })
      .catch((cause) => {
        if (pendingRoster.current === request) report(cause);
      })
      .finally(() => {
        if (pendingRoster.current === request) cancelRosterFill();
      });
    pendingRoster.current = request;
    return request;
  }

  async function completeRoster() {
    const snapshot=current.current;
    if (!snapshot) return;
    const record: GradeRoster = await api(rosterPath(snapshot.group,undefined,!!moduleExamSubject(snapshot)));
    if (current.current !== snapshot) return;
    const names = rosterAdditions(snapshot.rows.map(r=>r.name),record.names);
    if (names.length) edit({rows:[...snapshot.rows,...names.map(name=>({name,ticket:"",grade:""}))]});
    setNotice(!record.names.length?"В справочнике нет списка этой группы. Добавьте студентов вручную.":
      names.length?"Добавлено студентов — "+names.length+".":"Все студенты группы уже в ведомости.");
  }
  function changeType(type: string) {
    if (!sheet) return;
    const allowed = new Set(gradeOptions(type).map(([key]) => key));
    const incompatible = sheet.rows.some(
      (row) => row.grade && !allowed.has(row.grade),
    );
    if (
      incompatible &&
      !window.confirm(
        "Очистить оценки, которые не подходят для нового вида аттестации?",
      )
    )
      return;
    const keepSubject = sheet.subjects.some((s) => s.trim());
    const override = keepSubject || (plan && !plan.entries.some((e) => e.type === type));
    if (override) setManual(true);
    edit({
      type,
      ...(override ? { assessmentKey: "" } : catalogMode ? selectionFor(plan, type) : {}),
      rows: incompatible
        ? sheet.rows.map((row) =>
            allowed.has(row.grade) ? row : { ...row, grade: "" },
          )
        : sheet.rows,
    });
  }
  function reviewRoster(forPreview = false) {
    setError("");
    try {
      setReview(inspectRoster(roster));
      setReviewForPreview(forPreview);
    } catch (cause) {
      report(cause);
    }
  }
  function applyRoster(rows: { name: string; ticket?: string }[]) {
    if (!sheet) return;
    if (
      sheet.rows.length &&
      !window.confirm(
        "Обновить список группы? Оценки совпадающих ФИО сохранятся.",
      )
    )
      return;
    const matches = matchSheetRoster(sheet.rows, rows, moduleExam);
    edit({
      rows: rows.map(({ name, ticket }, index) => {
        const match = matches[index];
        return {
          name,
          grade: match?.grade || "",
          ticket: ticket ?? match?.ticket ?? "",
          competency: match?.competency,
        };
      }),
    });
    typingRoster.current = false;
    cancelRosterFill();
    automaticRows.current = null;
    setRoster("");
    setReview(null);
    setError("");
    setBatch("");
    setRowError("");
    if (reviewForPreview) setPreview(true);
    setReviewForPreview(false);
  }
  const sourceAvailable =
    !!sheet && hasSheetTemplate(sheet.type, sheet.subjects);
  const pasteKind = ticket ? batchKind : "grades";
  function applyBatch() {
    if (!sheet) return;
    try {
      const count = sheet.rows.length;
      const values =
        pasteKind === "both"
          ? readTicketGrades(batch, sheet.type, count)
          : pasteKind === "tickets"
            ? { tickets: readTickets(batch, count), grades: undefined }
            : {
                tickets: undefined,
                grades: readGrades(batch, sheet.type, count),
              };
      edit({
        rows: sheet.rows.map((row, i) => ({
          ...row,
          ticket: values.tickets?.[i] ?? row.ticket,
          grade: values.grades?.[i] ?? row.grade,
        })),
      });
      setBatch("");
      setRowError("");
      setShowBatch(false);
      setNotice("Данные добавлены в строки ведомости");
    } catch (cause) {
      setRowError((cause as Error).message);
    }
  }
  function addStudent() {
    if (!sheet || newStudent === null || sheet.rows.length >= 200) return;
    const entered = newStudent.trim().replace(/\s+/gu, " ");
    const name = moduleExam ? entered : rosterInitials(entered) || entered;
    if (!/\p{L}/u.test(name)) return setRowError("Введите ФИО студента.");
    if (
      sheet.rows.some((row) => rosterNameKey(row.name) === rosterNameKey(name))
    )
      return setRowError("Студент с таким ФИО уже есть в списке.");
    edit({ rows: [...sheet.rows, { name, ticket: "", grade: "" }] });
    setNewStudent(null);
    setRowError("");
  }
  const needsFullNames =
    moduleExam && !!sheet?.rows.some(({ name }) => !hasFullStudentName(name));
  const exportReady =
    !needsFullNames &&
    sourceAvailable &&
    !!sheet?.rows.length &&
    (!catalogMode || !!sheet.assessmentKey);
  return (
    <div className={"sheets-layout" + (sheet ? " sheets-with-paper" : "")}>
      <ChefTools>
        {sheet?.rows.length ? <ChefMarks key={JSON.stringify([sheet.id,group,sheet.type,sheet.subjects])}
          rows={sheet.rows} type={sheet.type} group={group} subjects={sheet.subjects} tickets={!!ticket}
          busy={busy||rosterLoading} apply={rows=>{edit({rows});setNotice("Проверьте оценки перед сохранением.");}}/> : null}
        <ChefCreate mode="assessment" groups={availableGroups} busy={busy || rosterLoading}
          options={(g,t)=>{const found=findPlan(g);return found?assessmentOptions(found,t):[];}}
          prepare={({group:g,type,subject})=>void act(async()=>{
            await create();
            const found=findPlan(g);
            edit({group:g,type,manualSpecialty:false,specialty:found?.specialty||"",subjects:subject?.subjects||[""],assessmentKey:subject?.key||""});
            if(!subject) setManual(true);
            await fillGroupRoster();
          })}/>
      </ChefTools>
      <aside className="panel sheets-list">
        <Button onClick={() => act(create)} disabled={busy}>
          <Plus size={18} /> Новая ведомость
        </Button>
        {list.map((row) => (
          <button
            key={row.id}
            className={"sheet-link " + (sheet?.id === row.id ? "active" : "")}
            disabled={busy}
            onClick={() => act(() => open(row.id))}
          >
            <strong>
              {row.group || "Новая группа"}
              {row.number ? " · № " + row.number : ""}
            </strong>
            <small>
              {SHEET_TYPES.find(([key]) => key === row.type)?.[1]}
              {row.date ? " · " + row.date.split("-").reverse().join(".") : ""}
            </small>
            {row.subject && (
              <small className="sheet-link-subject" title={row.subject}>
                {row.subject}
              </small>
            )}
          </button>
        ))}
      </aside>
      <section className="panel sheets-editor" aria-busy={busy}>
        <header className="sheets-heading">
          <div>
            <h1>Ведомости аттестации</h1>
          </div>
          <Button
            kind="secondary"
            disabled={busy}
            onClick={() => setEditRosters(true)}
          >
            <ClipboardList size={17} /> Списки групп
          </Button>
          {sheet && (
            <Button
              kind="danger quiet"
              disabled={busy}
              onClick={() => act(deleteSheet)}
            >
              <Trash2 size={16} /> Удалить ведомость
            </Button>
          )}
        </header>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        {!sheet ? (
          <div className="empty">
            <p>Создайте ведомость или выберите сохранённую слева.</p>
            <Button onClick={() => act(create)} disabled={busy}>
              Создать ведомость
            </Button>
          </div>
        ) : (
          <fieldset disabled={busy} className="sheets-fields">
            <div className="sheets-form sheet-group-fields">
              <Input
                label="Группа"
                value={sheet.group}
                list="college-grade-groups"
                maxLength={80}
                onChange={setGroup}
                onFocus={() => {
                  groupOnFocus.current = groupKey(sheet.group);
                }}
                onBlur={() => {
                  const key = groupKey(current.current?.group ?? "");
                  const label = availableGroups.find(
                    (name) => groupKey(name) === key,
                  );
                  if (label && label !== current.current?.group)
                    edit({ group: label });
                  if (!label && key !== groupOnFocus.current) fillGroupRoster();
                }}
                placeholder="Введите номер или выберите группу"
                autoComplete="off"
              />
              <datalist id="college-grade-groups">
                {availableGroups.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
              <Select
                label="Вид аттестации"
                value={
                  types.some(([key]) => key === sheet.type) ? sheet.type : ""
                }
                options={[
                  ["", "Выберите форму аттестации"],
                  ...types.map(([key, label]) => [key, label]),
                ]}
                onChange={(type: string) => {
                  if (type) changeType(type);
                }}
              />
            </div>
            <div className="sheets-form">
              <div className="sheets-full sheet-subject">
                {catalogError && <p role="status">{catalogError}</p>}
                {!sourceAvailable && (
                  <p className="sheet-help">
                    Укажите профессиональный модуль с кодом ПМ, чтобы открыть
                    протокол экзаменационной комиссии.
                  </p>
                )}
                {plan && !plan.entries.length && (
                  <p className="sheet-help">
                    Для этой группы учебный план пока недоступен в справочнике.
                    Подставлена специальность. Дисциплину можно внести вручную.
                  </p>
                )}
                {catalog && group.trim() && !plan && (
                  <p className="sheet-help">
                    Группа не найдена в учебных планах {catalog.academicYear}.
                    Проверьте номер группы или заполните реквизиты вручную.
                  </p>
                )}
                {splitChoices.length > 0 && (
                  <div className="sheet-help">
                    <p>В справочнике дисциплины разделены. Выберите дифзачёт для этой ведомости. Список и оценки сохранятся.</p>
                    {splitChoices.map((item) => (
                      <Button key={item.key} onClick={() => edit({
                        type: "differentiated", assessmentKey: item.key, subjects: item.subjects,
                      })}>
                        {item.subjects[0]}
                      </Button>
                    ))}
                  </div>
                )}
                {catalogMode && (
                  <AssessmentPicker
                    key={plan.groups[0] + ":" + sheet.type}
                    plan={plan}
                    type={sheet.type}
                    value={sheet.assessmentKey || ""}
                    onSelect={(assessmentKey, subjects) =>
                      edit({
                        assessmentKey,
                        subjects,
                        ...(!sheet.manualSpecialty && { specialty: plan.specialty }),
                      })
                    }
                  />
                )}
                <SheetSubjects subjects={sheet.subjects} plan={plan} commit={(subjects) => {
                  setManual(true);
                  edit({ subjects, assessmentKey: "" });
                }} />
                {!catalogMode && (
                  <>
                    <small>Изменения действуют только для этой ведомости. Вид бланка выбирается выше.</small>
                    <Textarea
                      label="Дисциплины / МДК, каждая с новой строки"
                      rows={Math.max(2, sheet.subjects.length)}
                      value={sheet.subjects.join("\n")}
                      onChange={(text: string) => edit({subjects:text.split("\n")})}
                    />
                    {sheet.subjects.length > 1 && !sheet.type.startsWith("complex-") &&
                      sheet.subjects.filter(Boolean).map((subject,i) =>
                        <Button key={i} onClick={() => edit({subjects:[subject]})}>Оставить только {subject}</Button>)}
                  </>
                )}
                {!!plan?.entries.length && !catalogMode && (
                  <Button
                    kind="secondary"
                    onClick={() => {
                      setManual(false);
                      edit({
                        ...(!sheet.manualSpecialty && { specialty: plan.specialty }),
                        subjects: [""],
                        assessmentKey: "",
                      });
                    }}
                  >
                    Выбрать дисциплину из плана
                  </Button>
                )}
              </div>
              {moduleExam && (
                <>
                  <Input
                    label="Председатель комиссии"
                    value={sheet.chair}
                    maxLength={240}
                    onChange={(chair: string) => edit({ chair })}
                  />
                  <Input
                    label="Заместитель председателя"
                    value={sheet.deputy}
                    maxLength={240}
                    onChange={(deputy: string) => edit({ deputy })}
                  />
                </>
              )}
              <Textarea
                label={
                  moduleExam
                    ? "Члены комиссии, каждый с новой строки"
                    : "ФИО преподавателя"
                }
                rows={moduleExam || sheet.teachers.length > 1 ? 2 : 1}
                value={sheet.teachers.join("\n")}
                onChange={(text: string) =>
                  edit({ teachers: text.split("\n") })
                }
              />
              <Input
                label={
                  moduleExam ? "Первая дата аттестации" : "Дата аттестации"
                }
                type="date"
                value={sheet.date}
                onChange={(date: string) => edit({ date })}
              />
              {moduleExam && (
                <Input
                  label="Вторая дата аттестации (если есть)"
                  type="date"
                  value={sheet.secondDate}
                  onChange={(secondDate: string) => edit({ secondDate })}
                />
              )}
            </div>
            <details
              className="sheet-import sheet-requisites"
              open={!catalogMode && !!sheet.group}
            >
              <summary>Реквизиты бланка</summary>
              {plan && (
                <p className="sheet-specialty">
                  <span className="sheet-program-label">
                    По учебному плану
                  </span>
                  {plan.specialty}
                </p>
              )}
              {plan && (
                <small>
                  {plan.source} · {catalog?.academicYear}{" "}
                  {plan.url && (
                    <a href={plan.url} target="_blank" rel="noreferrer">
                      ОПОП колледжа
                    </a>
                  )}
                </small>
              )}
              <div className="sheets-form">
                <Input
                  label="Специальность / профессия"
                  value={sheet.specialty}
                  maxLength={240}
                  onChange={(specialty: string) => edit({ specialty, manualSpecialty: true })}
                />
                {sheet.manualSpecialty && plan && <Button onClick={() =>
                  edit({ specialty: plan.specialty, manualSpecialty: false })
                }>Вернуть специальность из плана</Button>}
              </div>
            </details>
            <PublishSheet kind="grade" sheet={sheet} dirty={dirty} busy={busy}
              change={(published) => act(async () => {
                await save();
                const active = current.current!;
                const saved = await api("/shared-sheets/grade/"+active.id,{published,revision:active.revision},"PUT");
                current.current = saved;
                setSheet(saved);
                setNotice(published ? "Ведомость готова для куратора группы" : "Ведомость возвращена в черновики");
              })}/>
            <div className="sheets-row-tools">
              <strong>Студентов — {sheet.rows.length}</strong>
              {!!sheet.rows.length && (
                <button
                  type="button"
                  className="button secondary"
                  aria-expanded={showBatch}
                  onClick={() => setShowBatch(!showBatch)}
                >
                  <ClipboardList size={16} />
                  {ticket ? "Вставить билеты и оценки" : "Вставить оценки"}
                </button>
              )}
              {rosterLoading && (
                <small role="status">Загружаем список группы…</small>
              )}
              {!rosterLoading && group.trim() && !roster.trim() && (
                <Button kind="secondary" onClick={() => act(completeRoster)}>
                  {sheet.rows.length ? "Дополнить из группы" : "Подставить список группы"}
                </Button>
              )}
              <Button
                kind="secondary"
                disabled={sheet.rows.length >= 200 || newStudent !== null}
                onClick={() => {
                  setNewStudent("");
                  setRowError("");
                }}
              >
                <Plus size={16} /> Добавить студента
              </Button>
            </div>
            {newStudent !== null && (
              <form
                className="sheet-add-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  addStudent();
                }}
              >
                <Input
                  label="ФИО нового студента"
                  value={newStudent}
                  onChange={setNewStudent}
                  maxLength={160}
                  autoFocus
                />
                <Button type="submit" disabled={!newStudent.trim()}>
                  Добавить
                </Button>
                <Button
                  kind="secondary"
                  onClick={() => {
                    setNewStudent(null);
                    setRowError("");
                  }}
                >
                  Отмена
                </Button>
              </form>
            )}
            {newStudent !== null && rowError && (
              <p role="alert" className="error">
                {rowError}
              </p>
            )}
            {sheet.rows.length > 0 && (
              <>
                {showBatch && (
                  <div className="sheet-import sheet-batch">
                    {ticket && (
                      <Select
                        label="Что вставить"
                        value={pasteKind}
                        options={[
                          ["both", "Билеты и оценки"],
                          ["tickets", "Только билеты"],
                          ["grades", "Только оценки"],
                        ]}
                        onChange={(kind: string) => {
                          setBatchKind(kind);
                          setRowError("");
                        }}
                      />
                    )}
                    <Textarea
                      label="Данные по порядку списка"
                      value={batch}
                      onChange={setBatch}
                      maxLength={15_000}
                      rows={4}
                      placeholder={
                        pasteKind === "both"
                          ? "007А\t5\n12\t4\n—\tН/А"
                          : pasteKind === "tickets"
                            ? "007А\n12\n—"
                            : sheet.type === "credit"
                              ? "зачтено\nне зачтено\nН/А"
                              : "5\n4\nН/А"
                      }
                    />
                    <p>
                      Одна строка на студента, в порядке списка. Пустая ячейка
                      или тире очистят соответствующее поле.
                      {pasteKind !== "tickets" &&
                        " Для неаттестации укажите Н/А."}
                      {pasteKind === "both" &&
                        " Вставьте две колонки из Excel или введите пары вроде «007А 5»."}
                    </p>
                    <Button disabled={!batch.trim()} onClick={applyBatch}>
                      Применить к списку
                    </Button>
                    {newStudent === null && rowError && (
                      <p role="alert" className="error">
                        {rowError}
                      </p>
                    )}
                  </div>
                )}
                <div className="sheet-grid">
                  <table>
                    <thead>
                      <tr>
                        <th>№</th>
                        <th>ФИО студента</th>
                        {ticket && <th>Билет</th>}
                        <th>
                          {sheet.type === "credit"
                            ? "Результат"
                            : "Оценка цифрой"}
                        </th>
                        <th>Прописью</th>
                        {moduleExam && <th>Вид деятельности</th>}
                        <th aria-label="Действия" />
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.rows.map((row, index) => (
                        <tr key={index}>
                          <td>
                            <StudentPosition rows={sheet.rows} index={index}
                              change={rows => edit({rows})} />
                          </td>
                          <td>
                            <input
                              aria-label={`ФИО ${index + 1}`}
                              aria-invalid={
                                moduleExam && !hasFullStudentName(row.name)
                                  ? true
                                  : undefined
                              }
                              value={row.name}
                              maxLength={160}
                              onChange={(e) =>
                                edit({
                                  rows: sheet.rows.map((r, i) =>
                                    i === index
                                      ? { ...r, name: e.target.value }
                                      : r,
                                  ),
                                })
                              }
                            />
                          </td>
                          {ticket && (
                            <td>
                              <input
                                aria-label={`Билет ${index + 1}`}
                                value={row.ticket}
                                maxLength={24}
                                onChange={(e) =>
                                  edit({
                                    rows: sheet.rows.map((r, i) =>
                                      i === index
                                        ? { ...r, ticket: e.target.value }
                                        : r,
                                    ),
                                  })
                                }
                              />
                            </td>
                          )}
                          <td>
                            <GradeInput
                              index={index}
                              type={sheet.type}
                              value={row.grade}
                              onChange={(grade) =>
                                edit({
                                  rows: sheet.rows.map((r, i) =>
                                    i === index ? { ...r, grade } : r,
                                  ),
                                })
                              }
                            />
                          </td>
                          <td>{gradeWords(row.grade) || "—"}</td>
                          {moduleExam && (
                            <td>
                              <select
                                aria-label={"Освоение модуля " + (index + 1)}
                                value={row.competency || ""}
                                onChange={(event) =>
                                  edit({
                                    rows: sheet.rows.map((r, i) =>
                                      i === index
                                        ? {
                                            ...r,
                                            competency: event.target.value,
                                          }
                                        : r,
                                    ),
                                  })
                                }
                              >
                                {MODULE_OUTCOMES.map(([key, label]) => (
                                  <option key={key} value={key}>
                                    {label}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td>
                            <button
                              type="button"
                              className="icon-button"
                              title="Удалить студента"
                              aria-label={"Удалить студента " + (index + 1)}
                              onClick={() => {
                                if (
                                  (row.grade || row.ticket || row.competency) &&
                                  !window.confirm(
                                    "Удалить строку вместе с результатами?",
                                  )
                                )
                                  return;
                                edit({
                                  rows: sheet.rows.filter(
                                    (_, i) => i !== index,
                                  ),
                                });
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="sheet-summary">
                  Допущено {summary.admitted}. Оценок не заполнено{" "}
                  {summary.missing}. Не явились {summary.absent.length}
                  {summary.counts.unattested > 0 &&
                    " (из них Н/А — " + summary.counts.unattested + ")"}.
                </p>
              </>
            )}
            {needsFullNames && (
              <p className="sheet-help">
                Для протокола ПМ нужны полные ФИО. Допишите их в таблице или
                вставьте полный список группы.
              </p>
            )}
            <details open={needsFullNames} className="sheet-import">
              <summary>
                {moduleExam
                  ? "Вставить список с полными ФИО"
                  : "Вставить список группы"}
              </summary>
              <Textarea
                label={moduleExam ? "Полные ФИО студентов" : "ФИО студентов"}
                value={roster}
                rows={5}
                maxLength={45_000}
                onChange={(value: string) => {
                  typingRoster.current = !!value.trim();
                  cancelRosterFill();
                  setRoster(value);
                }}
                placeholder={"Иванов Иван Иванович, Петрова Анна Сергеевна"}
              />
              <p>
                Подойдёт таблица из Word или Excel, нумерованный список, строка
                с именами или текст с переносами.{" "}
                {ticket &&
                  "Чтобы загрузить билеты вместе с ФИО, назовите колонку «Билет»."}
              </p>
              <Button disabled={!roster.trim()} onClick={() => reviewRoster()}>
                Разобрать список
              </Button>
            </details>
            <div className="sheets-actions">
              <Button
                disabled={!sourceAvailable}
                onClick={() => {
                  if (roster.trim()) reviewRoster(true);
                  else {
                    setError("");
                    setPreview(true);
                  }
                }}
              >
                <Eye size={16} /> Открыть бланк
              </Button>
              <Button onClick={() => act(save)} disabled={!dirty}>
                <Save size={16} /> Сохранить
              </Button>
              <Button
                disabled={!exportReady}
                onClick={() => act(() => exportFile("pdf"))}
              >
                <Printer size={16} /> PDF для печати
              </Button>
              <Button
                disabled={!exportReady}
                onClick={() => act(() => exportFile("docx"))}
              >
                <FileDown size={16} /> Word
              </Button>
              <span>
                {dirty ? "Есть несохранённые изменения" : "Сохранено"}
              </span>
            </div>
          </fieldset>
        )}
      </section>
      {sheet && (
        <section
          className="panel sheets-live-paper"
          aria-label="Предпросмотр ведомости"
        >
          <h2>{moduleExam ? "Протокол экзамена по ПМ" : "Печатный бланк"}</h2>
          {sourceAvailable ? (
            <PrintableGradeSheet key={sheet.id} sheet={sheet} />
          ) : (
            <p className="sheet-help">Для этой формы нужен исходный бланк.</p>
          )}
        </section>
      )}
      {editRosters && (
        <GradeRosterEditor
          canManageCollege={canManageCollege}
          group={group}
          groups={availableGroups}
          onSaved={refreshRosters}
          onClose={() => setEditRosters(false)}
        />
      )}
      {review && (
        <RosterReview
          value={review}
          onApply={applyRoster}
          allowTickets={!!ticket}
          onClose={() => {
            setReview(null);
            setReviewForPreview(false);
          }}
        />
      )}
      {preview && sheet && (
        <GradeSheetPreview
          error={error}
          sheet={sheet}
          busy={busy || !exportReady}
          onClose={() => setPreview(false)}
          onDownload={(format) => act(() => exportFile(format))}
        />
      )}
    </div>
  );
}
