import { useEffect, useState } from "react";
import {
  Archive,
  CalendarDays,
  CircleAlert,
  Download,
  HardDrive,
  Monitor,
  RefreshCw,
  Server,
  ShieldCheck,
} from "lucide-react";
import { api, blobRequest, download } from "./api";

const format = (s?: string, dateOnly = false) =>
  s
    ? new Date(s).toLocaleString("ru-RU", {
        timeZone: "Europe/Moscow",
        dateStyle: "short",
        ...(!dateOnly && { timeStyle: "short" }),
      })
    : "Нет данных";
const gb = (n: number) =>
  (n / 1e9).toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + " ГБ";
function Line({
  label,
  text,
  warn = false,
}: {
  label: string;
  text: string;
  warn?: boolean;
}) {
  return (
    <div className="sys-line">
      <span>{label}</span>
      <b className={warn ? "attention" : ""}>{text}</b>
    </div>
  );
}
export default function SystemStatus() {
  const [data, setData] = useState<any>(null),
    [ai, setAi] = useState<any>(null),
    [work, setWork] = useState(""),
    [error, setError] = useState(""),
    [info, setInfo] = useState("");
  const [editing, setEditing] = useState(false),
    [balance, setBalance] = useState(""),
    [domain, setDomain] = useState("");
  const [exporting, setExporting] = useState(false),
    [password, setPassword] = useState("");
  async function run(task: string) {
    setError("");
    setInfo("");
    setWork(task);
    try {
      if (task === "export") {
        const blob = await blobRequest("/backup", { password });
        download(
          blob,
          "Кабинет-" + new Date().toISOString().slice(0, 10) + ".olybackup",
        );
        setPassword("");
        setExporting(false);
        setInfo(
          "Зашифрованная копия подготовлена. Для восстановления сохраните пароль отдельно.",
        );
      } else {
        const status =
          task === "dates"
            ? await api(
                "/system/dates",
                { balanceUntil: balance, domainUntil: domain },
                "PUT",
              )
            : task === "backup"
              ? await api("/system/backup", {})
              : await api("/system");
        setData(status);
        if (task === "dates") {
          setEditing(false);
          setInfo("Даты напоминаний сохранены.");
        }
        if (task === "backup")
          setInfo(
            "Копия создана и проверена на сервере. iRU получит её при следующем подключении.",
          );
        setAi(await api("/assistant/status").catch(() => null));
      }
    } catch (e) {
      setError((e as Error).message);
      if (task === "load") setData(null);
    } finally {
      setWork("");
    }
  }
  useEffect(() => {
    void run("load");
  }, []);
  const d = data,
    busy = !!work;
  const pc = d?.local,
    latest = d?.latest;
  const pct = d ? Math.round(100 * (1 - d.disk.free / d.disk.total)) : 0;
  const dates = d?.dates;
  const days = (s: string) =>
    Math.ceil((Date.parse(s) - Date.now()) / 86400000);
  const age = (s?: string) =>
    s ? (Date.now() - Date.parse(s)) / 3600000 : Infinity;
  const copyReady = !!latest && !d?.problem && age(latest.createdAt) < 26;
  const synced =
    !!latest && pc?.createdAt === latest.createdAt && age(pc?.verifiedAt) < 26;
  const notices: string[] = [];
  if (d) {
    if (pct >= 85)
      notices.push("Занято " + pct + "% диска сервера. Освободите место.");
    if (!d.enabled) notices.push("Ежедневные копии отключены.");
    if (!copyReady) notices.push("Нет свежей проверенной копии на сервере.");
    if (!synced)
      notices.push(
        "Ожидается подтверждение свежей копии от компьютера колледжа.",
      );
    if (age(pc?.historyAt) > 30)
      notices.push("Нет свежего подтверждения копии истории ИИ.");
    for (const [name, value, limit] of [
      ["Баланс Timeweb", dates.balanceUntil, 14],
      ["Домен постовит.рф", dates.domainUntil, 30],
      ["Сертификат конструктора", pc?.certUntil, 21],
      ["Сертификат олимпиады", pc?.olympiadCertUntil, 21],
    ] as const)
      if (!value || days(value) <= limit)
        notices.push(
          name +
            " — " +
            (value
              ? "проверьте продление до " + format(value, true)
              : "уточните срок") +
            ".",
        );
  }
  return (
    <section className="sys-page">
      <header>
        <div>
          <h1>Состояние системы</h1>
          <p>
            {d
              ? "Проверено " + format(d.checkedAt) + " МСК"
              : "Кабинет владельца"}
          </p>
        </div>
        <button disabled={busy} onClick={() => run("load")}>
          <RefreshCw size={16} />
          Обновить
        </button>
      </header>
      {error && (
        <div role="alert" className="sys-note warn">
          {error}
        </div>
      )}
      {info && (
        <div role="status" className="sys-note">
          {info}
        </div>
      )}
      {!d && busy && <p>Проверяем подключение…</p>}
      {d && (
        <>
          {notices.length > 0 && (
            <div className="sys-note warn" role="status">
              <b>
                <CircleAlert size={18} /> Требует внимания
              </b>
              {notices.map((t) => (
                <div key={t}>{t}</div>
              ))}
            </div>
          )}
          <div className="sys-grid">
            <article>
              <h2>
                <Server />
                Сервер кабинета
              </h2>
              <Line
                label="Сайт и база данных"
                text={d.ok ? "Доступны" : "Ошибка"}
                warn={!d.ok}
              />
              <Line
                label="ИИ-помощник"
                text={ai?.online ? "На связи" : "Нет подключения"}
                warn={!ai?.online}
              />
              <Line
                label="История ИИ"
                text={ai?.historyOnline ? "На связи" : "Нет подключения"}
                warn={!ai?.historyOnline}
              />
              <div className="sys-disk">
                <HardDrive size={17} /> Свободно {gb(d.disk.free)} из{" "}
                {gb(d.disk.total)}
              </div>
              <progress
                max="100"
                value={pct}
                className={pct >= 85 ? "full" : ""}
                aria-label="Диск занят"
              />
              <p>Занято {pct}% · Файловая система сервера</p>
            </article>
            <article>
              <h2>
                <Archive />
                Резервные копии
              </h2>
              <Line
                label="Ежедневное копирование"
                text={d.enabled ? "Включено" : "Выключено"}
                warn={!d.enabled}
              />
              <Line
                label="Последняя проверка копии"
                text={format(latest?.createdAt)}
                warn={!copyReady}
              />
              <Line label="Копий на сервере" text={String(d.copies)} />
              <p>
                База, материалы и документы. Перед сохранением проверяем
                восстановление в отдельной папке.
              </p>
              <div className="sys-actions">
                <button
                  className="important"
                  disabled={!d.enabled || d.busy || busy}
                  onClick={() => run("backup")}
                >
                  <ShieldCheck size={16} />
                  {work === "backup" || d.busy
                    ? "Проверяем…"
                    : "Создать и проверить"}
                </button>
                <button
                  onClick={() => {
                    setExporting(!exporting);
                    setPassword("");
                  }}
                  disabled={busy}
                >
                  <Download size={16} />
                  Скачать копию
                </button>
              </div>
              {exporting && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run("export");
                  }}
                >
                  <label>
                    Новый пароль архива, от 10 символов
                    <input
                      autoComplete="new-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      minLength={10}
                      maxLength={128}
                      required
                    />
                  </label>
                  <button disabled={busy || password.length < 10}>
                    Скачать зашифрованный архив
                  </button>
                </form>
              )}
            </article>
            <article>
              <h2>
                <Monitor />
                Компьютер колледжа
              </h2>
              <Line
                label="Копия кабинета на iRU"
                text={
                  !d.paired
                    ? "Не подключён"
                    : synced
                      ? "Подтверждена"
                      : "Ожидаем подключение"
                }
                warn={!synced}
              />
              <Line label="Дата архива" text={format(pc?.createdAt)} />
              <Line
                label="Проверка на iRU"
                text={format(pc?.verifiedAt)}
                warn={!synced}
              />
              <Line
                label="Копия истории ИИ"
                text={format(pc?.historyAt)}
                warn={age(pc?.historyAt) > 30}
              />
              <p>
                Когда iRU выключен, кабинет продолжает работать. История ИИ
                хранится только в колледже.
              </p>
            </article>
            <article>
              <h2>
                <CalendarDays />
                Сроки и напоминания
              </h2>
              <Line
                label="Прогноз баланса до"
                text={format(dates.balanceUntil, true)}
                warn={days(dates.balanceUntil) <= 14}
              />
              <Line
                label="Домен постовит.рф до"
                text={format(dates.domainUntil, true)}
                warn={days(dates.domainUntil) <= 30}
              />
              <Line
                label="Сертификат конструктора"
                text={format(pc?.certUntil, true)}
                warn={!pc?.certUntil || days(pc?.certUntil) <= 21}
              />
              <Line
                label="Сертификат олимпиады"
                text={format(pc?.olympiadCertUntil, true)}
                warn={!pc?.olympiadCertUntil || days(pc?.olympiadCertUntil) <= 21}
              />
              <p>
                Прогноз и срок домена внесены вручную. Обновите их после оплаты.
                Сертификаты проверяет iRU.
              </p>
              {editing ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run("dates");
                  }}
                >
                  <label>
                    Баланс до
                    <input
                      type="date"
                      required
                      value={balance}
                      onChange={(e) => setBalance(e.target.value)}
                    />
                  </label>
                  <label>
                    Домен до
                    <input
                      type="date"
                      required
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                    />
                  </label>
                  <div className="sys-actions">
                    <button disabled={busy}>Сохранить даты</button>
                    <button type="button" onClick={() => setEditing(false)}>
                      Отмена
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  onClick={() => {
                    setBalance(dates.balanceUntil || "");
                    setDomain(dates.domainUntil || "");
                    setEditing(true);
                  }}
                >
                  Изменить даты
                </button>
              )}
            </article>
          </div>
        </>
      )}
    </section>
  );
}
