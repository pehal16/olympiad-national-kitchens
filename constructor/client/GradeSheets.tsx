import { useEffect, useRef, useState } from "react";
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
import { Button, Input, Select, Textarea, Toggle } from "./ui";
import {
  SHEET_TYPES,
  blankSheet,
  gradeOptions,
  gradeLabel,
  readGrades,
  sheetSummary,
} from "../shared/grade-sheet.mjs";
import { inspectRoster, rosterNameKey } from "../shared/grade-roster.mjs";
import {
  AssessmentPicker,
  GradeSheetPreview,
  RosterReview,
  groupKey,
} from "./GradeSheetTools";
import type { Catalog } from "./GradeSheetTools";
import "./grade-sheets.css";

type Student = { name: string; grade: string; ticket: string };
type Sheet = Omit<ReturnType<typeof blankSheet>, "rows"> & {
  id: string;
  revision: number;
  rows: Student[];
};
export default function GradeSheets({
  registerFlush,
}: {
  registerFlush: (fn: (() => Promise<void>) | null) => void;
}) {
  const [list, setList] = useState<any[]>([]);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [roster, setRoster] = useState("");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState("");
  const [review, setReview] = useState<ReturnType<typeof inspectRoster> | null>(
    null,
  );
  const [preview, setPreview] = useState(false);
  const [manual, setManual] = useState(false);
  const [grades, setGrades] = useState("");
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
  const report = (cause: unknown) => setError((cause as Error).message);
  async function save() {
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
    changed.current = true;
    setSheet(current.current);
    setDirty(true);
    setNotice("");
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
    setDirty(false);
    setRoster("");
    setReview(null);
    setManual(false);
    setGrades("");
    setNotice("");
  }
  async function create() {
    await save();
    setSheet(await api("/grade-sheets", {}));
    setDirty(false);
    setRoster("");
    setReview(null);
    setManual(false);
    setGrades("");
    setNotice("");
    await refresh();
  }
  async function exportFile(format: string) {
    await save();
    const value = current.current;
    if (!value) return;
    const blob = await blobRequest(
      `/grade-sheets/${value.id}/export/${format}`,
    );
    download(blob, `Ведомость-${value.group || "группа"}.${format}`);
    if (format === "pdf")
      setNotice(
        "PDF готов к печати. Откройте скачанный файл и выберите «Печать».",
      );
  }
  const summary = sheetSummary(sheet || { rows: [] });
  const ticket =
    sheet && ["exam", "complex-exam", "qualification"].includes(sheet.type);
  const group = sheet?.group || "";
  const availableGroups =
    catalog?.plans
      .flatMap((plan) => plan.groups)
      .sort((a, b) => a.localeCompare(b, "ru", { numeric: true })) || [];
  const findPlan = (group: string) =>
    catalog?.plans.find((item) =>
      item.groups.some((name) => groupKey(name) === groupKey(group)),
    );
  const plan = findPlan(group);
  const catalogMode =
    !!plan?.entries.length &&
    !manual &&
    (!!sheet?.assessmentKey || !sheet?.subjects.some(Boolean));
  const types = catalogMode
    ? SHEET_TYPES.filter(([key]) =>
        plan.entries.some((entry) => entry.type === key),
      )
    : SHEET_TYPES;
  function setGroup(group: string) {
    if (!sheet) return;
    if (groupKey(group) === groupKey(sheet.group)) {
      edit({ group });
      return;
    }
    const match = findPlan(group);
    edit({
      group,
      ...(match
        ? { specialty: match.specialty, subjects: [""], assessmentKey: "" }
        : plan
          ? { specialty: "", subjects: [""], assessmentKey: "" }
          : {}),
    });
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
    edit({
      type,
      ...(catalogMode ? { subjects: [""], assessmentKey: "" } : {}),
      rows: incompatible
        ? sheet.rows.map((row) =>
            allowed.has(row.grade) ? row : { ...row, grade: "" },
          )
        : sheet.rows,
    });
  }
  function applyRoster(names: string[]) {
    if (!sheet) return;
    if (
      sheet.rows.length &&
      !window.confirm(
        "Обновить список группы? Оценки совпадающих ФИО сохранятся.",
      )
    )
      return;
    const previous = new Map(
      sheet.rows.map((row) => [rosterNameKey(row.name), row]),
    );
    edit({
      rows: names.map((name) => {
        const match = previous.get(rosterNameKey(name));
        return { name, grade: match?.grade || "", ticket: match?.ticket || "" };
      }),
    });
    setRoster("");
    setReview(null);
    setError("");
  }
  const exportReady =
    !!sheet?.rows.length && (!catalogMode || !!sheet.assessmentKey);
  return (
    <div className="sheets-layout">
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
          </button>
        ))}
      </aside>
      <section className="panel sheets-editor" aria-busy={busy}>
        <header className="sheets-heading">
          <div>
            <h1>Ведомости аттестации</h1>
            <p>Список группы, оценки и готовый бланк для подписей.</p>
          </div>
          <ClipboardList size={28} />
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
            <div className="sheets-form">
              <Input
                label="Группа"
                value={sheet.group}
                list="college-grade-groups"
                maxLength={80}
                onChange={setGroup}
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
              <div className="sheets-full">
                {catalogError && <p role="status">{catalogError}</p>}
                {plan && (
                  <p className="sheet-specialty">
                    {plan.specialty} · {catalog?.academicYear}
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
                        specialty: plan.specialty,
                      })
                    }
                  />
                )}
                {!!plan?.entries.length && !catalogMode && (
                  <Button
                    kind="secondary"
                    onClick={() => {
                      setManual(false);
                      edit({
                        specialty: plan.specialty,
                        subjects: [""],
                        assessmentKey: "",
                      });
                    }}
                  >
                    Выбрать дисциплину из плана
                  </Button>
                )}
              </div>
              <Textarea
                label="ФИО преподавателя или преподавателей"
                rows={2}
                value={sheet.teachers.join("\n")}
                onChange={(text: string) =>
                  edit({ teachers: text.split("\n") })
                }
              />
              <Input
                label="Дата аттестации"
                type="date"
                value={sheet.date}
                onChange={(date: string) => edit({ date })}
              />
            </div>
            <details
              className="sheet-import"
              open={!catalogMode && !!sheet.group}
            >
              <summary>Реквизиты бланка</summary>
              <div className="sheets-form">
                <Input
                  label="Номер ведомости"
                  value={sheet.number}
                  maxLength={40}
                  onChange={(number: string) => edit({ number })}
                />
                <Textarea
                  label="Учреждение"
                  rows={2}
                  value={sheet.institution}
                  maxLength={600}
                  onChange={(institution: string) => edit({ institution })}
                />
                {catalogMode ? (
                  <Button
                    kind="secondary"
                    onClick={() => {
                      setManual(true);
                      edit({ assessmentKey: "" });
                    }}
                  >
                    Ввести дисциплину вручную
                  </Button>
                ) : (
                  <>
                    <Input
                      label="Специальность / профессия"
                      value={sheet.specialty}
                      maxLength={240}
                      onChange={(specialty: string) => edit({ specialty })}
                    />
                    <Textarea
                      label="Дисциплины / МДК, каждая с новой строки"
                      rows={3}
                      value={sheet.subjects.join("\n")}
                      onChange={(text: string) =>
                        edit({ subjects: text.split("\n") })
                      }
                    />
                  </>
                )}
              </div>
            </details>
            <details open={!sheet.rows.length} className="sheet-import">
              <summary>Вставить список группы</summary>
              <Textarea
                label="ФИО студентов"
                value={roster}
                rows={5}
                maxLength={45_000}
                onChange={setRoster}
                placeholder={"Иванов Иван Иванович, Петрова Анна Сергеевна"}
              />
              <p>
                Подойдёт таблица из Word или Excel, нумерованный список, строка
                с именами или текст с переносами.
              </p>
              <Button
                disabled={!roster.trim()}
                onClick={() => {
                  setError("");
                  try {
                    setReview(inspectRoster(roster));
                  } catch (cause) {
                    report(cause);
                  }
                }}
              >
                Разобрать список
              </Button>
            </details>
            {sheet.rows.length > 0 && (
              <>
                <div className="sheets-row-tools">
                  <strong>Студентов — {sheet.rows.length}</strong>
                  <Toggle
                    label="Фамилия и инициалы в печатной форме"
                    value={sheet.initials}
                    onChange={(initials: boolean) => edit({ initials })}
                  />
                </div>
                <div className="sheet-grid">
                  <table>
                    <thead>
                      <tr>
                        <th>№</th>
                        <th>ФИО студента</th>
                        {ticket && <th>Билет</th>}
                        <th>Оценка</th>
                        <th>Прописью</th>
                        <th aria-label="Действия" />
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.rows.map((row, index) => (
                        <tr key={index}>
                          <td>{index + 1}</td>
                          <td>
                            <input
                              aria-label={`ФИО ${index + 1}`}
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
                            <select
                              aria-label={`Оценка ${index + 1}`}
                              value={row.grade}
                              onChange={(e) =>
                                edit({
                                  rows: sheet.rows.map((r, i) =>
                                    i === index
                                      ? { ...r, grade: e.target.value }
                                      : r,
                                  ),
                                })
                              }
                            >
                              {gradeOptions(sheet.type).map(([key, label]) => (
                                <option key={key} value={key}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>{gradeLabel(row.grade)}</td>
                          <td>
                            <button
                              type="button"
                              className="icon-button"
                              title="Удалить строку"
                              aria-label={"Удалить строку " + (index + 1)}
                              onClick={() => {
                                if (
                                  (row.grade || row.ticket) &&
                                  !window.confirm(
                                    "Удалить строку вместе с оценкой и билетом?",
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
                <details className="sheet-import">
                  <summary>Вставить колонку оценок</summary>
                  <Textarea
                    label="Оценки по порядку списка"
                    value={grades}
                    onChange={setGrades}
                    rows={4}
                    placeholder={
                      sheet.type === "credit"
                        ? "зачтено\nне зачтено\nн/я"
                        : "5\n4\n3\nн/я"
                    }
                  />
                  <Button
                    disabled={!grades.trim()}
                    onClick={() => {
                      try {
                        const values = readGrades(grades, sheet.type);
                        if (values.length !== sheet.rows.length)
                          throw Error(
                            `Вставлено оценок ${values.length}, а студентов ${sheet.rows.length}. Количество должно совпадать.`,
                          );
                        edit({
                          rows: sheet.rows.map((row, i) => ({
                            ...row,
                            grade: values[i],
                          })),
                        });
                        setGrades("");
                        setError("");
                      } catch (cause) {
                        report(cause);
                      }
                    }}
                  >
                    Применить оценки
                  </Button>
                </details>
                <p className="sheet-summary">
                  Допущено {summary.admitted}. Оценок не заполнено{" "}
                  {summary.missing}. Не явились {summary.counts.absent}.
                </p>
              </>
            )}
            <div className="sheets-manual-row">
              <Button
                kind="secondary"
                disabled={sheet.rows.length >= 200}
                onClick={() =>
                  setReview({
                    names: sheet.rows.map((row) => row.name),
                    skipped: [],
                    duplicates: [],
                  })
                }
              >
                <Plus size={16} />{" "}
                {sheet.rows.length
                  ? "Дополнить список"
                  : "Ввести список вручную"}
              </Button>
            </div>
            <div className="sheets-actions">
              <Button
                onClick={() => {
                  setError("");
                  setPreview(true);
                }}
              >
                <Eye size={16} /> Предпросмотр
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
      {review && (
        <RosterReview
          value={review}
          onApply={applyRoster}
          onClose={() => setReview(null)}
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
