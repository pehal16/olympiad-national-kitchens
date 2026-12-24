import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  RefreshCw,
  UserPlus,
  X,
} from "lucide-react";
import { api } from "./api";
import { Input, Toggle } from "./ui";
import "./registration.css";

type Application = {
  id: string;
  name: string;
  submitted: string;
  sameName: boolean;
  confirmed: boolean;
};
export function RequestProfile({ back }: { back: (name?: string) => void }) {
  const [name, setName] = useState(""),
    [password, setPassword] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [show, setShow] = useState(false);
  const [sent, setSent] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (sent)
    return (
      <section className="panel login-form apply-card" role="status">
        <CheckCircle2 size={38} aria-hidden="true" />
        <h2>Заявка отправлена</h2>
        <p>
          Владелец платформы проверит заявку. После одобрения войдите с этим ФИО
          и выбранным паролем.
        </p>
        <div className="apply-name">
          <span>Ваш логин</span>
          <strong>{sent}</strong>
        </div>
        <button className="button primary" onClick={() => back(sent)}>
          Вернуться ко входу
        </button>
      </section>
    );
  return (
    <form
      className="panel login-form apply-card"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          const result = await api("/registration", {
            name,
            password,
            confirmed,
          });
          setPassword("");
          setShow(false);
          setSent(result.name);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <button
        type="button"
        className="apply-back"
        disabled={busy}
        onClick={() => back()}
      >
        <ArrowLeft size={17} />
        Ко входу
      </button>
      <h2>Создать профиль</h2>
      <p className="muted">
        Подайте заявку на доступ. После одобрения вашим логином будет ФИО.
      </p>
      <Input
        label="Фамилия, имя и отчество"
        autoComplete="username"
        placeholder="Иванов Иван Иванович"
        autoFocus
        value={name}
        onChange={setName}
        maxLength={160}
        required
      />
      <Input
        label="Придумайте пароль"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        type={show ? "text" : "password"}
        maxLength={128}
        required
      />
      <Toggle label="Показать пароль" value={show} onChange={setShow} />
      <label className="apply-confirm">
        <input
          type="checkbox"
          required
          disabled={busy}
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          Подтверждаю, что я преподаватель и указал свои ФИО. Обязуюсь не
          передавать доступ к кабинету другим людям.
        </span>
      </label>
      {error && (
        <p className="apply-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !confirmed}
        className="button primary"
      >
        <UserPlus size={18} />
        {busy ? "Отправляем…" : "Подать заявку"}
      </button>
    </form>
  );
}
export function ApplicationCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true,
      version = 0;
    const refresh = () => {
      const v = ++version;
      api("/registration/count")
        .then((r) => {
          if (active && version === v) setCount(r.count);
        })
        .catch(() => {});
    };
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 60000);
    window.addEventListener("focus", refresh);
    window.addEventListener("applications-changed", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("applications-changed", refresh);
    };
  }, []);
  return count ? (
    <span
      className="apply-count"
      aria-label={"Заявок на регистрацию: " + count}
    >
      {count}
    </span>
  ) : null;
}
export function RegistrationDesk() {
  const [items, setItems] = useState<Application[] | null>(null),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [reject, setReject] = useState("");
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const v = ++version.current;
    try {
      const result = await api("/registration");
      if (v === version.current) {
        setItems(result);
        setError("");
      }
    } catch (e) {
      if (v === version.current) setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      version.current++;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  async function decide(row: Application, action: "approve" | "reject") {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("/registration/" + encodeURIComponent(row.id), { action });
      setMessage(
        action === "approve"
          ? "Доступ открыт. " + row.name + " может войти по ФИО и паролю."
          : "Заявка отклонена. " + row.name + " может подать новую заявку.",
      );
      setItems((old) => old?.filter((x) => x.id !== row.id) ?? null);
      setReject("");
      window.dispatchEvent(new Event("applications-changed"));
      await refresh();
    } catch (e) {
      await refresh();
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel applications" aria-label="Заявки на регистрацию">
      <div className="apply-heading">
        <h2>
          Заявки на регистрацию{" "}
          {items?.length ? (
            <span className="apply-count">{items.length}</span>
          ) : null}
        </h2>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => {
            void refresh();
            window.dispatchEvent(new Event("applications-changed"));
          }}
        >
          <RefreshCw size={15} />
          Обновить
        </button>
      </div>
      {message && (
        <p role="status" className="apply-message">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="apply-error">
          {error}
        </p>
      )}
      {!items && !error && <p>Загружаем заявки…</p>}
      {items?.length === 0 && (
        <p className="muted">
          Новых заявок нет. Преподавателю достаточно выбрать «Создать профиль»
          на странице входа.
        </p>
      )}
      {!!items?.length && (
        <p className="muted">
          Одобряйте знакомых преподавателей. Если есть сомнения, уточните у
          коллеги, подавал ли он заявку.
        </p>
      )}
      {items?.map((row) => (
        <div key={row.id} className="apply-row">
          <div>
            <strong>{row.name}</strong>
            <small>
              <Clock3 size={14} />
              {new Date(row.submitted).toLocaleString("ru-RU", {
                timeZone: "Europe/Moscow",
                dateStyle: "short",
                timeStyle: "short",
              })}{" "}
              МСК
            </small>
            <small>
              {row.confirmed
                ? "Заявитель подтвердил, что он преподаватель"
                : "Заявка подана до введения подтверждения"}
            </small>
            {row.sameName && (
              <p className="apply-error">
                Профиль с таким ФИО уже есть. Проверьте, что это другой человек.
              </p>
            )}
          </div>
          <div className="apply-actions">
            {reject === row.id ? (
              <>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => setReject("")}
                >
                  Отмена
                </button>
                <button
                  className="button apply-reject"
                  disabled={busy}
                  onClick={() => decide(row, "reject")}
                >
                  Подтвердить отказ
                </button>
              </>
            ) : (
              <>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() => decide(row, "approve")}
                >
                  <Check size={16} />
                  Одобрить
                </button>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => setReject(row.id)}
                >
                  <X size={16} />
                  Отклонить
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
