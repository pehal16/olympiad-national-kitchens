import { isAbsolute, join } from "node:path";
import {
  openAIChat,
  reserveOpenAI,
} from "../ops/windows-assistant/openai-chat.mjs";
import {
  canVisit,
  guide,
  sheetRequest,
  wantsCollege,
} from "../shared/companion.mjs";
import { maxChatMessage } from "../shared/assistant-chat.mjs";
import { imageIntent } from "../shared/assistant-image.mjs";
import { planAnswer } from "./assistant-plan.mjs";
import { cabinetContext } from "./assistant-cabinet.mjs";
import { openaiReply } from "./assistant-chat.mjs";
import { fail } from "./util.mjs";

// Only an explicitly provisioned server can make direct requests. No implicit
// credentials from the host environment or from the worker connection.
export function createStandby(directory, request) {
  const budgetFile =
    directory &&
    isAbsolute(directory) &&
    join(directory, "openai-requests.sqlite");
  const direct =
    budgetFile &&
    openAIChat({
      budgetFile,
      keyFile: join(directory, ".env.openai.local"),
      request,
    });
  let blocked = false;
  let busy = false;
  const mode = (user) =>
    direct?.ready && !blocked && user.role === "owner" && user.active
      ? "openai"
      : "help";

  function countWorkerRequest(id) {
    if (!direct?.ready) return;
    // Count both routes against one server allowance whenever standby is configured.
    const reason = reserveOpenAI(budgetFile, id, new Date());
    fail(!reason, "Исчерпан лимит запросов к OpenAI.", 429);
  }

  async function reply(user, body, signal) {
    fail(
      body &&
        typeof body.message === "string" &&
        body.message.trim() &&
        body.message.length <= maxChatMessage &&
        Object.keys(body).every((k) =>
          ["message", "screen", "previous", "mode", "id"].includes(k),
        ),
      "Введите один текстовый вопрос без вложений.",
    );
    const text = body.message.trim();
    const screen =
      typeof body.screen === "string" && canVisit(body.screen, user)
        ? body.screen
        : "";
    const prev = body.previous;
    const previous =
      typeof prev?.target === "string" && canVisit(prev.target, user)
        ? prev.target
        : "";
    const plan = prev?.planQuery;
    const context =
      typeof plan?.subject === "string" &&
      plan.subject.length <= 320 &&
      (plan.group === undefined ||
        (typeof plan.group === "string" && plan.group.length <= 48))
        ? { group: plan.group, subject: plan.subject }
        : undefined;

    if (body.mode === "openai")
      fail(mode(user) === "openai", "Прямой доступ к OpenAI недоступен.", 403);
    else fail(body.mode === "help", "Проверьте режим помощника.");
    if (sheetRequest(text, screen))
      return {
        text: "Откройте нужную ведомость. Оценки вводятся в её редакторе и остаются в кабинете.",
      };
    if (imageIntent({ message: text }))
      return {
        text: "Для создания фотографий нужен компьютер колледжа. Когда он подключится, нажмите «+» и выберите «Создать фото».",
      };
    const hours = planAnswer(text, context);
    if (hours) return hours;
    if (wantsCollege(text))
      return {
        text: "Поиск по документам колледжа заработает после подключения iRU. Сейчас я не могу проверить содержание локального акта.",
      };
    const tip = guide(text, screen, user, previous);
    if (tip && (!tip.reason || body.mode === "help"))
      return { text: tip.text, navigate: tip.target };
    if (body.mode !== "openai")
      return {
        text: "Для этого вопроса нужна нейросеть. Пока iRU недоступен, помогу найти раздел, подготовить ведомость или проверить часы по учебному плану.",
      };

    fail(
      typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id),
      "Обновите страницу.",
    );
    fail(!busy, "Дождитесь ответа на предыдущий запрос.", 429);
    // Apply the same secret and roster exclusions as the connected cabinet.
    cabinetContext({ messages: [] }, [], "fresh", text);
    busy = true;
    try {
      const value = await direct.answer(
        {
          kind: "chat",
          provider: "openai",
          intentV2: true,
          message: text,
        },
        {
          signal,
          deadline: Date.now() + 90000,
          setStage() {},
          job: { id: "direct-" + body.id },
        },
      );
      if (value?.reason === "auth") blocked = true;
      return { text: openaiReply(value, text) };
    } finally {
      busy = false;
    }
  }
  return { reply, mode, countWorkerRequest };
}
