import { useEffect, useState } from "react";
import { api } from "./api";
import { Button, Input, Select } from "./ui";
import { readableOrigin } from "../shared/platform-origin.js";
import "./password-recovery.css";

const base = "/password-recovery";
export function RecoveryPage({
  link = "",
  initialLogin = "",
}: {
  link?: string;
  initialLogin?: string;
}) {
  const [login, setLogin] = useState(initialLogin);
  const [secret, setSecret] = useState(link);
  const [ticket, setTicket] = useState("");
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (link) history.replaceState(null, "", "/constructor/");
  }, [link]);
  async function next() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (!secret) {
        const request = await api(base + "/request", { login });
        setSecret(request.secret);
        setTicket(request.ticket);
      } else if (!ready) {
        await api(base + "/check", { secret, login });
        setReady(true);
      } else {
        if (password !== repeat) throw Error("Пароли не совпадают.");
        await api(base + "/complete", { secret, login, newPassword: password });
        setDone(true);
        setSecret("");
        setPassword("");
        setRepeat("");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login-page recovery-page">
      <form
        className="panel login-form"
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
      >
        <h1>{done ? "Пароль изменён" : "Восстановление пароля"}</h1>
        {done ? (
          <p role="status">Старые сеансы завершены. Войдите с новым паролем.</p>
        ) : (
          <>
            {!secret && (
              <p>
                Введите логин кабинета преподавателя. Владелец или ответственный
                сможет подтвердить ваш запрос.
              </p>
            )}
            {link && !ready && (
              <p>
                Введите свой логин. Одноразовая ссылка действует 30 минут с
                момента создания.
              </p>
            )}
            <Input
              label="Логин"
              value={login}
              onChange={setLogin}
              autoComplete="username"
              required
              maxLength={160}
              readOnly={!!ticket || ready}
            />
            {ticket && !ready && (
              <div role="status">
                <p>
                  Если кабинет доступен для восстановления, сообщите
                  ответственному только номер запроса.
                </p>
                <strong className="recovery-number">{ticket}</strong>
                <p>
                  Оставьте вкладку открытой. После подтверждения нажмите
                  «Проверить подтверждение». Срок запроса — 30 минут.
                </p>
              </div>
            )}
            {ready && (
              <>
                <Input
                  label="Новый пароль"
                  type="password"
                  value={password}
                  onChange={setPassword}
                  autoComplete="new-password"
                  required
                  maxLength={128}
                />
                <Input
                  label="Повторите новый пароль"
                  type="password"
                  value={repeat}
                  onChange={setRepeat}
                  autoComplete="new-password"
                  required
                  maxLength={128}
                />
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <Button type="submit" disabled={busy || !login.trim()}>
              {ready
                ? "Сохранить новый пароль"
                : !secret
                  ? "Отправить запрос"
                  : ticket
                    ? "Проверить подтверждение"
                    : "Проверить ссылку"}
            </Button>
          </>
        )}
        <a
          href="/constructor/"
          onClick={(e) => {
            e.preventDefault();
            location.replace("/constructor/?view=projects");
          }}
        >
          Вернуться ко входу
        </a>
      </form>
    </main>
  );
}

type Person = { id: string; login: string; name: string };
type Request = {
  ticket: string;
  target: string;
  expires: number;
  approved: number;
};
type Directory = { teachers: Person[]; requests: Request[] };
const display = (u: Person) => u.name + " (" + u.login + ")";

export function RecoveryDesk() {
  const [info, setInfo] = useState<Directory>({ teachers: [], requests: [] });
  const [selected, setSelected] = useState("");
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function refresh() {
    try {
      setError("");
      const data: Directory = await api(base);
      setInfo(data);
      if (!data.teachers.some((t) => t.id === selected)) {
        setSelected("");
        setLink("");
      }
    } catch (e) {
      setError((e as Error).message);
      setInfo({ teachers: [], requests: [] });
      setLink("");
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  useEffect(() => {
    const update = () => { void refresh(); };
    window.addEventListener("applications-changed", update);
    return () => window.removeEventListener("applications-changed", update);
  }, [selected]);
  async function manage(action: string, userId: string, ticket?: string) {
    const teacher = info.teachers.find((t) => t.id === userId);
    if (!teacher || busy) return;
    if (
      action !== "revoke" &&
      !window.confirm(
        "Вы проверили личность преподавателя " +
          display(teacher) +
          (ticket ? " и номер " + ticket : "") +
          "? Другие ссылки и запросы этого кабинета перестанут действовать.",
      )
    )
      return;
    setBusy(true);
    setLink("");
    setMessage("");
    setError("");
    try {
      const res = await api(base + "/manage", { action, userId, ticket });
      if (res.secret)
        setLink(
          readableOrigin(location.origin) + "/constructor/#reset=" + res.secret,
        );
      setMessage(
        action === "link"
          ? "Передайте ссылку лично преподавателю. Она действует 30 минут."
          : action === "approve"
            ? "Подтверждено. Преподаватель может задать пароль в своей вкладке."
            : "Действие отменено. Запрос больше недоступен.",
      );
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel recovery-desk">
      <div className="sheet-buttons">
        <h2>Восстановление паролей</h2>
        <Button kind="secondary" disabled={busy} onClick={refresh}>
          Обновить запросы
        </Button>
      </div>
      <p>
        Сверьте личность преподавателя и номер запроса по знакомому каналу
        связи. Подтверждение действует только в той вкладке, где отправлен
        запрос.
      </p>
      {!info.requests.length && (
        <p className="muted">Активных запросов и ссылок нет.</p>
      )}
      {info.requests.map((req) => {
        const person = info.teachers.find((t) => t.id === req.target)!;
        return (
          <div key={req.ticket} className="sheet-buttons recovery-row">
            <span>
              <strong>{display(person)}</strong>
              <br />
              {req.approved ? "Разрешена смена" : "Запрос № " + req.ticket} · до{" "}
              {new Date(req.expires).toLocaleTimeString("ru-RU", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
            {!req.approved && (
              <Button
                disabled={busy}
                onClick={() => manage("approve", req.target, req.ticket)}
              >
                Подтвердить
              </Button>
            )}
            <Button
              kind="secondary"
              disabled={busy}
              onClick={() => manage("revoke", req.target, req.ticket)}
            >
              {req.approved ? "Отозвать" : "Отклонить"}
            </Button>
          </div>
        );
      })}
      <div className="sheet-buttons">
        <Select
          label="Преподаватель для восстановления"
          disabled={busy}
          value={selected}
          options={[
            ["", "Выберите преподавателя"],
            ...info.teachers.map((t) => [t.id, display(t)]),
          ]}
          onChange={(v: string) => {
            setSelected(v);
            setLink("");
            setMessage("");
          }}
        />
        <Button
          disabled={busy || !selected}
          onClick={() => manage("link", selected)}
        >
          Создать ссылку для смены пароля
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {link && (
        <div className="sheet-buttons">
          <Input
            label="Одноразовая ссылка"
            readOnly
            value={link}
            onFocus={(e: any) => e.target.select()}
          />
          <Button
            kind="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(link);
              setMessage(
                "Ссылка скопирована. Отправьте её лично преподавателю.",
              );
            }}
          >
            Скопировать ссылку
          </Button>
          <Button
            kind="secondary"
            onClick={() => {
              setLink("");
              setMessage("");
            }}
          >
            Скрыть
          </Button>
        </div>
      )}
    </section>
  );
}
