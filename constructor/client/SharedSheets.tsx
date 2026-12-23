import { useEffect, useState } from "react";
import { api } from "./api";
import { Button, Input, Modal, Select } from "./ui";
import { missingForPublication } from "../shared/sheet-completion.mjs";

import { groupKey } from "../shared/grade-roster.mjs";
import { semesterYear } from "../shared/semester-sheet.mjs";

type Kind = "grade" | "semester";
type RecordInfo = {
  id: string;
  kind: Kind;
  group: string;
  title: string;
  date: string;
  teacher: string;
  subject: string;
};
type Detail = RecordInfo & {
  specialty: string;
  columns: string[];
  rows: (string | number)[][];
};

export function PublishSheet({
  kind,
  sheet,
  dirty,
  busy,
  change,
}: {
  kind: Kind;
  sheet: any;
  dirty: boolean;
  busy: boolean;
  change: (publish: boolean) => Promise<void>;
}) {
  const missing = missingForPublication(kind, sheet);
  const shared = !!sheet.published && !dirty;
  return (
    <div className="sheet-publication sheet-buttons">
      <Button
        kind={shared ? "secondary" : ""}
        disabled={busy || (!shared && missing.length > 0)}
        onClick={() => change(!shared)}
      >
        {shared ? "Вернуть в черновики" : "Готово"}
      </Button>
      {shared ? (
        <span>
          Доступна куратору группы. Сохранение изменений вернёт её в черновики.
        </span>
      ) : (
        <span>«Готово» сохранит ведомость и откроет её куратору группы.</span>
      )}
      {dirty && sheet.published && (
        <span>До сохранения видна предыдущая версия.</span>
      )}
      {!shared && missing.length > 0 && (
        <details>
          <summary>Что заполнить ({missing.length})</summary>
          <p>{missing.join(", ")}.</p>
        </details>
      )}
    </div>
  );
}

