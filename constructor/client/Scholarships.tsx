import { useEffect, useRef, useState } from "react";
import { StudentPosition } from "./StudentPosition";
import { Download, Eye, Plus, Save, Trash2, X } from "lucide-react";
import { api, blobRequest, download } from "./api";
import { newStudent, result } from "../shared/scholarships.mjs";
import {
  ScholarshipDesk, scholarshipFilename,
  type Printable, type DownloadScholarship, type ScholarshipFormat,
} from "./ScholarshipDesk";
import { rosterPath, type GradeRoster } from "./GradeRosterEditor";
import {
  rosterAdditions,
  hasFullStudentName,
} from "../shared/grade-roster.mjs";
import { semesterCourse } from "../shared/semester-sheet.mjs";
import "./scholarships.css";

type Row = ReturnType<typeof newStudent>;
type Sheet = {
  id?: string;
  published?: boolean;
  revision?: number;
  year: string;
  term: number;
  course: string;
  program: string;
  group: string;
  curator: string;
  source: string;
  expected: number;
  students: Row[];
};
type Source = {
  id: string;
  year: string;
  term: number;
  label?: string;
  curator: string;
};
type Options = {
  groups: string[];
  sheets: (Source & { group: string; count: number })[];
};
const route = "/scholarships";
const signs = [
  ["", "Пусто"],
  ["+", "+"],
  ["-", "−"],
];
function Sign({
  value,
  onChange,
  label,
  auto,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  auto?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {auto !== undefined && <option value="auto">Авто {auto || "·"}</option>}
      {signs.map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </select>
  );
}

function Preview({
  s,
  close,
  downloadForm,
}: {
  s: Printable;
  close: () => void;
  downloadForm: DownloadScholarship;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="stipend-dialog" onClose={close}>
      <div className="stipend-tools">
        <strong>Предпросмотр</strong>
        <button className="button primary" onClick={() => downloadForm("xlsx")}>
          <Download size={16} /> Excel для печати
        </button>
        <button className="button" onClick={() => downloadForm("form")}>
          <Download size={16} /> Бланк Word
        </button>
        <button className="button" onClick={() => downloadForm("word")}>
          <Download size={16} /> Word с памяткой
        </button>
        <button className="button" aria-label="Закрыть" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <div className="stipend-scroll">
        <section className="stipend-paper">
          <strong>
            СПИСОК ДЛЯ НАЗНАЧЕНИЯ СТИПЕНДИИ
            <br />
            НА {s.term} СЕМЕСТР {s.year.slice(0, 4)}-
            {Number(s.year.slice(0, 4)) + 1} уч. года
            <br />
            ГРУППА {s.group}
          </strong>
          <table>
            <colgroup>
              {[4, 27, 11, 21, 20, 17].map((n) => (
                <col key={n} style={{ width: n + "%" }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th rowSpan={2}>
                  №<br />
                  П/П
                </th>
                <th rowSpan={2}>ФИО</th>
                <th rowSpan={2}>
                  Академ.
                  <br />
                  стипендия
                </th>
                <th colSpan={2}>Социальная стипендия</th>
                <th>
                  Примечания
                  <br />
                  (н/а, отличник, отказ от стипендии)
                </th>
              </tr>
              <tr>
                <th>Сирота/ оставшийся без попечения родителей</th>
                <th>
                  Инвалидность с детства/ инвалид 1-2 группы/инвалид вследствие
                  военной травмы
                </th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {s.students.map((r, i) => {
                return (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{r.name}</td>
                    <td>{r.academic}</td>
                    <td>{r.orphan}</td>
                    <td>{r.disability}</td>
                    <td>{r.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p>
            Куратор:　　　 {s.curator || "__________________"}{" "}
            ___________________________
          </p>
        </section>
      </div>
      <p className="muted">
        В Excel и в «Бланке Word» печатается только ведомость с подписью куратора.
      </p>
    </dialog>
  );
}
import {ChefTools} from "./ChefSlot";
import {ChefCreate} from "./ChefSheet";
export default function Scholarships({
  registerFlush,
  owner,
}: {
  owner: boolean;
  registerFlush: (f: (() => Promise<void>) | null) => void;
}) {
  const [tab, setTab] = useState<"personal" | "shared" | "access">("personal");
  const [reader, openReader] = useState<{
    s: Printable;
    downloadForm: DownloadScholarship;
  } | null>(null);
  const [s, set] = useState<Sheet | null>(null),
    [options, update] = useState<Options>({ groups: [], sheets: [] });
  const [busy, lock] = useState(false),
    [dirty, mark] = useState(false),
    [message, notice] = useState(""),
    [error, warn] = useState("");
  const [group, choose] = useState(""),
    [sources, setSources] = useState<Source[]>([]),
    [selected, select] = useState("");
  const [unmatched, review] = useState<{ name: string }[]>([]),
    [preview, show] = useState(false);
  const refresh = async () => update(await api(route));
  useEffect(() => {
    void refresh().catch((e) => warn(e.message));
  }, []);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    warn("");
    notice("");
    try {
      await fn();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      lock(false);
    }
  }
  async function save() {
    if (!s) return;
    const saved = await api(route, s);
    set(saved);
    mark(false);
    notice("Сохранено в вашем кабинете");
    await refresh();
  }
  useEffect(() => {
    if (!dirty && !busy) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", before);
    registerFlush(async () => {
      if (busy) throw Error("Дождитесь завершения операции.");
      if (dirty) await save();
    });
    return () => {
      window.removeEventListener("beforeunload", before);
      registerFlush(null);
    };
  }, [s, dirty, busy, registerFlush]);
  function edit(patch: Partial<Sheet>) {
    if (s) {
      set({ ...s, ...patch });
      mark(true);
      notice("");
      warn("");
    }
  }
  function row(i: number, patch: Partial<Row>) {
    if (s)
      edit({
        students: s.students.map((r, j) => (j === i ? { ...r, ...patch } : r)),
      });
  }
  function reset(draft: Sheet | null) {
    set(draft);
    mark(false);
    setSources([]);
    review([]);
    select("");
    choose(draft?.group || "");
    notice("");
    warn("");
  }
  function switchOK() {
    return (
      !dirty ||
      window.confirm(
        "Заменить текущий список? Несохранённые изменения будут потеряны.",
      )
    );
  }
  function prepare(g: string, src = "") {
    if (!g.trim() || !switchOK()) return;
    void run(async () => {
      const response = await api(
        route +
          "/prepare?" +
          new URLSearchParams({ group: g.trim(), source: src }),
      );
      reset(response.sheet);
      select(response.selected);
      setSources(response.sources);
      review(response.unmatched);
      notice(
        response.sheet.source &&
          response.sheet.students.some((r: Row) => r.marks)
          ? "Отметки рассчитаны по семестровой ведомости. Проверьте их перед печатью."
          : response.sheet.source
            ? "Нет однозначных совпадений ФИО. Проверьте строки вручную."
            : response.sources.length
              ? "Выберите семестровую ведомость или расставьте знаки вручную."
              : "Готовых семестровых по этой группе нет. Поставьте знаки вручную.",
      );
    });
  }
  async function appendRoster() {
    if (!s) return;
    const record: GradeRoster = await api(rosterPath(s.group, undefined, true));
    const names = rosterAdditions(
      s.students.map((r) => r.name),
      record.names,
    );
    if (names.length)
      edit({
        students: [...s.students, ...names.map((name) => newStudent(name))],
      });
    notice(
      !record.names.length
        ? "Списка группы нет. Добавьте студентов вручную."
        : names.length
          ? "Добавлено студентов — " + names.length + ". Проверьте отметки."
          : "Все студенты группы уже в списке.",
    );
  }
  function publish() {
    if (!s) return;
    const withdraw = !!s.published && !dirty;
    if (
      !window.confirm(
        withdraw
          ? "Скрыть бланк из готовых списков?"
          : "Сохранить и открыть готовый бланк владельцу и преподавателям с доступом к этой группе за " +
              s.year +
              "? Они увидят социальные отметки и смогут скачать Word.",
      )
    )
      return;
    void run(async () => {
      const saved = dirty || !s.id ? await api(route, s) : s;
      set(saved);
      mark(false);
      const published = await api(
        route + "/" + saved.id + "/publication",
        { published: !withdraw, revision: saved.revision },
        "PUT",
      );
      set(published);
      await refresh();
      notice(
        withdraw
          ? "Бланк возвращён в черновики."
          : "Бланк доступен в разделе «Готовые бланки».",
      );
    });
  }
  function downloadForm(format: ScholarshipFormat) {
    if (s)
      void run(async () => {
        const suffix = format === "xlsx" ? "/xlsx" :
          format === "form" ? "/word?formOnly=1" : "/word";
        const file = await blobRequest(route + suffix, s);
        download(file, scholarshipFilename(s, format));
      });
  }
  const outcomes = s?.students.map((r) => result(s, r)) ?? [];
  const count = outcomes.filter((r) => r.academic === "+").length;
  const missing = outcomes.filter((r) => !r.academic).length;
  const short =
    s?.students.filter((r) => !hasFullStudentName(r.name)).length ?? 0;
  return (
    <div className="stipend">
      <ChefTools>
        {tab==="personal" ? <ChefCreate mode="scholarship" groups={options.groups} busy={busy}
          prepare={({group})=>prepare(group)}/> : <p>Для создания ведомости откройте «Мои списки».</p>}
      </ChefTools>
      <div className="stipend-tools">
        <h1>Стипендии</h1>
        <nav aria-label="Списки на стипендию" className="stipend-tabs">
          <button
            disabled={busy}
            aria-pressed={tab === "personal"}
            onClick={() => setTab("personal")}
          >
            Мои списки
          </button>
          <button
            disabled={busy}
            aria-pressed={tab === "shared"}
            onClick={() => setTab("shared")}
          >
            Готовые бланки
          </button>
          {owner && (
            <button
              disabled={busy}
              aria-pressed={tab === "access"}
              onClick={() => setTab("access")}
            >
              Доступ преподавателям
            </button>
          )}
        </nav>
      </div>
      {tab !== "personal" ? (
        <ScholarshipDesk
          key={tab}
          access={tab === "access"}
          preview={(s, downloadForm) => openReader({ s, downloadForm })}
        />
      ) : (
        <>
          <div className="stipend-tools">
            <select
              aria-label="Сохранённые списки"
              disabled={busy}
              value={s?.id || ""}
              onChange={(e) => {
                const id = e.target.value;
                if (switchOK())
                  void run(async () =>
                    reset(id ? await api(route + "/" + id) : null),
                  );
              }}
            >
              <option value="">Мои списки ({options.sheets.length})</option>
              {options.sheets.map((x, i) => (
                <option key={x.id} value={x.id}>
                  {x.group} · {x.year} · {x.term} сем. · {x.count} чел. · №{" "}
                  {options.sheets.length - i}
                </option>
              ))}
            </select>
            <button
              className="button"
              disabled={busy}
              onClick={() => {
                if (switchOK()) reset(null);
              }}
            >
              <Plus size={16} />
              Новый список
            </button>
            {s?.id && (
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  if (confirm("Удалить этот список из вашего кабинета?"))
                    void run(async () => {
                      await api(
                        route + "/" + s.id,
                        { revision: s.revision },
                        "DELETE",
                      );
                      reset(null);
                      await refresh();
                    });
                }}
              >
                <Trash2 size={16} />
                Удалить
              </button>
            )}
          </div>
          <fieldset disabled={busy}>
            <section className="panel stipend-setup">
              <div className="stipend-grid">
                <label>
                  Группа
                  <select
                    aria-label="Группа"
                    value={s?.group || ""}
                    onChange={(e) => prepare(e.target.value)}
                  >
                    <option disabled value="">
                      Выберите группу
                    </option>
                    {Array.from(
                      new Set([...options.groups, ...(s ? [s.group] : [])]),
                    ).map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                </label>
                {!s && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      prepare(group);
                    }}
                  >
                    <label>
                      Другая группа
                      <input
                        maxLength={80}
                        value={group}
                        placeholder="Введите название"
                        onChange={(e) => choose(e.target.value)}
                      />
                    </label>
                    <button
                      type="submit"
                      className="button"
                      disabled={!group.trim()}
                    >
                      Открыть
                    </button>
                  </form>
                )}
                {s && (
                  <>
                    {sources.length > 0 && (
                      <label>
                        Источник данных
                        <select
                          value={selected}
                          onChange={(e) => prepare(s.group, e.target.value)}
                        >
                          <option value="manual">Заполнить вручную</option>
                          {sources.map((v, i) => (
                            <option key={v.id} value={v.id}>
                              {v.year} · {v.term} сем.
                              {sources.length > 1
                                ? " · № " +
                                  (i + 1) +
                                  " · " +
                                  (v.label || v.curator)
                                : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Вид программы
                      <select
                        value={s.program}
                        onChange={(e) => edit({ program: e.target.value })}
                      >
                        <option value="">Выберите</option>
                        <option value="profession">Профессия</option>
                        <option value="specialty">Специальность</option>
                      </select>
                    </label>
                    <label>
                      Назначить на семестр
                      <select
                        value={s.term}
                        onChange={(e) => edit({ term: Number(e.target.value) })}
                      >
                        <option value={1}>Первый</option>
                        <option value={2}>Второй</option>
                      </select>
                    </label>
                    <label>
                      Учебный год
                      <input
                        value={s.year}
                        maxLength={9}
                        onChange={(e) =>
                          edit({
                            year: e.target.value,
                            course: semesterCourse(s.group, e.target.value),
                          })
                        }
                      />
                    </label>
                    <label>
                      Курс
                      <select
                        value={s.course}
                        onChange={(e) => edit({ course: e.target.value })}
                      >
                        <option value="">Выберите</option>
                        {[1, 2, 3, 4, 5, 6].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Куратор
                      <input
                        value={s.curator}
                        maxLength={160}
                        onChange={(e) => edit({ curator: e.target.value })}
                        placeholder="Фамилия И. О."
                      />
                    </label>
                  </>
                )}
              </div>
              {!s && (
                <p className="muted">
                  Выберите группу. Студенты подставятся из списка колледжа, а
                  отметки — из доступной вам готовой семестровой ведомости.
                </p>
              )}
              {s && (
                <p className="muted">
                  {s.source ? "Источник — " + s.source + ". " : ""}
                  {s.program === "profession"
                    ? "Для профессии допускаются тройки."
                    : s.program === "specialty"
                      ? "Для специальности нужны четвёрки и пятёрки."
                      : "Уточните вид программы."}{" "}
                  Это подсказки для проверки. Изменения остаются в вашем списке.
                </p>
              )}
              {message && <p role="status">{message}</p>}
              {error && (
                <p className="apply-error" role="alert">
                  {error}
                </p>
              )}
              {unmatched.length > 0 && (
                <details>
                  <summary>
                    Не сопоставлены со списком группы — {unmatched.length}.
                    Проверьте вручную
                  </summary>
                  {unmatched.map((x, i) => (
                    <p key={i}>{x.name}</p>
                  ))}
                </details>
              )}
            </section>
            {s && (
              <section className="panel stipend-data">
                <div className="stipend-tools">
                  <strong>Студенты · {s.students.length}</strong>
                  <span>
                    «+» {count} · без отметки {missing}
                  </span>
                  <button
                    className="button"
                    onClick={() => {
                      if (s.students.length >= 200) {
                        warn("В одном списке может быть до 200 студентов.");
                        return;
                      }
                      edit({ students: [...s.students, newStudent()] });
                      requestAnimationFrame(() =>
                        document
                          .querySelector<HTMLInputElement>(
                            ".stipend-data tbody tr:last-child input",
                          )
                          ?.focus(),
                      );
                    }}
                  >
                    <Plus size={16} />
                    Добавить студента
                  </button>
                  <button
                    className="button"
                    onClick={() => void run(appendRoster)}
                  >
                    Дополнить из группы
                  </button>
                  <button
                    className="button"
                    onClick={publish}
                    disabled={!s.students.length}
                  >
                    {s.published && !dirty ? "Вернуть в черновики" : "Готово"}
                  </button>
                  <button className="button" onClick={() => void run(save)}>
                    <Save size={16} />
                    {dirty ? "Сохранить изменения" : "Сохранить"}
                  </button>
                  <div className="stipend-exports">
                    <button className="button" disabled={!s.students.length}
                      onClick={() => show(true)}>
                      <Eye size={16} /> Предпросмотр
                    </button>
                    <button className="button" disabled={!s.students.length}
                      onClick={() => downloadForm("word")}>
                      <Download size={16} /> Word с памяткой
                    </button>
                    <button className="button primary" disabled={!s.students.length}
                      onClick={() => downloadForm("xlsx")}>
                      <Download size={16} /> Excel для печати
                    </button>
                  </div>
                </div>
                <p className="muted">
                  {s.published
                    ? dirty
                      ? "Сохранение изменений скроет бланк до повторного нажатия «Готово». "
                      : "Бланк открыт для просмотра. "
                    : "Черновик виден только вам. "}
                  Знаки можно изменить вручную. Социальные основания укажите по
                  документам.
                  {!!short && " Строк с неполными ФИО — " + short + "."}
                  {s.course === "1" &&
                    s.term === 1 &&
                    s.students.some((r) => r.orphan === "+") &&
                    " По памятке для сирот в первом семестре первого курса указывают только социальную стипендию."}
                </p>
                <datalist id="stipend-notes">
                  {["отличник", "н/а", "отказ от стипендии"].map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
                <div className="stipend-scroll">
                  <table className="stipend-table">
                    <thead>
                      <tr>
                        {[
                          "№",
                          "ФИО студента",
                          "Академ.",
                          "Сирота / без попечения",
                          "Инвалидность",
                          "Примечания",
                          "",
                        ].map((k) => (
                          <th key={k}>{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {s.students.map((r, i) => {
                        const v = outcomes[i],
                          n = " " + (i + 1);
                        return (
                          <tr key={i}>
                            <td>
                              <StudentPosition rows={s.students} index={i}
                                change={students => edit({students})} />
                            </td>
                            <td>
                              <input
                                aria-label={"ФИО" + n}
                                maxLength={160}
                                value={r.name}
                                onChange={(e) =>
                                  row(i, { name: e.target.value })
                                }
                              />
                            </td>
                            <td
                              title={v.reason}
                              className={
                                v.academic === "+"
                                  ? "stipend-yes"
                                  : v.academic
                                    ? ""
                                    : "stipend-check"
                              }
                            >
                              <Sign
                                label={"Академическая" + n}
                                value={r.academic}
                                auto={r.academic === "auto" ? v.academic : ""}
                                onChange={(academic) => row(i, { academic })}
                              />
                            </td>
                            <td>
                              <Sign
                                label={"Сирота" + n}
                                value={r.orphan}
                                onChange={(orphan) => row(i, { orphan })}
                              />
                            </td>
                            <td>
                              <Sign
                                label={"Инвалидность" + n}
                                value={r.disability}
                                onChange={(disability) =>
                                  row(i, { disability })
                                }
                              />
                            </td>
                            <td>
                              <div className="stipend-note">
                                <input
                                  aria-label={"Примечание" + n}
                                  value={v.note}
                                  placeholder="Выберите или введите"
                                  list="stipend-notes"
                                  maxLength={200}
                                  onChange={(e) =>
                                    row(i, {
                                      autoNote: false,
                                      note: e.target.value,
                                    })
                                  }
                                />
                                {!r.autoNote && (
                                  <button
                                    title="Вернуть автоматическое примечание"
                                    aria-label={"Вернуть автопримечание" + n}
                                    onClick={() =>
                                      row(i, { autoNote: true, note: "" })
                                    }
                                  >
                                    ↺
                                  </button>
                                )}
                              </div>
                            </td>
                            <td>
                              <button
                                title="Удалить студента"
                                aria-label={"Удалить студента" + n}
                                onClick={() => {
                                  if (
                                    !r.name ||
                                    confirm(
                                      "Убрать студента из этого списка? Список группы не изменится.",
                                    )
                                  )
                                    edit({
                                      students: s.students.filter(
                                        (_, j) => j !== i,
                                      ),
                                    });
                                }}
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!s.students.length && (
                  <p>Студенты не найдены. Добавьте их кнопкой «Добавить».</p>
                )}
              </section>
            )}
          </fieldset>
        </>
      )}
      {reader && (
        <Preview
          s={reader.s}
          close={() => openReader(null)}
          downloadForm={(format) => {
            openReader(null);
            reader.downloadForm(format);
          }}
        />
      )}
      {preview && s && (
        <Preview
          s={{
            ...s,
            students: s.students.map((r, i) => ({ ...r, ...outcomes[i] })),
          }}
          close={() => show(false)}
          downloadForm={(format) => {
            show(false);
            downloadForm(format);
          }}
        />
      )}
    </div>
  );
}
