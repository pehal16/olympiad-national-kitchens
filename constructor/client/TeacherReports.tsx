import { useEffect, useState, useRef } from "react";
import {
  Download,
  Eye,
  Plus,
  Save,
  Trash2,
  ClipboardList,
  ChevronRight,
  Settings2,
  FileText,
} from "lucide-react";
import { Button, Modal } from "./ui";
import { api, blobRequest, download } from "./api";
import {
  annualTotal,
  gradesLine,
  display,
  formats,
  fullYear,
  loadTotals,
  months,
  periodMonths,
  reviewReport,
  reportTables,
  results,
  special,
} from "../shared/teacher-reports.mjs";
import { currentSemesterPeriod } from "../shared/semester-sheet.mjs";
import { groupKey } from "../shared/grade-roster.mjs";
import {
  newReportHours,
  reportPlan,
  tariffHint,
  rowTariff,
  withPlanTariff,
} from "../shared/report-tariff.mjs";
import "./teacher-reports.css";
import { reportSubject, storedSubject } from "../shared/report-plan.mjs";
import { activityNames } from "../shared/semester-columns.mjs";

type Mode = keyof typeof formats;
type Common = { group: string; subject: string; term: number };
type Hours = Common & {
  title: string;
  category: string;
  tariff: number | null;
  tariffSource?: "plan" | "manual";
  removed: string;
  replacement: string;
  months: (number | null)[][];
};
type Grades = Common & {
  total: number;
  counts: number[];
  absent: string;
};
type BookRef = { year: number; slot: string; title: string };
const slotQuery = (slot: string) => slot ? "book=" + encodeURIComponent(slot) : "";
const reportName = (item: BookRef) => item.title.trim() || (item.slot ? "Отчёт " + item.slot.slice(0, 6) : "Основной отчёт");
type Book = BookRef & {
  teacher: string;
  secretary: string;
  revision: number | null;
  hours: Hours[];
  grades: Grades[];
};
type Source = { title: string; label: string; data: Grades };
type Flush = (fn: (() => Promise<void>) | null) => void;
const route = "/teacher-reports";
const period = currentSemesterPeriod();
const currentYear = Number(period.year.slice(0, 4));
const monthLabels = ["Факт", "Снято", "По замене"];
const gradeLabels = ["2", "3", "4", "5", "Н/А"];
const labels: Record<Mode, string> = {
  term: "Отчёт о прочитанных часах",
  year: "Годовой отчёт о часах",
  grades: "Отчёт об успеваемости студентов",
};
const same = (year: number, a: Common, b: Common) =>
  a.term === b.term &&
  groupKey(a.group) === groupKey(b.group) &&
  reportSubject(year, a).toUpperCase() === reportSubject(year, b).toUpperCase();
