import { fail } from "./util.mjs";
import { readArtifact } from "../shared/assistant-artifact.mjs";
import { readConversationText } from "../shared/assistant-chat.mjs";
import { assignmentFromWork } from "./assistant-assignment.mjs";
import { project } from "../shared/catalog.js";
import { assistantRounds } from "../shared/authoring.js";
import { validateProject } from "./domain.mjs";

// Never copy an entire turn. Only completed exchanges explicitly sent to this
// provider are eligible. In particular, no sources, ACLs, project IDs or URLs.
function recent(messages) {
  const result = [];
  let remaining = 32000;
  for (let i = messages.length - 1; i > 0 && result.length < 12; i--) {
    const a = messages[i],
      u = messages[i - 1];
    if (!a.openai || !u.openai || a.role !== "assistant" || u.role !== "user")
      continue;
    const data = a.assignment?.data || a.artifact;
    const details = data ? "\n" + JSON.stringify(data) : "";
    if (remaining < a.text.length + u.text.length) break;
    remaining -= a.text.length + u.text.length;
    const content = details.length <= remaining ? details : "";
    remaining -= content.length;
    result.unshift(
      { role: "user", text: u.text },
      { role: "assistant", text: a.text + content },
    );
    i--;
  }
  return result;
}

export function cabinetContext(thread, incoming, mode, message) {
  fail(
    ["recent", "fresh", "recent-files", "fresh-files"].includes(mode),
    "Выберите режим контекста OpenAI.",
  );
  const useFiles = mode.endsWith("-files");
  fail(
    useFiles || !incoming.length,
    "Подтвердите передачу текста документов в OpenAI.",
  );
  const materials = useFiles
    ? incoming.length
      ? incoming
      : thread.materials || []
    : [];
  fail(!useFiles || materials.length > 0, "Выберите документы для OpenAI.");
  const documents = materials.map(({ pages }, i) => {
    const text = pages
      .map((p) =>
        p.text?.trim() ? [p.locator, p.text].filter(Boolean).join(" ") : "",
      )
      .join("\n")
      .trim();
    fail(
      text && !pages.some((p) => p.ocrPage !== undefined),
      "Для сканов используйте локальный чат. Для OpenAI нужен документ с текстом.",
    );
    return "Файл " + (i + 1) + "\n" + text;
  });
  fail(
    documents.length <= 5 && documents.join("").length <= 60000,
    "Для OpenAI выберите до 5 файлов общим объёмом до 60 000 символов. Можно разделить материал.",
  );
  const memory = mode.startsWith("recent") ? recent(thread.messages) : [];
  for (const text of [message, ...documents, ...memory.map((m) => m.text)]) {
    fail(
      !/\bsk-[\w-]{20,}|\bBearer\s+[\w.-]{16,}|-----BEGIN [\w ]*PRIVATE KEY-----/iu.test(
        text,
      ),
      "Обнаружены данные доступа. Уберите их из текста или начните новый чат.",
    );
    fail(
      !/(?:вставь|поставь|внеси|заполни|выставь)\s+(?:в\s+ведомость\s+)?оценки\s*[:2-5]|(?:ф\.?\s*и\.?\s*о\.?|фамили[ия])\s*(?:студент|обучающ)|(?:экзаменационн|аттестационн|стипендиальн)ая ведомость.{0,500}(?:подпись|оценка)|(?:^|\n)\s*(?:\d+[.)]?\s+)?[А-ЯЁ][а-яё-]+\s+[А-ЯЁ]\.\s*[А-ЯЁ]\.\s+[\d+-]/isu.test(
        text,
      ),
      "Похоже на именной список. Работайте с ведомостью через Поварёнка локально, без OpenAI.",
    );
  }
  return { memory, documents };
}

const clean = (s, n) =>
  typeof s === "string" && s.length <= n ? s.trim() : "";
const unique = (a) =>
  new Set(a.map((s) => s.toLowerCase().replace(/\s+/gu, " "))).size ===
  a.length;
function question(raw, index) {
  if (
    !raw ||
    !Array.isArray(raw.items) ||
    !Array.isArray(raw.answer) ||
    !Array.isArray(raw.targets)
  )
    return null;
  const { type, answer, points } = raw;
  const prompt = clean(raw.prompt, 1600),
    explanation = clean(raw.explanation, 1800);
  const items = raw.items.map((v) => clean(v, 450)),
    targets = raw.targets.map((v) => clean(v, 450));
  if (
    !prompt ||
    !explanation ||
    !Number.isInteger(points) ||
    points < 1 ||
    points > 100 ||
    !["single_choice", "long_text", "ordering", "matching"].includes(type) ||
    items.length > 8 ||
    targets.length > 8 ||
    !items.every(Boolean) ||
    !targets.every(Boolean) ||
    !unique(items) ||
    !unique(targets) ||
    (type === "long_text" ? items.length : items.length < 2) ||
    (type === "matching" ? targets.length !== items.length : targets.length) ||
    answer.length !== (type === "single_choice" ? 1 : items.length) ||
    !answer.every((v) => Number.isInteger(v) && v >= 0 && v < items.length) ||
    new Set(answer).size !== answer.length
  )
    return null;
  return {
    title: "Задание " + (index + 1),
    type,
    prompt,
    items,
    targets,
    answer,
    explanation,
    maxScore: points,
  };
}

export function readCabinetResult(raw, message) {
  const text = readConversationText(raw?.text, message);
  if (
    !text ||
    text.length > 15000 ||
    !Array.isArray(raw.rounds) ||
    !Array.isArray(raw.sections)
  )
    return null;
  const title = clean(raw.title, 170);
  if (raw.kind === "reply")
    return raw.rounds.length || raw.sections.length ? null : { text };
  if (!title) return null;
  if (["docx", "html", "md"].includes(raw.kind) && !raw.rounds.length) {
    const artifact = readArtifact({
      title,
      format: raw.kind,
      summary: "",
      sections: raw.sections,
    });
    return artifact ? { text, artifact } : null;
  }
  if (
    !["test", "exam", "olympiad"].includes(raw.kind) ||
    raw.sections.length ||
    !raw.rounds.length ||
    raw.rounds.length > 10
  )
    return null;
  const groups = [],
    prompts = [];
  for (const r of raw.rounds) {
    const heading = clean(r?.title, 145);
    if (
      !heading ||
      !Array.isArray(r.questions) ||
      !r.questions.length ||
      r.questions.length + prompts.length > 40 ||
      !Number.isInteger(r.minutes) ||
      r.minutes < 0 ||
      r.minutes > 600
    )
      return null;
    const questions = r.questions.map(question);
    if (questions.includes(null)) return null;
    prompts.push(...questions.map((q) => q.prompt));
    groups.push({
      title: heading,
      workTitle: title,
      seconds: r.minutes * 60,
      questions,
      sources: [],
      standardStatus: "no_program",
      reviewed: false,
    });
  }
  if (!unique(prompts)) return null;
  const work = { title, profile: raw.kind, groups };
  const draft = project(title, raw.kind === "olympiad" ? "olympiad" : "test");
  draft.rounds = assistantRounds(groups);
  if (validateProject(draft).length) return null;
  const data = assignmentFromWork(work);
  return data ? { text, work, data, count: prompts.length } : null;
}
