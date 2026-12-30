import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ArrowUp, Minus, RotateCcw } from "lucide-react";
import { CompanionFace } from "./CompanionFace";
import { BASE } from "./api";
import {
  guestTopics,
  guideLabels,
  quickTopic,
  suggestions,
} from "../shared/guest-guide.mjs";
import "./guest-companion.css";

type Screen =
  | "login"
  | "apply"
  | "pending"
  | "invite"
  | "recover"
  | "reset"
  | "demo"
  | "play"
  | "verify";
type Entry = { question: string; topic: string };
const topics: Record<string, string[]> = guestTopics;
const actions: Record<string, string> = {
  apply: "Создать профиль",
  recover: "Восстановить пароль",
  login: "Войти в кабинет",
  demo: "Открыть демоверсию",
};
const intro: Record<Screen, string> = {
  login: "Помогу войти, подать заявку или разобраться с ведомостями.",
  apply: "Подскажу, как отправить заявку и что делать после одобрения.",
  pending: "Объясню, как войти после одобрения заявки.",
  invite: "Подскажу, как использовать приглашение преподавателя.",
  recover:
    "Помогу с восстановлением доступа. Пароль и код вводите только в форме.",
  reset: "Помогу задать новый пароль. Ссылку и пароль в чат не отправляйте.",
  demo: "Пройдём от названия до предпросмотра первой олимпиады.",
  play: "Помогу начать работу, сохранить ответы и найти результат. Задания решайте самостоятельно.",
  verify: "Подскажу, как проверить выданный документ.",
};
const sections: Record<string, [string, string]> = {
  sheets: ["grade-sheets", "Аттестационные"],
  semester: ["semester-sheets", "Семестровые"],
  shared: ["shared-sheets", "Готовые ведомости"],
  scholarship: ["scholarships", "Стипендии"],
  reports: ["teacher-reports", "Отчёты"],
  chat: ["chat", "ИИ-чат"],
  photo: ["chat", "ИИ-чат"],
  materials: ["materials", "Материалы"],
  run: ["projects", "Мои работы"],
  results: ["projects", "Мои работы"],
};
export default function GuestCompanion({
  screen,
  openForm,
}: {
  screen: Screen;
  openForm?: (form: string, view?: string) => void;
}) {
  const [open, show] = useState(false);
  const [turns, setTurns] = useState<Entry[]>([]);
  const [text, write] = useState("");
  const [waiting, wait] = useState("");
  const latest = turns.at(-1)?.topic || "";
  const lastTopic =
    turns
      .slice()
      .reverse()
      .find((t) => Object.hasOwn(guideLabels, t.topic) && t.topic !== "unknown")
      ?.topic || "";
  const field = useRef<HTMLTextAreaElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  const participant = screen === "play";
  const standalone = screen === "verify" || participant;
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [],
  );
  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, waiting, open]);
  useEffect(() => {
    if (open && window.matchMedia("(pointer:fine)").matches)
      field.current?.focus({ preventScroll: true });
  }, [open]);

  function minimize() {
    show(false);
    requestAnimationFrame(() =>
      launcher.current?.focus({ preventScroll: true }),
    );
  }
  function clear() {
    pending.current?.abort();
    pending.current = null;
    wait("");
    setTurns([]);
    write("");
    field.current?.focus();
  }
  async function ask(raw: string, shortcut = "") {
    const question = raw.trim();
    if (!question || pending.current) return;
    write("");
    let topic = shortcut || quickTopic(question, screen, lastTopic);
    if (!topic && !standalone) {
      const controller = new AbortController();
      pending.current = controller;
      wait(question);
      const timer = setTimeout(() => controller.abort(), 15500);
      try {
        // No cookies, history, page URLs, invitation tokens or form contents.
        const response = await fetch(BASE + "/public/assistant/guide", {
          method: "POST",
          credentials: "omit",
          referrerPolicy: "no-referrer",
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ question, screen, previous: lastTopic }),
        });
        if (response.ok) {
          const selected = (await response.json()).data?.topic;
          if (typeof selected === "string" && Object.hasOwn(topics, selected))
            topic = selected;
        }
      } catch {
        /* Keep public navigation usable when offline. */
      } finally {
        clearTimeout(timer);
      }
      if (controller !== pending.current) return;
      pending.current = null;
      wait("");
    }
    const entry = {
      question: topic === "privacy" ? "Сообщение скрыто" : question,
      topic: topic || "unknown",
    };
    setTurns((prev) => [...prev.slice(-11), entry]);
    if (window.matchMedia("(pointer:fine)").matches)
      field.current?.focus({ preventScroll: true });
  }
  const action = topics[latest]?.[2];
  const section =
    action === "login" && openForm
      ? sections[latest === "print" ? turns.at(-2)?.topic || "sheets" : latest]
      : undefined;
  function jump() {
    if (action === "demo") {
      location.assign("/constructor/demo/");
      return;
    }
    if (!openForm) {
      location.assign("/constructor/");
      return;
    }
    openForm(action, section?.[0]);
    show(false);
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(
        ".login-page input:not([type=hidden]), .recovery-page input",
      );
      target?.focus();
    });
  }
  const title = participant ? "Помощь участнику" : "Помощник по платформе";
  if (!open)
    return (
      <button
        type="button"
        ref={launcher}
        className={
          "chef-launch guest-launch" +
          (participant ? " guest-inline" : "") +
          (waiting ? " is-thinking" : "")
        }
        aria-label="Открыть помощника Поварёнка"
        title={title}
        onClick={() => show(true)}
      >
        <CompanionFace kind="chef" />
        <span />
        <span className="buddy-tip">{title}</span>
      </button>
    );
  const dialog = (
    <section
      role="dialog"
      aria-label={title}
      data-screen={screen}
      className={"chef-panel guest-panel" + (waiting ? " is-thinking" : "")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          minimize();
        }
      }}
    >
      <header>
        <div className="buddy-identity">
          <CompanionFace kind="chef" />
          <div>
            <strong>Поварёнок</strong>
            <small>{participant ? "Помощь участнику" : "Гостевой чат"}</small>
          </div>
        </div>
        {(turns.length > 0 || waiting) && (
          <button
            type="button"
            aria-label="Начать заново"
            title="Начать заново"
            onClick={clear}
          >
            <RotateCcw size={17} />
          </button>
        )}
        <button
          type="button"
          aria-label="Свернуть помощника"
          onClick={minimize}
        >
          <Minus size={19} />
        </button>
      </header>
      <div className="guest-log" ref={log}>
        {!turns.length && !waiting && (
          <div className="guest-welcome">
            <h2>{participant ? "Нужна помощь?" : "Чем помочь?"}</h2>
            <p>{intro[screen]}</p>
          </div>
        )}
        <div role="log" aria-live="polite">
          {turns.map((turn, i) => (
            <div key={i} className="guest-turn">
              <p className="guest-question">{turn.question}</p>
              <p className="guest-answer">{topics[turn.topic][1]}</p>
            </div>
          ))}
          {waiting && (
            <>
              <p className="guest-question">{waiting}</p>
              <p role="status">Подбираю инструкцию…</p>
            </>
          )}
        </div>
        {!waiting && (
          <>
            {action &&
              (action !== screen || screen === "login") &&
              !standalone &&
              (openForm || action === "login" || action === "demo") && (
                <button type="button" className="guest-jump" onClick={jump}>
                  {section
                    ? "Войти и открыть «" + section[1] + "»"
                    : actions[action]}
                  <ArrowRight size={16} />
                </button>
              )}
            <div className="guest-choices" aria-label="Подсказки">
              {suggestions(screen, latest).map((id: string) => (
                <button
                  type="button"
                  key={id}
                  onClick={() => void ask(topics[id][0], id)}
                >
                  {topics[id][0]}
                  <ArrowRight size={15} />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <div>
          <textarea
            ref={field}
            rows={2}
            maxLength={360}
            value={text}
            aria-label="Вопрос о платформе"
            placeholder={
              participant
                ? "Спросите о прохождении…"
                : "Задайте вопрос о платформе…"
            }
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void ask(text);
              }
            }}
          />
          <button
            type="submit"
            disabled={!!waiting || !text.trim()}
            aria-label="Отправить вопрос"
          >
            <ArrowUp size={20} />
          </button>
        </div>
        <small>Не вводите пароли, коды и личные данные.</small>
      </form>
    </section>
  );
  return participant ? createPortal(dialog, document.body) : dialog;
}
