import { cabinetFormat, cabinetInput, cabinetInstructions } from "./openai-cabinet.mjs";
import { lstatSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseEnv } from "node:util";
import {
  maxChatAnswer, maxChatMessage, openAIModel, readConversationText,
} from "../../shared/assistant-chat.mjs";

const endpoint = "https://api.openai.com/v1/responses";
const instructions = [
  "Ты текстовый помощник преподавателя колледжа. Отвечай по существу на языке запроса.",
  "Учитывай опечатки. Дай готовый результат в сообщении, явно отмечай допущения.",
  "У тебя нет доступа к файлам, журналам, истории, поиску или действиям в кабинете.",
  "Не выдумывай источники, результаты проверки, созданные файлы и действия.",
  "Не запрашивай пароли, ключи и персональные данные студентов.",
].join(" ");
const unavailable = (reason) => ({ action: "unavailable", backend: "openai", reason });

// Only this worker's opt-in file is consulted. Do not pick up unrelated account
// keys from a user's shell or pass credentials on to OCR and document processes.
export function readKey(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 8192) return "";
    const key = parseEnv(readFileSync(file, "utf8")).OPENAI_API_KEY || "";
    return /^sk-[A-Za-z0-9_-]{24,500}$/.test(key) ? key : "";
  } catch {
    return "";
  }
}

// Reserve before sending. An interrupted or ambiguous delivery can still cost
// money, so a replay of the same cabinet job must never trigger another call.
export function reserveOpenAI(file, jobId, now) {
  const db = new DatabaseSync(file, { timeout: 1200 });
  try {
    db.exec("CREATE TABLE IF NOT EXISTS requests(job TEXT PRIMARY KEY, day TEXT NOT NULL)");
    const day = now.toISOString().slice(0, 10);
    db.exec("BEGIN IMMEDIATE");
    if (db.prepare("SELECT 1 FROM requests WHERE job=?").get(jobId)) return "busy";
    const { daily, monthly } = db.prepare(
      "SELECT count(*) AS monthly, count(*) FILTER (WHERE day=?) AS daily FROM requests WHERE day>=?",
    ).get(day, day.slice(0, 7) + "-01");
    if (daily >= 10 || monthly >= 100) return "budget";
    db.prepare("INSERT INTO requests VALUES (?,?)").run(jobId, day);
    db.exec("COMMIT");
    return "";
  } finally {
    db.close();
  }
}

function parseResponse(data, message, enhanced) {
  if (data?.status !== "completed" || !Array.isArray(data.output))
    return unavailable("invalid");
  const texts = [];
  for (const item of data.output) {
    if (item.type !== "message" || item.role !== "assistant") continue;
    for (const part of item.content || []) {
      if (part.type === "refusal") return unavailable("blocked");
      if (part.type === "output_text" && typeof part.text === "string") texts.push(part.text);
    }
  }
  if (enhanced) {
    try {
      const raw = texts.join("");
      if (raw.length > 70000) return unavailable("invalid");
      return { action: "cabinet", backend: "openai", result: JSON.parse(raw) };
    } catch { return unavailable("invalid"); }
  }
  const text = readConversationText(texts.join("\n\n"), message);
  return text && text.length <= maxChatAnswer - 64
    ? { action: "answer", backend: "openai", text }
    : unavailable("invalid");
}

export function openAIChat({
  historyFile,
  budgetFile = historyFile && join(dirname(historyFile), "openai-requests.sqlite"),
  keyFile,
  request = fetch,
  clock = () => new Date(),
}) {
  const key = budgetFile && readKey(keyFile ?? new URL("./.env.openai.local", import.meta.url));
  async function answer(input, runtime) {
    if (!key) return unavailable("offline");
    if (runtime.signal.aborted) return null;
    const message = typeof input.message === "string" ? input.message.trim() : "";
    const jobId = runtime.job.id;
    const enhanced = Object.hasOwn(input, "cabinet");
    const payload = enhanced ? cabinetInput(message, input.cabinet) : message;
    if (!payload || input.provider !== "openai" || input.kind !== "chat" || input.intentV2 !== true ||
        Object.keys(input).length !== (enhanced ? 5 : 4) || typeof jobId !== "string" || !jobId || jobId.length > 100 ||
        !message || message.length > maxChatMessage) return unavailable("invalid");
    if (/\bsk-[a-zA-Z0-9_-]{20,}|\bBearer\s+[a-zA-Z0-9._-]{16,}/i.test(payload))
      return unavailable("blocked");
    runtime.setStage("generate");
    const timeout = Math.min(enhanced ? 180_000 : 90_000, runtime.deadline - Date.now());
    if (timeout < 1000) return unavailable("timeout");
    const signal = AbortSignal.any([runtime.signal, AbortSignal.timeout(timeout)]);
    try {
      const reason = reserveOpenAI(budgetFile, jobId, clock());
      if (reason) return unavailable(reason);
      const response = await request(endpoint, {
        method: "POST",
        signal,
        redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
        body: JSON.stringify({
          model: openAIModel.id, instructions: enhanced ? cabinetInstructions : instructions,
          input: payload, store: false, reasoning: { effort: "medium" },
          max_output_tokens: enhanced ? 16000 : 4000,
          ...(enhanced ? { text: { format: cabinetFormat } } : {}),
        }),
      });
      if (runtime.signal.aborted) return null;
      if (response.status === 401 || response.status === 403) return unavailable("auth");
      if (response.status === 404) return unavailable("model");
      if (response.status === 429) {
        const data = await response.json().catch(() => null);
        return unavailable(data?.error?.code === "insufficient_quota" ? "quota" : "busy");
      }
      if (!response.ok) return unavailable(response.status >= 500 ? "busy" : "invalid");
      const result = parseResponse(await response.json(), message, enhanced);
      return runtime.signal.aborted ? null : result;
    } catch {
      if (runtime.signal.aborted) return null;
      return unavailable(signal.aborted ? "timeout" : "offline");
    }
  }
  return { ready: Boolean(key), model: key ? openAIModel.id : null, answer };
}
