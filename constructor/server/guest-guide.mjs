import { fail, id, token, safeEqual } from "./util.mjs";
import {
  guestScreens,
  guideLabels,
  privateQuestion,
  quickTopic,
} from "../shared/guest-guide.mjs";

// A single ephemeral, best-effort classification slot. It is never a teacher job,
// never a public chat session, and cannot access work, history, files or tools.
export function createGuestGuide() {
  let availableUntil = 0,
    nextAllowed = 0,
    pending;
  function clear(topic = "unknown") {
    const slot = pending;
    if (!slot) return;
    pending = undefined;
    clearTimeout(slot.timer);
    slot.response.off("close", slot.disconnect);
    slot.resolve(topic);
  }
  function classify(body, response, busy) {
    const { question, previous, screen } = body || {};
    fail(
      typeof question === "string" &&
        question.length <= 360 &&
        question.trim() &&
        typeof screen === "string" &&
        Object.hasOwn(guestScreens, screen) &&
        typeof previous === "string" &&
        (!previous || Object.hasOwn(guideLabels, previous)) &&
        Object.keys(body).every((k) =>
          ["question", "previous", "screen"].includes(k),
        ),
      "Задайте вопрос о платформе без вложений.",
    );
    if (privateQuestion(question)) return "privacy";
    const local = quickTopic(question, screen, previous);
    if (local) return local;
    const now = Date.now();
    if (
      busy ||
      pending ||
      now < nextAllowed ||
      now > availableUntil ||
      response.destroyed
    )
      return "unknown";
    nextAllowed = now + 5000;
    const input = {
      kind: "guest-guide",
      question: question.trim(),
      screen,
      previous,
      topics: guideLabels,
    };
    return new Promise((resolve) => {
      const disconnect = () => clear();
      pending = {
        id: id("guide"),
        response,
        input,
        resolve,
        disconnect,
        timer: setTimeout(disconnect, 13500).unref(),
      };
      response.once("close", disconnect);
    });
  }
  function claim(ready, free) {
    availableUntil = ready ? Date.now() + 11000 : 0;
    if (!ready || !free || !pending || pending.lease) return null;
    pending.lease = token();
    const { id, lease, input } = pending;
    return { id, lease, input };
  }
  function complete(body) {
    if (!pending?.lease || body?.id !== pending.id) return false;
    fail(
      typeof body.lease === "string" && safeEqual(pending.lease, body.lease),
      "Запрос больше не ожидает результата.",
      409,
    );
    const topic = body.topic;
    clear(
      typeof topic === "string" && Object.hasOwn(guideLabels, topic)
        ? topic
        : "unknown",
    );
    return true;
  }
  return { classify, claim, complete, close: () => clear() };
}
