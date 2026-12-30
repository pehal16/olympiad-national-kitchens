import { useEffect, useState } from "react";
import { Download, Eye, Users, RefreshCw } from "lucide-react";
import { api, blobRequest, download } from "./api";
import { semesterYear } from "../shared/semester-sheet.mjs";
import { groupKey } from "../shared/grade-roster.mjs";

type Teacher = { id: string; login: string; name: string; active: boolean };
type Grant = { userId: string; group: string; year: string; revision: number };
type Access = {
  teachers: Teacher[];
  groups: string[];
  grants: Grant[];
  year: string;
};
type Item = {
  id: string;
  revision: number;
  group: string;
  year: string;
  term: number;
  curator: string;
  count: number;
};
export type Printable = {
  group: string;
  year: string;
  term: number;
  curator: string;
  students: {
    name: string;
    academic: string;
    orphan: string;
    disability: string;
    note: string;
  }[];
};
const path = "/scholarships";
export type ScholarshipFormat = "word" | "form" | "xlsx";
export type DownloadScholarship = (format: ScholarshipFormat) => void;
export function scholarshipFilename(
  sheet: { group: string; year: string; term: number },
  format: ScholarshipFormat,
) {
  const title = "Стипендия " + sheet.group + " " + sheet.year.replace("/", "-") +
    " " + sheet.term + " семестр";
  return title + (format === "xlsx" ? ".xlsx" : format === "form" ? " — бланк.docx" : ".docx");
}
const key = (g: string) => groupKey(g).replace(/^ТИК26$/u, "1ТИК26");
const groupSort = (a: string, b: string) =>
  a.localeCompare(b, "ru", { numeric: true });
const label = (teacher?: Teacher) =>
  teacher ? teacher.name + " (" + teacher.login + ")" : "Кабинет недоступен";
export function ScholarshipDesk({
  access,
  preview,
}: {
  access: boolean;
  preview: (s: Printable, downloadForm: DownloadScholarship) => void;
}) {
  const [people, setPeople] = useState<Access>(),
    [items, setItems] = useState<Item[]>([]);
  const [group, setGroup] = useState(""),
    [userId, choose] = useState(""),
    [year, setYear] = useState("");
  const [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [message, notice] = useState("");
  async function load() {
    if (access) {
      const data = await api(path + "/access");
      setPeople(data);
      setYear((old) => old || data.year);
    } else setItems(await api(path + "/shared"));
  }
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
  useEffect(() => {
    void run(load);
  }, []);
  const teachers = people?.teachers ?? [];
  const byId = (id: string) => teachers.find((t) => t.id === id);
  const normalized = semesterYear(year);
  const active = people?.grants.find(
    (x) =>
      key(x.group) === key(group) &&
      x.userId === userId &&
      x.year === normalized,
  );
  function change(grant: Grant, enabled: boolean) {
    if (
      !window.confirm(
        (enabled
          ? "Открыть просмотр и скачивание готовых стипендиальных бланков"
          : "Закрыть доступ к готовым бланкам") +
          " группы " +
          grant.group +
          " за " +
          grant.year +
          " для " +
          label(byId(grant.userId)) +
          "?",
      )
    )
      return;
    void run(async () => {
      await api(path + "/access", { ...grant, enabled }, "PUT");
      await load();
      notice(enabled ? "Доступ открыт" : "Доступ отозван");
    });
  }
  function downloadForm(item: Item, format: ScholarshipFormat) {
    void run(async () => {
      const blob = await blobRequest(
        path + "/shared/" + item.id + (format === "xlsx" ? "/xlsx" : "/word") +
          "?revision=" + item.revision + (format === "form" ? "&formOnly=1" : ""),
      );
      download(blob, scholarshipFilename(item, format));
    });
  }
  const groups = [...new Set(items.map((x) => x.group))].sort(groupSort);
  return (
    <section className="panel stipend-directory">
      <div className="stipend-tools">
        <h2>{access ? "Доступ преподавателям" : "Готовые бланки"}</h2>
        <button
          className="button"
          disabled={busy}
          onClick={() => void run(load)}
        >
          <RefreshCw size={15} />
          Обновить
        </button>
      </div>
      {error && (
        <p role="alert" className="apply-error">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {access && people && (
        <>
          <p className="muted">
            Выбранный преподаватель сможет видеть и скачивать все готовые бланки
            группы за указанный учебный год, включая социальные отметки.
            Редактирование доступно только автору.
          </p>
          <div className="stipend-grid">
            <label>
              Преподаватель
              <select value={userId} onChange={(e) => choose(e.target.value)}>
                <option value="">Выберите преподавателя</option>
                {teachers
                  .filter((t) => t.active)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {label(t)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Группа
              <select
                aria-label="Группа для доступа"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                <option value="">Выберите группу</option>
                {people.groups.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
            </label>
            <label>
              Учебный год
              <input
                placeholder="2026/27"
                maxLength={9}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </label>
            <button
              className="button primary"
              disabled={!group || !userId || !normalized || !!active || busy}
              onClick={() =>
                change({ group, userId, year: normalized, revision: 0 }, true)
              }
            >
              <Users size={16} />
              {active ? "Уже открыт" : "Открыть доступ"}
            </button>
          </div>
          <h3>Кому открыт доступ · {people.grants.length}</h3>
          {people.grants.map((g) => (
            <div
              className="stipend-entry"
              key={[g.userId, g.group, g.year].join(":")}
            >
              <strong>
                {g.group} · {g.year}
              </strong>
              <span>{label(byId(g.userId))}</span>
              <button
                className="button"
                disabled={busy}
                onClick={() => change(g, false)}
              >
                Отозвать
              </button>
            </div>
          ))}
        </>
      )}
      {!access && (
        <>
          <p className="muted">
            Здесь собраны ваши готовые списки и бланки групп, к которым у вас
            есть доступ.
          </p>
          {!!items.length && (
            <div className="stipend-grid">
              <label>
                Группа
                <select
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                >
                  <option value="">Все доступные группы</option>
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {!busy && !error && !items.length && (
            <p>Пока нет доступных бланков.</p>
          )}
          {items
            .filter((x) => !group || group === x.group)
            .map((item) => (
              <div key={item.id} className="stipend-entry">
                <strong>
                  {item.group} · {item.year} · {item.term} семестр
                </strong>
                <span>
                  {item.curator} · {item.count} чел.
                </span>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () =>
                      preview(
                        await api(
                          path +
                            "/shared/" +
                            item.id +
                            "?revision=" +
                            item.revision,
                        ),
                        (format) => downloadForm(item, format),
                      ),
                    )
                  }
                >
                  <Eye size={16} />
                  Открыть
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => downloadForm(item, "word")}
                >
                  <Download size={16} />
                  Word
                </button>
              </div>
            ))}
        </>
      )}
    </section>
  );
}
