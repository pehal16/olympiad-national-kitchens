import { useCallback, useEffect, useRef, useState } from "react";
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
          Доступна куратору группы и владельцу платформы. Сохранение изменений
          вернёт её в черновики.
        </span>
      ) : (
        <span>
          Полностью заполненная ведомость получит статус «Готово» при выборе{" "}
          {kind === "grade"
            ? "«PDF для печати»"
            : "«Excel для печати» в предпросмотре"}
          . Оценки увидят куратор и владелец платформы.
        </span>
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

type GroupEntry = Omit<RecordInfo, "group" | "id"> & { id?: string };
type Register = {
  groups: { name: string; count: number }[];
  years: string[];
  entries: GroupEntry[];
  plan: {
    semester: number;
    total: number;
    items: { title: string; subject: string }[];
  } | null;
};

export default function SharedSheets({ owner }: { owner: boolean }) {
  const [register, setRegister] = useState<Register>({
    groups: [],
    years: [],
    entries: [],
    plan: null,
  });
  const [group, setGroup] = useState(
    () => new URLSearchParams(location.search).get("group") || "",
  );
  const [year, setYear] = useState("2026/27");
  const [term, setTerm] = useState("1");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const filters = new URLSearchParams({ group, year, term }).toString();
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError("");
    setDetail(null);
    try {
      const result = await api("/shared-sheets/register?" + filters);
      if (id === request.current) setRegister(result);
    } catch (e) {
      if (id === request.current) setError((e as Error).message);
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [filters]);
  useEffect(() => {
    setQuery("");
    setKind("");
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);
  const { groups, years, entries, plan } = register;
  const items = entries.filter(
    (s) =>
      (!kind || s.kind === kind) &&
      [s.title, s.subject, s.teacher]
        .join(" ")
        .toLocaleLowerCase("ru")
        .includes(query.trim().toLocaleLowerCase("ru")),
  );
  const readable = items.filter((s) => s.id);
  const position = detail ? readable.findIndex((s) => s.id === detail.id) : -1;
  const opening = useRef(0);
  const tableView = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (detail) tableView.current?.focus({ preventScroll: true });
  }, [detail]);
  function closeDetail() {
    opening.current++;
    setDetail(null);
  }
  async function viewSheet(s: GroupEntry) {
    if (!s?.id) return;
    const current = request.current;
    const seq = ++opening.current;
    const data = await api("/shared-sheets/" + s.kind + "/" + s.id);
    if (request.current === current && seq === opening.current) setDetail(data);
  }
  const ready = groups.filter((g) => g.count);
  const show = !loading && !error;
  return (
    <section className="panel shared-register">
      <h1>Готовые ведомости</h1>
      <div className="register-filter">
        <Select
          label="Группа"
          value={group}
          onChange={setGroup}
          options={[
            ["", "Выберите группу"],
            ...groups.map((g) => [
              g.name,
              g.name + (g.count ? " · " + g.count + " готово" : ""),
            ]),
          ]}
        />
        <Select
          label="Учебный год ведомостей"
          value={year}
          onChange={setYear}
          options={years.length ? years : [year]}
        />
        <Select
          label="Семестр учебного года"
          value={term}
          onChange={setTerm}
          options={[
            ["1", "1-й семестр"],
            ["2", "2-й семестр"],
          ]}
        />
        <Button kind="secondary" disabled={loading} onClick={refresh}>
          Обновить
        </Button>
      </div>
      {loading && <p role="status">Загружаем перечень…</p>}
      {error && <p role="alert">{error}</p>}
      {show && !group && (
        <>
          <p>
            Выберите группу, чтобы увидеть все её готовые ведомости за семестр.
          </p>
          {!!ready.length && (
            <div className="register-groups">
              {ready.map((g) => (
                <Button
                  key={g.name}
                  kind="secondary"
                  onClick={() => setGroup(g.name)}
                >
                  {g.name} · {g.count}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
      {show && !!group && (
        <>
          <div className="register-heading">
            <h2>
              {group} · {term}-й семестр {year}
            </h2>
            <span role="status">Готово — {entries.length}</span>
          </div>
          {!!entries.length && (
            <>
              {entries.length > 1 && (
                <div className="two">
                  <Input
                    label="Найти предмет или преподавателя"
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
              )}
              {!items.length && <p>По заданным условиям ничего не найдено.</p>}
              {items.map((s, i) => (
                <article
                  className={
                    s.id ? "register-sheet register-readable" : "register-sheet"
                  }
                  key={s.id ?? i}
                >
                  <div>
                    <strong>{s.subject || "Семестровая ведомость"}</strong>
                    <div>
                      {[
                        s.title,
                        s.teacher,
                        s.date.split("-").reverse().join("."),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  {s.id ? (
                    <Button kind="secondary" onClick={() => viewSheet(s)}>
                      Открыть ведомость
                    </Button>
                  ) : (
                    <span className="register-ready">
                      Готово · без доступа к оценкам
                    </span>
                  )}
                </article>
              ))}
              {entries.some((e) => !e.id) && (
                <p className="muted">
                  Оценки доступны автору ведомости, куратору группы и владельцу
                  платформы.
                </p>
              )}
            </>
          )}
          {!entries.length && (
            <p>
              Готовых ведомостей за этот семестр пока нет. Они появятся здесь,
              когда преподаватель нажмёт «Готово».
            </p>
          )}
          {plan &&
            plan.total > 0 &&
            (plan.items.length ? (
              <details
                key={filters}
                className="register-plan"
                open={!entries.length}
              >
                <summary>
                  По учебному плану без готовой ведомости ({plan.items.length})
                </summary>
                {plan.items.map((s, i) => (
                  <div key={i} className="register-sheet">
                    <div>
                      <strong>{s.subject}</strong>
                      <div>{s.title}</div>
                    </div>
                  </div>
                ))}
              </details>
            ) : (
              <p>Все аттестации по плану представлены.</p>
            ))}
        </>
      )}
      {owner && <Curators refresh={refresh} />}
      {detail && (
        <Modal
          wide
          title={detail.group + " · " + detail.title}
          onClose={closeDetail}
        >
          <div className="register-document">
            <div>
              <strong>{detail.subject || "Семестровая ведомость"}</strong>
              <p>
                {[
                  detail.teacher,
                  detail.kind === "grade"
                    ? detail.date.split("-").reverse().join(".")
                    : detail.date,
                  "Студентов — " + detail.rows.length,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {readable.length > 1 && position >= 0 && (
              <div className="register-pager">
                <Button
                  kind="secondary"
                  disabled={position === 0}
                  onClick={() => viewSheet(readable[position - 1])}
                >
                  Назад
                </Button>
                <span aria-live="polite">
                  {position + 1} из {readable.length}
                </span>
                <Button
                  kind="secondary"
                  disabled={position === readable.length - 1}
                  onClick={() => viewSheet(readable[position + 1])}
                >
                  Далее
                </Button>
              </div>
            )}
          </div>
          <div
            className="shared-grid register-grid"
            key={detail.id}
            tabIndex={0}
            ref={tableView}
            role="region"
            aria-label="Результаты студентов"
          >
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
          <Button kind="secondary" onClick={closeDetail}>
            Закрыть просмотр
          </Button>
        </Modal>
      )}
    </section>
  );
}
