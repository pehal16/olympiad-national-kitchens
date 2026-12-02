import { useEffect, useRef, useState } from "react";
import { Plus, FileDown, Printer, Save, ClipboardList } from "lucide-react";
import { api, blobRequest, download } from "./api";
import { Button, Input, Select, Textarea, Toggle } from "./ui";
import {
  SHEET_TYPES,
  blankSheet,
  gradeOptions,
  gradeLabel,
  readRoster,
  readGrades,
  sheetSummary,
} from "../shared/grade-sheet.mjs";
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
    setGrades("");
    setNotice("");
  }
  async function create() {
    await save();
    setSheet(await api("/grade-sheets", {}));
    setDirty(false);
    setRoster("");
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
  const complex = sheet?.type.startsWith("complex");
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
              <Select
                label="Вид аттестации"
                value={sheet.type}
                options={SHEET_TYPES.map(([key, label]) => [key, label])}
                onChange={(type: string) => {
                  const incompatible = sheet.rows.some(
                    (row) =>
                      row.grade &&
                      !gradeOptions(type).some(([key]) => key === row.grade),
                  );
                  if (
                    incompatible &&
                    !window.confirm(
                      "Для нового вида аттестации нужны другие оценки. Очистить оценки и сменить бланк?",
                    )
                  )
                    return;
                  edit({
                    type,
                    rows: incompatible
                      ? sheet.rows.map((row) => ({ ...row, grade: "" }))
                      : sheet.rows,
                  });
                }}
              />
              <Input
                label="Номер ведомости"
                value={sheet.number}
                maxLength={40}
                onChange={(number: string) => edit({ number })}
              />
              <Input
                label="Группа"
                value={sheet.group}
                maxLength={80}
                onChange={(group: string) => edit({ group })}
              />
              <Input
                label="Дата аттестации"
                type="date"
                value={sheet.date}
                onChange={(date: string) => edit({ date })}
              />
              <Input
                label="Специальность / профессия"
                value={sheet.specialty}
                maxLength={240}
                onChange={(specialty: string) => edit({ specialty })}
              />
              <Textarea
                label={
                  complex
                    ? "Дисциплины / МДК, каждая с новой строки"
                    : "Дисциплина / МДК"
                }
                rows={complex ? 3 : 2}
                value={sheet.subjects.join("\n")}
                onChange={(text: string) =>
                  edit({ subjects: text.split("\n") })
                }
              />
              <Textarea
                label="Преподаватели, каждый с новой строки"
                rows={2}
                value={sheet.teachers.join("\n")}
                onChange={(text: string) =>
                  edit({ teachers: text.split("\n") })
                }
              />
              <Textarea
                label="Учреждение"
                rows={3}
                value={sheet.institution}
                maxLength={600}
                onChange={(institution: string) => edit({ institution })}
              />
            </div>
            <details open={!sheet.rows.length} className="sheet-import">
              <summary>Вставить список группы</summary>
              <Textarea
                label="ФИО студентов"
                value={roster}
                rows={6}
                onChange={setRoster}
                placeholder={
                  "1. Иванов Иван Иванович\n2. Петрова Анна Сергеевна"
                }
              />
              <p>
                Одна строка — один студент. Можно скопировать колонку из Word
                или Excel вместе с нумерацией. Порядок списка сохраняется.
              </p>
              <Button
                disabled={!roster.trim()}
                onClick={() => {
                  try {
                    const names = readRoster(roster);
                    if (
                      sheet.rows.length &&
                      !window.confirm(
                        "Заменить список группы? Оценки совпадающих ФИО сохранятся, остальные строки будут заменены.",
                      )
                    )
                      return;
                    const previous = new Map(
                      sheet.rows.map((row) => [
                        row.name.toLocaleLowerCase("ru"),
                        row,
                      ]),
                    );
                    edit({
                      rows: names.map((name) => ({
                        ...previous.get(name.toLocaleLowerCase("ru")),
                        name,
                        grade:
                          previous.get(name.toLocaleLowerCase("ru"))?.grade ||
                          "",
                        ticket:
                          previous.get(name.toLocaleLowerCase("ru"))?.ticket ||
                          "",
                      })),
                    });
                    setRoster("");
                    setError("");
                  } catch (cause) {
                    report(cause);
                  }
                }}
              >
                Добавить список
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
            <div className="sheets-actions">
              <Button onClick={() => act(save)} disabled={!dirty}>
                <Save size={16} /> Сохранить
              </Button>
              <Button
                disabled={!sheet.rows.length}
                onClick={() => act(() => exportFile("pdf"))}
              >
                <Printer size={16} /> PDF для печати
              </Button>
              <Button
                disabled={!sheet.rows.length}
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
    </div>
  );
}