function tariffLabel(year: number, group: string, term: number, title: string) {
  const hint = tariffHint(year, group, term, title);
  return hint ? hint.hours + " ч по плану" : undefined;
}
function TariffCell({
  year,
  row,
  index,
  update,
}: {
  year: number;
  row: Hours;
  index: number;
  update: (i: number, patch: Partial<Hours>) => void;
}) {
  const hint = rowTariff(year, row);
  const original = hint
    ? hint.semester + "-й семестр · " + hint.title + " · " + hint.hours + " ч"
    : "Нет отдельных часов по плану за этот семестр";
  return (
    <div className="tr-tariff" title={original}>
      <Numeric
        label={"Тарификация " + (index + 1)}
        value={row.tariff}
        change={(v) => update(index, { tariff: v, tariffSource: "manual" })}
      />
      {hint && row.tariffSource === "manual" ? (
        <button
          type="button"
          aria-label={
            "Вернуть " + hint.hours + " ч по плану, строка " + (index + 1)
          }
          onClick={() => update(index, { tariffSource: "plan" })}
        >
          Вернуть {hint.hours} ч
        </button>
      ) : (
        <small>{hint ? "По плану" : "Вручную"}</small>
      )}
    </div>
  );
}
function Numeric({
  value,
  label,
  change,
  count = false,
  pairs = false,
}: {
  value: number | null;
  label: string;
  change: (v: number | null) => void;
  count?: boolean;
  pairs?: boolean;
}) {
  return (
    <input
      type="number"
      min="0"
      max={count ? 500 : pairs ? 5000 : 10000}
      step={count ? 1 : pairs ? 0.005 : 0.01}
      aria-label={label}
      placeholder="—"
      value={value == null ? "" : pairs ? value/2 : value}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const cell = e.currentTarget.closest("td"),
            row = cell?.closest("tr");
          const next = e.shiftKey
            ? row?.previousElementSibling
            : row?.nextElementSibling;
          if (cell && next)
            next
              .querySelectorAll("td")
              [cell.cellIndex]?.querySelector("input")
              ?.focus();
        }
      }}
      onChange={(e) => {
        const n = e.target.valueAsNumber;
        if (!e.target.value) change(count ? 0 : null);
        else if (e.target.validity.valid) change(pairs ? Math.round(n*200)/100 : n);
      }}
    />
  );
}
function Preview({
  book,
  mode,
  term,
}: {
  book: Book;
  mode: Mode;
  term: number;
}) {
  const heads =
    mode === "year"
      ? [
          ["Предмет", "Тарификация", "Снято", "По замене", "Факт"],
          ["Группа", "Предмет", ...months, "Итого"],
        ]
      : mode === "term"
        ? [
            [
              "Группа",
              "Дисциплина",
              "Тариф",
              ...periodMonths(term).flatMap((m) =>
                monthLabels.map((l) => m + " · " + l),
              ),
              "Итого",
            ],
          ]
        : [
            [
              "Группа",
              "Всего",
              "Дисциплина",
              ...["2", "3", "4", "5", "Качество"].flatMap((n) => [
                n,
                n + " (%)",
              ]),
              "Н/А",
              "Н/А (%)",
              "ФИО Н/А",
              "Успевают",
              "Успевают (%)",
            ],
          ];
  return (
    <div className="tr-preview">
      <h3>{labels[mode]}</h3>
      <p>
        {book.teacher} · {fullYear(book.year)}{" "}
        {mode !== "year" && " · " + term + " семестр"}
      </p>
      {reportTables(book, mode, term).map((table, i) => (
        <div key={i} className="tr-scroll">
          <table>
            <thead>
              <tr>
                {heads[i].map((h, j) => (
                  <th key={j}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((cells: (string | number)[], j: number) => (
                <tr key={j}>
                  {cells.map((cell, k) => (
                    <td key={k} className={heads[i][k] === "Предмет" || heads[i][k] === "Дисциплина" ? "tr-discipline" : undefined}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            {"footer" in table && (
              <tfoot>
                <tr>
                  {table.footer.map((cell: string, k: number) => (
                    <td key={k} colSpan={mode === "term" && !k ? 2 : 1}>
                      {cell}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ))}
      {mode === "term" && term === 2 && (
        <p>
          Всего за год —{" "}
          {display(annualTotal(book.hours)) ||
            "нет фактических часов по всем строкам обоих семестров"}
        </p>
      )}
      <p>Преподаватель ________________ {mode !== "term" && book.teacher}</p>
      {mode === "term" && <p>Секретарь ________________ {book.secretary}</p>}
    </div>
  );
}
export default function TeacherReports({
  registerFlush,
}: {
  registerFlush: Flush;
}) {
  const [book, setBook] = useState<Book | null>(null),
    current = useRef<Book | null>(null);
  const [catalog, setCatalog] = useState<BookRef[]>([]),
    [sources, setSources] = useState<Source[]>([]),
    [groups, setGroups] = useState<string[]>([]);
  const [mode, setMode] = useState<Mode>("term"),
    [term, setTerm] = useState(period.term);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false);
  const changed = useRef(false),
    saving = useRef<Promise<void> | null>(null);
  const [group, setGroup] = useState(""),
    [subject, setSubject] = useState("");
  const [preview, setPreview] = useState(false),
    [showSub, setShowSub] = useState(false),
    [pairs, setPairs] = useState(false);
  const [details, setDetails] = useState<number | null>(null),
    [pick, setPick] = useState(false);
  const [checks, setChecks] = useState<number[]>([]);
  function apply(value: Book, edited = true) {
    current.current = value;
    changed.current = edited;
    setBook(value);
    setDirty(edited);
    setError("");
  }
  async function save() {
    if (saving.current) return saving.current;
    saving.current = (async () => {
      while (current.current && changed.current) {
        const draft = current.current;
        const saved: Book = {
          ...await api(route + "/" + draft.year + (draft.slot ? "?" + slotQuery(draft.slot) : ""), draft, "PUT"),
          slot: draft.slot,
        };
        apply(
          current.current === draft
            ? saved
            : { ...current.current, revision: saved.revision },
          current.current !== draft,
        );
        const {year, slot, title} = saved;
        setCatalog((old) => [{year, slot, title}, ...old.filter(b => b.year !== year || b.slot !== slot)]);
      }
    })();
    try {
      await saving.current;
    } finally {
      saving.current = null;
    }
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function openYear(year: number, selected?: string) {
    await save();
    const available: BookRef[] = await api(route + "?catalog=1");
    const slot = selected ?? available.find(b => b.year === year)?.slot ?? "";
    const data = await api(route + "/" + year + (slot ? "?" + slotQuery(slot) : ""));
    setCatalog(available);
    setSources(data.sources);
    showBook({ ...data.book, slot });
  }
  async function newReport() {
    await save();
    const { year, teacher, secretary } = current.current!;
    const used: BookRef[] = await api(route + "?catalog=1");
    setCatalog(used);
    const names = new Set(used.filter(b => b.year === year).map(reportName));
    let n = 1;
    while (names.has("Отчёт № " + n)) n++;
    showBook({year, teacher, secretary, title: "Отчёт № " + n, slot: crypto.randomUUID(),
      hours: [], grades: [], revision: null});
  }
  function showBook(next: Book) {
    apply(next, false);
    setPick(false);
    setChecks([]);
    setPreview(false);
    setGroup("");
    setSubject("");
    setDetails(null);
    setShowSub(
      next.hours.some((row: Hours) =>
        row.months.some((m) => m[1] || m[2]),
      ),
    );
  }
  useEffect(() => {
    registerFlush(save);
    const unload = (e: BeforeUnloadEvent) => {
      if (changed.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", unload);
    void run(async () => {
      const [options] = await Promise.all([
        api("/semester-sheets/options"),
        openYear(currentYear),
      ]);

      setGroups(options.groups);
    });
    return () => {
      registerFlush(null);
      window.removeEventListener("beforeunload", unload);
    };
  }, []);
  if (!book)
    return (
      <section className="panel">
        {error ? <p role="alert">{error}</p> : "Загружаем отчёты…"}
      </section>
    );
  const year = book.year;
  const years = catalog.map(item => item.year);
  const savedReports = catalog.filter(item => item.year === year);
  const options = Array.from(
    new Set([
      ...years,
      ...Array.from({ length: 10 }, (_, i) => currentYear + 1 - i),
    ]),
  ).sort((a, b) => b - a);
  const graded = mode === "grades",
    annual = mode === "year";
  const data = graded ? book.grades : book.hours;
  const visible = data
    .map((r, i) => ({ r, i, name: reportSubject(year, r) }))
    .filter(({ r }) => r.term === term);
  const hasRows = annual ? book.hours.length > 0 : visible.length > 0;
  const totals = loadTotals(
    book.hours.filter((r) => r.term === term),
  );
  const {errors: problemsList, warnings} = reviewReport(book, mode, term);
  const draftNotice = !problemsList.length && warnings.length > 0 && (
    <p className="tr-warning" role="status">
      {warnings[0]} Можно скачать черновик для печати. Проценты рассчитаны от численности
      группы, а если она не указана — по внесённым результатам.
    </p>
  );
  const monthly = reportTables(book, "term", term)[0];
  const footer = "footer" in monthly ? monthly.footer : [];
  const plan = reportPlan(year, group, term);
  const titles =
    (graded ? plan?.rows : plan?.all)?.map((c: { title: string }) => c.title) ??
    [];
  const selectedTariff = tariffHint(year, group, term, subject);
  const choices = sources
    .map((s, i) => ({ ...s, i }))
    .filter((s) => s.data.term === term);
  const entry = details === null ? null : data[details];
  const alerts = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  function update(i: number, patch: Partial<Hours & Grades>) {
    const original = current.current!;
    if (graded)
      apply({
        ...original,
        grades: original.grades.map((r, j) =>
          j === i ? { ...r, ...patch } : r,
        ),
      });
    else
      apply({
        ...original,
        hours: original.hours.map((r, j) =>
          j === i ? withPlanTariff(year, { ...r, ...patch }) : r,
        ),
      });
  }
  function add(selected: Source[], manual = false) {
    const draft = current.current!;
    const existing = graded ? draft.grades : draft.hours;
    const entries = selected.map((s) => {
      if (!graded) return newReportHours(year, term, s.data.group, s.title) as Hours;
      return { ...s.data, subject: storedSubject(year, s.data) };
    });
    const next = [...existing];
    for (const row of entries) {
      const idx = next.findIndex((r) => same(year, r, row));
      if (idx < 0) next.push(row);
      else if (manual) {
        if (!window.confirm("Такая строка уже есть. Добавить ещё одну с отдельными данными?")) return;
        next.push(row);
      } else if (
        graded &&
        window.confirm(
          "Заменить показатели по " +
            row.group +
            " · " +
            row.subject +
            " данными из ведомости?",
        )
      )
        next[idx] = row;
      else if (!graded && entries.length === 1) {
        setError("Эта дисциплина уже добавлена.");
        return;
      }
    }
    if (next.length > 200) {
      setError("В годовом комплекте помещается до 200 строк каждого вида.");
      return;
    }
    apply(
      graded
        ? { ...draft, grades: next as Grades[] }
        : { ...draft, hours: next as Hours[] },
    );
    setSubject("");
    setPick(false);
  }
  async function exportFile(format: "docx" | "xlsx", both = false) {
    let draft = false;
    for (const part of both ? [1, 2] : [term]) {
      const review = reviewReport(book, mode, part);
      if (review.errors.length) {
        setError((both ? part + " семестр. " : "") + review.errors[0]);
        return;
      }
      if (review.warnings.length) draft = true;
    }
    await save();
    const active = current.current!;
    const file = await blobRequest(
      route +
        "/" +
        year +
        "/" + format + "?mode=" +
        mode +
        "&term=" +
        (both ? 0 : term) +
        "&revision=" +
        active.revision +
        (active.slot ? "&" + slotQuery(active.slot) : ""),
    );
    download(
      file,
      labels[mode] +
        " " +
        fullYear(year) +
        (active.title.trim() ? " — " + active.title.trim().replace(/[\\/:*?"<>|]/g, "-") : "") +
        (annual ? "" : both ? " — оба семестра" : " — " + term + " семестр") +
        (draft ? " — черновик" : "") +
        "." + format,
    );
  }
  const actions = (
    <>
      <Button disabled={busy || !dirty} onClick={() => run(save)}>
        <Save size={16} />
        Сохранить
      </Button>
      <Button
        disabled={busy || !hasRows}
        onClick={() => {
          setError("");
          setPreview(true);
        }}
      >
        <Eye size={16} />
        Предпросмотр
      </Button>
      <Button disabled={busy || !hasRows} onClick={() => run(() => exportFile("docx"))}>
        <Download size={16} />
        {graded && warnings.length ? "Черновик для печати (Word)" : "Скачать Word"}
      </Button>
      <Button kind="primary" disabled={busy || !hasRows}
        onClick={() => run(() => exportFile("xlsx"))}>
        <Download size={16} /> Excel для печати
      </Button>
    </>
  );
  return (
    <section className="panel teacher-report">
      <header>
        <h1>Отчёты преподавателя</h1>
        <small role="status">
          {busy
            ? "Подождите…"
            : dirty
              ? "Есть изменения"
              : book.revision == null
                ? "Новый отчёт"
                : "Сохранено"}
        </small>
        <div className="tr-actions">{actions}</div>
      </header>
      <fieldset disabled={busy}>
        <div className="tr-books">
          <label>
            Сохранённые отчёты за {fullYear(year)}
            <select aria-label="Сохранённые отчёты" disabled={!savedReports.length}
              value={book.revision === null ? "draft" : book.slot || "main"}
              onChange={e => {
                const slot = e.target.value;
                void run(() => openYear(year, slot === "main" ? "" : slot));
              }}>
              <option value="draft" disabled>Новый отчёт</option>
              {savedReports.map(item => (
                <option key={item.slot || "main"} value={item.slot || "main"}>
                  {reportName(item)}{savedReports.some(b => b.slot !== item.slot && reportName(b) === reportName(item))
                    ? " · " + (item.slot.slice(0,6) || "основной") : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Название отчёта или отделение
            <input maxLength={80} value={book.title} placeholder="Например, отделение № 1"
              onChange={e => apply({...book, title:e.target.value})} />
          </label>
          <Button kind="secondary" onClick={() => run(newReport)}>
            <Plus size={16}/> {dirty ? "Сохранить и начать новый" : "Новый отчёт"}
          </Button>
        </div>
        <small>У каждого отчёта свои часы за оба семестра, годовой итог и успеваемость. Название видно только в кабинете и имени файла.</small>
        <div className="tr-tabs">
          {(Object.keys(formats) as Mode[]).map((k) => (
            <button
              key={k}
              aria-pressed={mode === k}
              onClick={() => {
                setMode(k);
                setError("");
                setDetails(null);
              }}
            >
              {formats[k]}
            </button>
          ))}
        </div>
        <div className="tr-meta">
          <label>
            Учебный год
            <select
              aria-label="Учебный год"
              value={year}
              onChange={(e) => {
                const y = +e.target.value;
                void run(() => openYear(y));
              }}
            >
              {options.map((y) => (
                <option key={y} value={y}>
                  {fullYear(y)}
                  {years.includes(y) && y !== year ? " · сохранён" : ""}
                </option>
              ))}
            </select>
          </label>
          {!annual && (
            <label>
              Семестр
              <select
                aria-label="Семестр"
                value={term}
                onChange={(e) => {
                  setTerm(+e.target.value);
                  setError("");
                  setSubject("");
                }}
              >
                <option value={1}>I семестр</option>
                <option value={2}>II семестр</option>
              </select>
            </label>
          )}
          <label>
            ФИО преподавателя
            <input
              value={book.teacher}
              maxLength={160}
              onChange={(e) => apply({ ...book, teacher: e.target.value })}
            />
          </label>
          {mode === "term" && (
            <label>
              Секретарь
              <input
                value={book.secretary}
                maxLength={160}
                onChange={(e) => apply({ ...book, secretary: e.target.value })}
              />
            </label>
          )}
        </div>
        {!preview && !pick && alerts}
        {annual && (
          <>
            <div className="tr-summary">
              {[1, 2].map((t) => (
                <Button
                  key={t}
                  kind={t === term ? "primary" : ""}
                  onClick={() => {
                    setTerm(t);
                    setSubject("");
                    setError("");
                  }}
                >
                  {t === 1 ? "I" : "II"} семестр ·{" "}
                  {display(
                    loadTotals(book.hours.filter((r) => r.term === t)).actual,
                  ) || "—"}{" "}
                  ч <ChevronRight size={16} />
                </Button>
              ))}
              <strong>
                {annualTotal(book.hours) == null ? "Внесено" : "Всего за год"} ·{" "}
                {display(loadTotals(book.hours).actual) || "—"} ч
              </strong>
            </div>
            <p>Выберите семестр для редактирования. Изменения сразу попадут в оба отчёта.</p>
            {hasRows && annualTotal(book.hours) == null && (
              <p className="tr-warning">
                Данные за год неполные. В отчёт войдут только внесённые часы.
              </p>
            )}
            <strong>Редактирование · {term === 1 ? "I" : "II"} семестр</strong>
          </>
        )}
          <>
            <form
              className="tr-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (!group.trim() || !subject.trim()) return;
                const title = subject.trim(),
                  name = group.trim();
                const row = gradesLine(term, name, title) as Grades;
                if (
                  graded &&
                  year === currentYear &&
                  groups.some((g) => groupKey(g) === groupKey(name))
                ) {
                  void run(async () => {
                    const template = await api(
                      "/semester-sheets/template?" +
                        new URLSearchParams({
                          group: name,
                          term: String(term),
                        }),
                    );
                    row.total = template.draft.students.length;
                    add([{ title, label: "", data: row }], true);
                  });
                } else add([{ title, label: "", data: row }], true);
              }}
            >
              <label>
                Группа
                <input
                  list="report-groups"
                  onFocus={(e) => e.target.select()}
                  placeholder="Выберите группу"
                  maxLength={80}
                  value={group}
                  onChange={(e) => {
                    setGroup(e.target.value);
                    setSubject("");
                  }}
                />
              </label>
              <datalist id="report-groups">
                {groups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
              <label>
                <span className="tr-plan-label">
                  Дисциплина или вид работы
                  {!graded && selectedTariff && (
                    <span>
                      {selectedTariff.semester}-й семестр ·{" "}
                      {selectedTariff.hours} ч
                    </span>
                  )}
                </span>
                <input
                  aria-label="Дисциплина или вид работы"
                  list="report-subjects"
                  onFocus={(e) => e.target.select()}
                  maxLength={400}
                  placeholder="Предмет из плана или своё название"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </label>
              <datalist id="report-subjects">
                {[...new Set([...titles, ...special, ...activityNames])].map((s) => (
                  <option
                    key={s}
                    value={s}
                    label={
                      graded ? undefined : tariffLabel(year, group, term, s)
                    }
                  />
                ))}
              </datalist>
              <Button type="submit" disabled={!group.trim() || !subject.trim()}>
                <Plus size={16} />
                Добавить
              </Button>
              <Button
                onClick={() => {
                  setChecks([]);
                  setError("");
                  setPick(true);
                }}
              >
                <ClipboardList size={16} />
                Из ведомостей
              </Button>
            </form>
            {visible.length === 0 ? (
              <div className="tr-empty">
                <FileText size={30} />
                <strong>
                  {graded
                    ? "Добавьте результаты по дисциплине"
                    : "Добавьте первую группу и дисциплину"}
                </strong>
                <span>
                  {graded
                    ? "Можно взять оценки из своих сохранённых ведомостей или ввести количество вручную."
                    : "Укажите часы по месяцам один раз. Они войдут в семестровый и годовой отчёты."}
                </span>
              </div>
            ) : (
              <>
                <div className="tr-summary">
                  {graded ? (
                    <>
                      <strong>Дисциплин по группам · {visible.length}</strong>
                      <span>
                        Строк для проверки ·{" "}
                        {
                          visible.filter(
                            ({ r }) =>
                              !(r as Grades).total || results(r).missing,
                          ).length
                        }
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>
                        Фактически · {display(totals.actual) || "—"} ч
                      </strong>
                      <span>
                        Тарификация · {display(totals.tariff) || "—"} ч
                      </span>
                      <span>Снято · {totals.removed ?? 0} ч</span>
                      <span>По замене · {totals.replacement ?? 0} ч</span>
                      <label>
                        <input
                          type="checkbox"
                          checked={showSub}
                          onChange={(e) => setShowSub(e.target.checked)}
                        />
                        Показать замены
                      </label>
                      <label>
                        <input type="checkbox" checked={pairs} onChange={e=>setPairs(e.target.checked)} />
                        Вводить по месяцам в парах (1 пара = 2 ч)
                      </label>
                    </>
                  )}
                </div>
                {draftNotice}
                <div className="tr-scroll">
                  <table aria-label={labels[mode]}>
                    <thead>
                      <tr>
                        <th>Группа и дисциплина</th>
                        {graded ? (
                          [
                            "В группе",
                            ...gradeLabels.map((s) =>
                              s === "Н/А" ? s : "«" + s + "»",
                            ),
                            "Качество, %",
                            "Успеваемость, %",
                            "Осталось",
                          ].map((s) => <th key={s}>{s}</th>)
                        ) : (
                          <>
                            <th>Тариф, ч</th>
                            {periodMonths(term).flatMap((m) =>
                              (showSub ? monthLabels : [""]).map((s) => (
                                <th key={m + s}>
                                  {m}
                                  <small>{[s, pairs ? "пары" : "ч"].filter(Boolean).join(", ")}</small>
                                </th>
                              )),
                            )}
                            <th>Итого, ч</th>
                            <th title="Факт минус тариф с учётом замен">
                              Разница, ч
                            </th>
                          </>
                        )}
                        <th>Удалить</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visible.map(({ r, i, name }) => (
                        <tr key={i}>
                          <td>
                            <button
                              className="tr-line"
                              title={"Изменить " + r.group + " " + name}
                              onClick={() => setDetails(i)}
                            >
                              <span>
                                <strong>{r.group}</strong>
                                {name}
                              </span>
                              <Settings2 size={16} />
                            </button>
                          </td>
                          {"counts" in r ? (
                            <>
                              <td>
                                <Numeric
                                  count
                                  label={"Численность " + (i + 1)}
                                  value={r.total}
                                  change={(n) => update(i, { total: n ?? 0 })}
                                />
                              </td>
                              {r.counts.map((v, j) => (
                                <td key={j}>
                                  <Numeric
                                    count
                                    label={
                                      gradeLabels[j] + " · строка " + (i + 1)
                                    }
                                    value={v}
                                    change={(n) =>
                                      update(i, {
                                        counts: r.counts.map((x, k) =>
                                          k === j ? (n ?? 0) : x,
                                        ),
                                      })
                                    }
                                  />
                                </td>
                              ))}
                              <td>{results(r).quality || "—"}</td>
                              <td>{results(r).pass || "—"}</td>
                              <td
                                className={
                                  results(r).missing || !r.total
                                    ? "tr-warn"
                                    : ""
                                }
                              >
                                {r.total ? results(r).missing : "—"}
                              </td>
                            </>
                          ) : (
                            <>
                              <td>
                                <TariffCell
                                  row={r}
                                  index={i}
                                  year={year}
                                  update={update}
                                />
                              </td>
                              {r.months.flatMap((values, m) =>
                                values.slice(0, showSub ? 3 : 1).map((v, k) => (
                                  <td key={m + "-" + k}>
                                    <Numeric
                                      label={
                                        periodMonths(term)[m] +
                                        " · " +
                                        monthLabels[k] + (pairs ? ", пары" : ", ч") +
                                        " · строка " +
                                        (i + 1)
                                      }
                                      pairs={pairs}
                                      value={v}
                                      change={(n) =>
                                        update(i, {
                                          months: r.months.map((x, j) =>
                                            j !== m
                                              ? x
                                              : x.map((t, z) =>
                                                  z === k ? n : t,
                                                ),
                                          ),
                                        })
                                      }
                                    />
                                  </td>
                                )),
                              )}
                              <td>
                                <b>{display(loadTotals([r]).actual) || "—"}</b>
                              </td>
                              <td
                                className={
                                  loadTotals([r]).difference ? "tr-warn" : ""
                                }
                              >
                                {display(loadTotals([r]).difference) || "—"}
                              </td>
                            </>
                          )}
                          <td>
                            <button
                              className="icon-button"
                              aria-label={
                                "Удалить " + r.group + " " + name
                              }
                              onClick={() => {
                                if (
                                  window.confirm(
                                    "Удалить строку из отчёта? Исходная ведомость сохранится.",
                                  )
                                )
                                  apply(
                                    graded
                                      ? {
                                          ...book,
                                          grades: book.grades.filter(
                                            (_, j) => j !== i,
                                          ),
                                        }
                                      : {
                                          ...book,
                                          hours: book.hours.filter(
                                            (_, j) => j !== i,
                                          ),
                                        },
                                  );
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {!graded && (
                      <tfoot>
                        <tr>
                          <td>Всего, ч</td>
                          <td>{display(totals.tariff)}</td>
                          {periodMonths(term).flatMap((_, m) =>
                            monthLabels
                              .slice(0, showSub ? 3 : 1)
                              .map((_, k) => (
                                <td key={m + "-" + k}>
                                  {display(footer[2 + 3 * m + k])}
                                </td>
                              )),
                          )}
                          <td>{display(totals.actual)}</td>
                          <td>{display(totals.difference)}</td>
                          <td />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                <p>
                  {graded
                    ? "Укажите количество студентов с каждой оценкой. Качество — доля «4» и «5», успеваемость — доля «3», «4» и «5» от всей группы. Нажмите на предмет, чтобы уточнить ФИО неаттестованных студентов."
                    : "Факт включает проведённые замены. Разница считается от тарификации за вычетом снятых часов и с добавлением замен. Нажмите на предмет для настройки годового отчёта."}
                </p>
                {problemsList.length > 0 && (
                  <p className="tr-warning">
                    {problemsList[0]}
                    {problemsList.length > 1
                      ? " Ещё замечаний — " + (problemsList.length - 1)
                      : ""}
                  </p>
                )}
              </>
            )}
          </>
        {annual && hasRows && <details open className="tr-year-output">
          <summary>Итоговые таблицы за год</summary>
          <Preview book={book} mode={mode} term={term} />
        </details>}
      </fieldset>
      {pick && (
        <Modal
          title="Из моих ведомостей"
          onClose={() => {
            setPick(false);
            setError("");
          }}
        >
          <p>
            {fullYear(year)} · {term} семестр.{" "}
            {graded
              ? "Проверьте результаты без числовой оценки. В отчёт попадут фамилии только тех студентов, у которых стоит Н/А."
              : "Тариф подставится из учебного плана, если в нём указаны часы за этот семестр. Значение можно изменить в таблице."}
          </p>
          {choices.length === 0 ? (
            <p>
              За выбранный период нет сохранённых ведомостей. Можно добавить
              строки вручную.
            </p>
          ) : (
            <div className="tr-picker">
              {choices.map((s) => (
                <label key={s.i}>
                  <input
                    type="checkbox"
                    checked={checks.includes(s.i)}
                    onChange={(e) =>
                      setChecks(
                        e.target.checked
                          ? [...checks, s.i]
                          : checks.filter((n) => n !== s.i),
                      )
                    }
                  />
                  <span>
                    <b>{s.data.group}</b> · {reportSubject(year, s.data)}
                    <small>
                      {s.label}
                      {graded
                        ? " · требуют проверки — " + results(s.data).missing
                        : " · " +
                          (tariffLabel(
                            year,
                            s.data.group,
                            term,
                            s.data.subject,
                          ) || "тариф вручную")}
                    </small>
                  </span>
                </label>
              ))}
            </div>
          )}
          {alerts}
          <div className="tr-actions">
            <Button onClick={() => setPick(false)}>Отмена</Button>
            <Button
              kind="primary"
              disabled={!checks.length}
              onClick={() => add(checks.map((i) => sources[i]))}
            >
              Добавить выбранные ({checks.length})
            </Button>
          </div>
        </Modal>
      )}
      {entry && details !== null && (
        <Modal title="Строка отчёта" onClose={() => setDetails(null)}>
          <div className="tr-details">
            <label>
              Группа
              <input
                maxLength={80}
                value={entry.group}
                onChange={(e) => update(details, { group: e.target.value })}
              />
            </label>
            <label>
              Предмет в таблице
              <input
                list="report-row-titles"
                maxLength={400}
                value={entry.subject}
                onChange={(e) => update(details, {
                  subject: e.target.value,
                  ...("title" in entry &&
                  (entry.title === entry.subject || entry.title === reportSubject(year, entry))
                    ? { title: e.target.value }
                    : {}),
                })}
              />
            </label>
            {entry.subject && (entry.subject.length > 40 || entry.subject !== reportSubject(year, entry)) && (
              <small className="tr-subject-hint">{reportSubject(year, entry)}</small>
            )}
            <datalist id="report-row-titles">
              {[...new Set([...(reportPlan(year,entry.group,term)?.all??[]).map((row:{title:string})=>row.title),...activityNames])].map(s=><option key={s} value={s}/>)}
            </datalist>
            {"months" in entry ? (
              <>
                <label>
                  Раздел годового отчёта
                  <select
                    value={entry.category}
                    onChange={(e) =>
                      update(details, { category: e.target.value })
                    }
                  >
                    <option value="">Дисциплина или своё название</option>
                    {special.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                {entry.category && <small>Часы суммируются в разделе «{entry.category}».
                  Для отдельной строки со своим названием выберите «Дисциплина или своё название».</small>}
                {!entry.category && (
                  <label>
                    Полное название для годового отчёта
                    <textarea
                      value={entry.title}
                      maxLength={400}
                      onChange={(e) =>
                        update(details, { title: e.target.value })
                      }
                    />
                  </label>
                )}
                {!entry.category && entry.title !== entry.subject && (
                  <Button onClick={() => update(details, { title: entry.subject })}>
                    Использовать название из таблицы
                  </Button>
                )}
                <label>
                  Снято по прямой замене · ФИО
                  <input
                    value={entry.removed}
                    maxLength={400}
                    onChange={(e) =>
                      update(details, { removed: e.target.value })
                    }
                  />
                </label>
                <label>
                  Прочитано по замене · за кого или вакансия
                  <input
                    value={entry.replacement}
                    maxLength={400}
                    onChange={(e) =>
                      update(details, { replacement: e.target.value })
                    }
                  />
                </label>
              </>
            ) : (
              <label>
                ФИО неаттестованных студентов
                <textarea
                  value={entry.absent}
                  maxLength={8000}
                  onChange={(e) =>
                    update(details, { absent: e.target.value })
                  }
                />
              </label>
            )}
            <Button kind="primary" onClick={() => setDetails(null)}>
              Готово
            </Button>
          </div>
        </Modal>
      )}
      {preview && (
        <Modal
          title="Предпросмотр отчёта"
          wide
          onClose={() => setPreview(false)}
        >
          <Preview book={book} mode={mode} term={term} />
          {draftNotice}
          {alerts}
          <div className="tr-actions">
            {!annual && data.some((r) => r.term !== term) && (
              <>
                <Button disabled={busy} onClick={() => run(() => exportFile("docx", true))}>
                  <Download size={16} /> Оба семестра в Word
                </Button>
                <Button disabled={busy} onClick={() => run(() => exportFile("xlsx", true))}>
                  <Download size={16} /> Оба семестра в Excel
                </Button>
              </>
            )}
            <Button onClick={() => setPreview(false)}>
              Вернуться к редактированию
            </Button>
            <Button
              disabled={busy}
              onClick={() => run(() => exportFile("docx"))}
            >
              <Download size={16} />
              {graded && warnings.length ? "Черновик для печати (Word)" : "Скачать Word"}
            </Button>
            <Button kind="primary" disabled={busy} onClick={() => run(() => exportFile("xlsx"))}>
              <Download size={16} /> Excel для печати
            </Button>
          </div>
        </Modal>
      )}
    </section>
  );
}
