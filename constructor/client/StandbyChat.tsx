import { ArrowRight, ArrowUp, MessageSquareText, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { maxChatMessage } from "../shared/assistant-chat.mjs";
import { pages, sheetRequest } from "../shared/companion.mjs";
import type { Companion } from "./Chef";
import { api } from "./api";
import { MathText } from "./MathText";
import { Button } from "./ui";

type Answer = {
  question: string;
  text: string;
  navigate?: string;
  planQuery?: { group?: string; subject: string };
};
export type Standby = "openai" | "help" | null;
const destinations: Record<string, string[]> = pages;

// Keep this draft and all temporary turns separate from the iRU conversation.
// A heartbeat must never turn an unsent local draft into an external request.
export function StandbyChat({
  mode,
  companion,
  review,
  setReview,
}: {
  mode: Standby;
  companion: Companion;
  review: boolean;
  setReview: (value: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const transcript = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const last = answers.at(-1);
  useEffect(() => {
    if (mode) setReview(false);
  }, [mode]);
  useEffect(() => {
    if (transcript.current)
      transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [answers, busy, mode, review, companion.visible]);

  async function submit() {
    const message = draft.trim();
    if (!mode || pending.current || !message) return;
    setError("");
    const destination = sheetRequest(message, companion.screen);
    if (destination) {
      if (companion.allow(destination)) {
        companion.go(destination, message);
        setDraft("");
      } else setError("У вас нет доступа к этому разделу.");
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      const response = await api("/assistant/standby", {
        mode,
        message,
        screen: companion.screen,
        ...(mode === "openai" ? { id: crypto.randomUUID() } : {}),
        previous: { target: last?.navigate, planQuery: last?.planQuery },
      });
      setAnswers((items) => [
        ...items.slice(-19),
        { ...response, question: message },
      ]);
      setDraft("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (!mode && !review)
    return companion.toolbar && (last || draft || busy)
      ? createPortal(
          <button
            type="button"
            title="Временные ответы"
            aria-label="Временные ответы"
            onClick={() => setReview(true)}
          >
            <MessageSquareText size={18} />
          </button>,
          companion.toolbar,
        )
      : null;

  return (
    <div className="chat-layout chat-docked simple-chat">
      <section className="chat-panel" aria-label="Временная переписка">
        <div className="standby-notice" role="status">
          {!mode ? (
            <strong>Временные ответы</strong>
          ) : mode === "openai" ? (
            <>
              <strong>OpenAI · платный ответ</strong>В OpenAI отправится только
              новый вопрос. Не указывайте личные данные.
            </>
          ) : (
            <>
              <strong>Справка по кабинету</strong>
              Сейчас доступны ведомости и учебный план. Нейросеть и история
              вернутся при подключении iRU.
            </>
          )}
          <small>Последние 20 ответов видны до перезагрузки.</small>
        </div>
        <div className="chat-transcript" ref={transcript} aria-live="polite">
          {!last && !busy && mode && (
            <div className="buddy-home">
              <h2>Чем помочь?</h2>
              <button
                type="button"
                onClick={() =>
                  setDraft("Сколько часов по ОП.11 у группы 1-ПКД-23?")
                }
              >
                Проверить часы по плану <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft("Как заполнить семестровую ведомость из готовых?")
                }
              >
                Перенести оценки в ведомость <ArrowRight size={16} />
              </button>
            </div>
          )}
          {answers.map((a, i) => (
            <div className="standby-pair" key={i}>
              <article className="chat-turn chat-turn-user">
                <h2>Вы</h2>
                <p>{a.question}</p>
              </article>
              <article className="chat-turn chat-turn-assistant">
                <h2>Помощник</h2>
                <p>
                  <MathText text={a.text} />
                </p>
                {a === last &&
                  a.navigate &&
                  companion.allow(a.navigate) &&
                  a.navigate !== companion.screen && (
                    <Button
                      kind="buddy-jump"
                      onClick={() => companion.go(a.navigate!, "")}
                    >
                      Открыть · {destinations[a.navigate][0]}{" "}
                      <ArrowRight size={15} />
                    </Button>
                  )}
              </article>
            </div>
          ))}
          {busy && <p role="status">Готовлю ответ…</p>}
          {!!error && <p role="alert">{error}</p>}
          {!mode && !!draft && <p>Черновик · {draft}</p>}
        </div>
        {mode ? (
          <form
            className="chat-composer"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="simple-input standby-input">
              <textarea
                rows={1}
                aria-label="Сообщение помощнику"
                maxLength={maxChatMessage}
                placeholder={
                  mode === "openai"
                    ? "Вопрос для OpenAI…"
                    : "Вопрос по кабинету…"
                }
                value={draft}
                disabled={busy}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void submit();
                  }
                }}
              />
              <button
                type="submit"
                className="chat-send"
                disabled={busy || !draft.trim()}
                aria-label={
                  mode === "openai" ? "Отправить в OpenAI" : "Отправить"
                }
              >
                <ArrowUp size={20} />
              </button>
            </div>
          </form>
        ) : (
          <Button onClick={() => setReview(false)}>
            <X size={16} /> Вернуться в чат
          </Button>
        )}
      </section>
    </div>
  );
}
