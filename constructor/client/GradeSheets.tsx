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
  gradeWords,
  hasSheetTemplate,
  readGrades,
  sheetSummary,
} from "../shared/grade-sheet.mjs";
import {
  inspectRoster,
  readTickets,
  rosterNameKey,
} from "../shared/grade-roster.mjs";
import {
  AssessmentPicker,
  GradeSheetPreview,
  RosterReview,
  groupKey,
  assessmentOptions,
} from "./GradeSheetTools";
import type { Catalog, Plan } from "./GradeSheetTools";
import "./grade-sheets.css";

type Student = { name: string; grade: string; ticket: string };
type Sheet = Omit<ReturnType<typeof blankSheet>, "rows"> & {
  id: string;
  revision: number;
  rows: Student[];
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
          pattern="[2-5]"
          value={numeric ? value : ""}
          onChange={(event) => {
            const entered = event.target.value.trim();
            if (/^[2-5]?$/u.test(entered)) onChange(entered);
          }}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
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
  const [reviewForPreview, setReviewForPreview] = useState(false);
  const [tickets, setTickets] = useState("");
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
    setTickets("");
    setReviewForPreview(false);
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
    setTickets("");
    setReviewForPreview(false);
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
      (catalogMode || !sheet.specialty) &&
      sheet.specialty !== plan.specialty
    )
      edit({ specialty: plan.specialty });
  }, [plan, sheet, manual, catalogMode]);
  function setGroup(group: string) {
    if (!sheet) return;
    if (groupKey(group) === groupKey(sheet.group)) {
      edit({ group });
      return;
    }
    const match = findPlan(group);
    if (match || plan) setManual(false);
    edit({
      group,
      ...(match
        ? { specialty: match.specialty, ...selectionFor(match, sheet.type) }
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
      ...(catalogMode ? selectionFor(plan, type) : {}),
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
    const previous = new Map(
      sheet.rows.map((row) => [rosterNameKey(row.name), row]),
    );
    edit({
      rows: rows.map(({ name, ticket }) => {
        const match = previous.get(rosterNameKey(name));
        return {
          name,
          grade: match?.grade || "",
          ticket: ticket ?? match?.ticket ?? "",
        };
      }),
    });
    setRoster("");
    setReview(null);
    setError("");
    setTickets("");
    if (reviewForPreview) setPreview(true);
    setReviewForPreview(false);
  }
  const sourceAvailable = !!sheet && hasSheetTemplate(sheet.type);
  const exportReady =
    sourceAvailable &&
    !!sheet?.rows.length &&
    (!catalogMode || !!sheet.assessmentKey);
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
                onBlur={() => {
                  const label = plan?.groups.find(
                    (name) => groupKey(name) === groupKey(sheet.group),
                  );
                  if (label && label !== sheet.group) edit({ group: label });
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
              <div className="sheets-full">
                {catalogError && <p role="status">{catalogError}</p>}
                {!sourceAvailable && (
                  <p className="sheet-help">
                    Для этой формы нужен отдельный исходный бланк. Черновик
                    можно сохранить.
                  </p>
                )}
                {plan && (
                  <p className="sheet-specialty">
                    <span className="sheet-program-label">
                      Специальность / профессия
                    </span>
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
                с именами или текст с переносами.{" "}
                {ticket &&
                  "Чтобы загрузить билеты вместе с ФИО, назовите колонку «Билет»."}
              </p>
              <Button disabled={!roster.trim()} onClick={() => reviewRoster()}>
                Разобрать список
              </Button>
            </details>
            {sheet.rows.length > 0 && (
              <>
                <div className="sheets-row-tools">
                  <strong>Студентов — {sheet.rows.length}</strong>
                </div>
                {ticket && (
                  <details className="sheet-import">
                    <summary>Вставить номера билетов</summary>
                    <Textarea
                      label="Номера билетов по порядку списка"
                      value={tickets}
                      onChange={setTickets}
                      maxLength={10_000}
                      rows={4}
                      placeholder={"12\n7А\n—\n3"}
                    />
                    <p>
                      Одна строка на студента, в порядке списка. Для пропуска
                      оставьте пустую строку или поставьте тире.
                    </p>
                    <Button
                      disabled={!tickets.trim()}
                      onClick={() => {
                        try {
                          const values = readTickets(
                            tickets,
                            sheet.rows.length,
                          );
                          edit({
                            rows: sheet.rows.map((row, i) => ({
                              ...row,
                              ticket: values[i],
                            })),
                          });
                          setTickets("");
                          setError("");
                        } catch (cause) {
                          report(cause);
                        }
                      }}
                    >
                      Применить номера билетов
                    </Button>
                  </details>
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
                        const values = readGrades(
                          grades,
                          sheet.type,
                          sheet.rows.length,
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
                  <p>
                    Одна строка на студента. Пустая строка или тире оставят
                    оценку незаполненной.
                  </p>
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
                disabled={!sourceAvailable}
                onClick={() => {
                  if (roster.trim()) reviewRoster(true);
                  else {
                    setError("");
                    setPreview(true);
                  }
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