type Assignment = {
  group: string;
  year: string;
  userId: string;
  revision: number;
};
type Directory = {
  users: { id: string; name: string; login: string }[];
  groups: string[];
  year: string;
  assignments: Assignment[];
};
function Curators({ refresh }: { refresh: () => Promise<void> }) {
  const [data, setData] = useState<Directory>();
  const [year, setYear] = useState("");
  const [group, setGroup] = useState("");
  const [userId, setUser] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const key = (s: string) => groupKey(s).replace(/^ТИК26$/u, "1ТИК26");
  const find = (g: string, y: string) =>
    data?.assignments.find(
      (a) => key(a.group) === key(g) && a.year === semesterYear(y),
    );
  const active = find(group, year);
  function choose(g: string, y: string) {
    setGroup(g);
    setYear(y);
    setUser(find(g, y)?.userId || "");
    setNotice("");
  }
  const label = (u: Directory["users"][number]) =>
    u.name + " (" + u.login + ")";
  async function load() {
    const result: Directory = await api("/shared-sheets/curators");
    setData(result);
    return result;
  }
  useEffect(() => {
    void load()
      .then((d) => setYear(d.year))
      .catch((e) => setNotice(e.message));
  }, []);
  async function update(next: string) {
    setBusy(true);
    try {
      await api(
        "/shared-sheets/curators",
        {
          group,
          year: semesterYear(year),
          userId: next,
          revision: active?.revision ?? null,
        },
        "PUT",
      );
      setData(undefined);
      await load();
      await refresh();
      setUser(next);
      setNotice(
        next
          ? "Куратор назначен на " + semesterYear(year) + " учебный год."
          : "Доступ к ведомостям группы закрыт.",
      );
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="sheet-publication">
      <summary>Кураторы групп</summary>
      <p>
        Выберите аккаунт куратора один раз на учебный год. Замена куратора
        закроет прежнему доступ к оригиналам.
      </p>
      {notice && <p role="status">{notice}</p>}
      {data ? (
        <fieldset className="curator-setup" disabled={busy}>
          <div className="two">
            <Input
              label="Учебный год"
              value={year}
              onChange={(y: string) => choose(group, y)}
            />
            <Input
              label="Группа куратора"
              list="curator-groups"
              value={group}
              onChange={(g: string) => choose(g, year)}
            />
            <datalist id="curator-groups">
              {data.groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>
          <Select
            label="Аккаунт куратора"
            value={userId}
            onChange={setUser}
            options={[
              ["", "Выберите преподавателя"],
              ...data.users.map((u) => [u.id, label(u)]),
            ]}
          />
          <div className="sheet-buttons">
            <Button
              disabled={
                !group.trim() ||
                !semesterYear(year) ||
                !userId ||
                active?.userId === userId
              }
              onClick={() => update(userId)}
            >
              {active ? "Заменить куратора" : "Назначить куратора"}
            </Button>
            {active && (
              <Button kind="secondary" onClick={() => update("")}>
                Снять назначение
              </Button>
            )}
          </div>
          {data.assignments.map((a) => {
            const u = data.users.find((u) => u.id === a.userId);
            return (
              <div className="sheet-buttons" key={a.group + a.year}>
                <strong>
                  {a.group} · {a.year}
                </strong>
                <span>{u ? label(u) : "Аккаунт отключён"}</span>
                <Button
                  kind="secondary"
                  onClick={() => choose(a.group, a.year)}
                >
                  Изменить
                </Button>
              </div>
            );
          })}
        </fieldset>
      ) : (
        <Button
          onClick={async () => {
            const d = await load();
            setYear(d.year);
          }}
        >
          Обновить назначения
        </Button>
      )}
    </details>
  );
}

export default function SharedSheets({ owner }: { owner: boolean }) {
  const [list, setList] = useState<RecordInfo[]>([]);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setList(await api("/shared-sheets"));
    } catch {
      setList([]);
      setError("Не удалось загрузить ведомости.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const items = list.filter(
    (s) =>
      (!kind || s.kind === kind) &&
      [s.group, s.teacher, s.subject, s.title, s.date]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="panel shared-register">
      <h1>Готовые ведомости</h1>
      <p>
        Здесь видны ваши готовые ведомости и результаты групп, за которыми вы
        закреплены как куратор.
      </p>
      {owner && <Curators refresh={refresh} />}
      <div className="two">
        <Input
          label="Группа, предмет или преподаватель"
          value={query}
          onChange={setQuery}
        />
        <Select
          label="Раздел"
          value={kind}
          onChange={setKind}
          options={[
            ["", "Все ведомости"],
            ["grade", "Аттестационные"],
            ["semester", "Семестровые"],
          ]}
        />
      </div>
      <Button disabled={loading} onClick={refresh}>
        Обновить
      </Button>
      {error && <p role="alert">{error}</p>}
      {!error && !items.length && (
        <p>
          {loading
            ? "Загружаем…"
            : "Нет доступных ведомостей по этому запросу."}
        </p>
      )}
      {items.map((s) => (
        <article className="teacher-row" key={s.id}>
          <strong>
            {s.group} · {s.title} · {s.date}
          </strong>
          <p>{[s.subject, s.teacher].filter(Boolean).join(" · ")}</p>
          <Button
            onClick={async () =>
              setDetail(await api("/shared-sheets/" + s.kind + "/" + s.id))
            }
          >
            Посмотреть
          </Button>
        </article>
      ))}
      {detail && (
        <Modal
          wide
          title={detail.group + " · " + detail.title}
          onClose={() => setDetail(null)}
        >
          <p>
            {[detail.date, detail.specialty, detail.subject, detail.teacher]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="shared-grid">
            <table>
              <thead>
                <tr>
                  <th>Студент</th>
                  {detail.columns.map((s, i) => (
                    <th key={i}>{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {detail.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((v, j) => (
                      <td key={j}>{v}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button kind="secondary" onClick={() => setDetail(null)}>
            Закрыть просмотр
          </Button>
        </Modal>
      )}
    </section>
  );
}
