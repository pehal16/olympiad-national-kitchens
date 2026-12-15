import { zipSync, strToU8 } from "fflate";
import {
  formulaRenderer,
  printedPositions,
  wordParagraph,
  wordParts,
} from "../shared/assistant-artifact.mjs";
import { answerInChatRequested } from "../shared/assistant-chat.mjs";
import { mentionedFormats } from "../shared/assistant-intent.mjs";
import { quizHtml } from "./assistant-quiz-html.mjs";

const letters = "АБВГДЕЖЗ";
const types = [
  "long_text",
  "single_choice",
  "multiple_choice",
  "matching",
  "classification",
  "ordering",
];
export const variants = ["student", "teacher", "quiz", "score"];
const wordType =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const quizNoun =
  /(?<!\p{L})(?:тест(?:ы|а|ов|ом|ирование|ирования|у)?|викторин\p{L}*|банк\p{L}*\s+(?:из\s+\d+\s+)?(?:вопрос|задани)|вопрос(?:ов|а|ы)?|задани(?:ем|[яейю]))(?!\p{L})/iu;
const change =
  /(?:та же тема|тема прежняя|такой же|(?:один|два|три|четыре|пять|десять)\s+(?:вопрос|задани|тест)|\d+\s*(?:нов\p{L}*\s+)?(?:вопрос|тест|задани)|(?:добавь|исправь|поменяй|обнови|замени|придумай|измени|расширь|сократи|новый|новую|ещ[её]|другую)\s+(?:\p{L}+\s+){0,2}(?:задани|тест|вопрос|тему|ответ|вариант)|по (?:теме|лекци|файл|материал|документ)|на тему|про\s)/iu;

export function assignmentIntent(text) {
  const request = text.replace(
    /(?<!\p{L})(?:хтмл|аштимэл|аштемель|хтмель|эйчтимэл)(?!\p{L})/giu,
    "HTML",
  );
  const { wanted, exports } = mentionedFormats(request);
  const inline =
    answerInChatRequested(request) ||
    /^(?:(?:а|теперь|пожалуйста)\s+)*(?:как |зачем |почему |что такое |объясни|расскажи|не |переведи|проверь )|(?:исходн\p{L}* код|html[- ]код|код (?:на )?html)/iu.test(
      request,
    );
  const delivery =
    /(?:выгруз|скача|экспорт|оформ|сохра|дай|пришли|сдела|созда|состав|собер|подготов|сформир|передела|верси|файл|документ|для прохожд|пройти|нуж|хочу|теперь)/iu;
  const formats = inline
    ? []
    : [...wanted].filter((f) => f === "html" || f === "docx");
  const topic =
    /(?:по|про|на тему|основам|из)\s+(?:язык\p{L}* |работе в )?(?:html|word|ворд)(?!\p{L})/iu.test(
      request,
    ) && !exports.size;
  if (topic) formats.length = 0;
  const keys =
    !/(?:без\s+(?:(?:правильных|верных|готовых|показа)\s+)?(?:ответ|ключ|решени|подсказ)|не (?:показывай|давай|добавляй|раскрывай)\s+(?:правильн\p{L}*\s+)?(?:ответ|ключ)|для\s+(?:ученик|студент|участник|обучающ))/iu.test(
      text,
    ) || /(?:с ключами|с ответами|покажи правильные ответы)/iu.test(text);
  const primary =
    formats[0] === "html"
      ? keys
        ? "quiz"
        : "score"
      : keys
        ? "teacher"
        : "student";
  const short =
    /^(?:(?:а|теперь|в|и|ещ[её]|пожалуйста|давай|мне)\s+)*(?:html|word|ворд\p{L}*|docx)[.!?,\s]*$/iu.test(
      request,
    );
  const existing =
    formats.length &&
    (delivery.test(request) || short) &&
    !change.test(request) &&
    !/(?:лекци|отч[её]т|сочинени|конспект|таблиц|письм|резюме|картинк|иллюстрац|реферат|заявлени|план урока|нов\p{L}* тест|тест\p{L}*\s+по\s+|(?:вопрос|задани)\p{L}*\s+по\s+)/iu.test(
      request,
    );
  const create =
    formats.length &&
    quizNoun.test(request) &&
    delivery.test(request) &&
    !/(?:поясн|опиши|ответь|отч[её]т|разбор ответов|отзыв|инструкци[юя]|реши тест)/iu.test(
      request,
    );
  return {
    request,
    formats,
    primary,
    keys,
    existing: Boolean(existing),
    create: Boolean(create),
  };
}

// Keep file instructions out of the model's subject text, including two formats in one message.
export function creationText(request) {
  const normalized = request
    .replace(
      /(?<=\p{L})[,.!;]\s*(?:а\s+)?(?:сделай|создай|оформи|сформируй|подготовь)\s+(?:красив\p{L}*\s+)?(?:html|word|ворд\p{L}*|docx)[\s-]+(?:документ\p{L}*|файл\p{L}*)\s+(?:с прохождением|для прохождения|с)\s+тест(?:а|ов|ом)?[.!]*$/iu,
      "",
    )
    .replace(
      /(?<!\p{L})(?:красив\p{L}*\s+)?(?:html|word|ворд\p{L}*|docx)\s+(?:с прохождением|для прохождения|с)\s+тест(?:а|ов|ом)?(?!\p{L})/giu,
      "тест",
    )
    .replace(
      /(?<!\p{L})(?:(?:файл|документ)\s+)?(?:word|ворд\p{L}*|docx|html)(?:[\s-]+(?:документ\p{L}*|файл\p{L}*))?\s+с заданием(?!\p{L})/giu,
      "задание",
    )
    .replace(
      /(?<!\p{L})(?:красив\p{L}*\s+)?(?:html|word|ворд\p{L}*|docx)[\s-]+(?:документ\p{L}*|файл\p{L}*)\s+(?:с прохождением|для прохождения|с)\s+тест(?:а|ов|ом)?(?!\p{L})/giu,
      "тест",
    )
    .replace(
      /(?:\s*[,.;]?\s+(?:и\s+|а также\s+)?(?:выгрузи|оформи|экспортируй|сохрани|пришли|сделай)\s+(?:его\s+|вс[её]\s+)?(?:в\s+)?(?:красив\p{L}*\s+)?(?:формате?\s+|файл\p{L}*\s+)?(?:word|ворд\p{L}*|docx|html))(?:\s+и\s+(?:в\s+)?(?:word|ворд\p{L}*|docx|html))?(?:\s+для прохождения)?[.!]*$/iu,
      "",
    )
    .replace(
      /(?<!\p{L})(?:в\s+(?:формате\s+)?)?(?:word|ворд\p{L}*|docx|html)(?!\p{L})(?:\s+и\s+(?:в\s+)?(?:word|ворд\p{L}*|docx|html))?[\s-]*(?:документ\p{L}*|файл\p{L}*)?(?:\s+для прохождения)?/giu,
      (match, index, body) =>
        /(?:^|\s)(?:по|основам|из|про|на тему|по теме|работе|работы)\s*$/iu.test(
          body.slice(0, index),
        )
          ? match
          : " ",
    )
    .replace(
      /(?<!\p{L})(?:красив\p{L}*|оформленн\p{L}*)\s+(?=(?:тест|викторин|файл))/giu,
      "",
    )
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[\s,.]+$/u, "");
  if (!quizNoun.test(normalized)) return request;
  return normalized.replace(
    /^(?:сделай|создай|подготовь|сформируй|составь|собери)\s+(?:мне\s+)?(?:(?:в виде|для прохождения|с прохождением|с)\s+)?тест(?:ом|а|ирование|ирования)?(?!\p{L})/iu,
    "Составь тест",
  );
}

const clean = (value, limit) => {
  if (typeof value !== "string" || value.length > limit) return "";
  return value
    .toWellFormed()
    .replace(/[\u0000-\u001f\u007f]/gu, " ")
    .trim();
};
function choices(items) {
  if (!Array.isArray(items) || items.length < 2 || items.length > 12)
    return null;
  const labels = items.map((s) => clean(s, 800));
  return labels.every(Boolean) &&
    new Set(labels.map((s) => s.toLowerCase())).size === labels.length
    ? labels
    : null;
}

function fromProject(question) {
  const { config, key, type, title, maxScore } = question;
  if (type === "long_text")
    return { type, prompt: title, maxScore, explanation: question.explanation };
  const rows = config?.options ?? config?.items;
  if (!Array.isArray(rows) || !key) return null;
  const index = (id) => rows.findIndex((entry) => entry.id === id);
  const targets = config.targets || [];
  const answer =
    type === "single_choice"
      ? [index(key.optionId)]
      : type === "multiple_choice"
        ? key.optionIds?.map(index)
        : type === "ordering"
          ? key.order?.map(index)
          : rows.map(({ id }) =>
              targets.findIndex((target) => target.id === key.mapping?.[id]),
            );
  return {
    prompt: title,
    type,
    maxScore,
    items: rows.map((entry) => entry.label),
    targets: targets.map((entry) => entry.label),
    answer,
  };
}

// Only copy the student-facing text and the grading map. Neither source excerpts nor teacher rules are exported.
export function assignmentFromWork(work, project = false) {
  const title = clean(work?.title, 240);
  const groups = project ? work?.rounds : work?.groups;
  if (!title || !Array.isArray(groups)) return null;
  const questions = [];
  for (const group of groups) {
    if (!Array.isArray(group?.questions)) return null;
    const heading = clean(group.title, 240);
    const instructions = clean(group.instructions, 2000);
    for (const item of group.questions) {
      const q = project ? fromProject(item) : item;
      if (!q || !types.includes(q.type) || questions.length >= 40) return null;
      const score = q.maxScore ?? q.points ?? 2;
      if (!Number.isFinite(score) || score <= 0 || score > 10000) return null;
      const prompt = clean(q.prompt, 2000);
      if (q.type === "long_text") {
        if (!prompt) return null;
        questions.push({
          type: q.type,
          heading,
          instructions,
          prompt,
          score,
          items: [],
          targets: [],
          answer: [],
          modelAnswer: clean(q.explanation, 2000),
        });
        continue;
      }
      const items = choices(q.items);
      const map = ["matching", "classification"].includes(q.type);
      const targets = map ? choices(q.targets) : [];
      const answer = q.answer;
      if (
        !prompt ||
        !items ||
        !targets ||
        !Array.isArray(answer) ||
        !answer.length ||
        answer.some(
          (i) =>
            !Number.isInteger(i) ||
            i < 0 ||
            i >= (map ? targets.length : items.length),
        ) ||
        (q.type === "single_choice" && answer.length !== 1) ||
        ((map || q.type === "ordering") && answer.length !== items.length) ||
        (q.type === "matching" && items.length !== targets.length) ||
        (q.type !== "classification" && new Set(answer).size !== answer.length)
      )
        return null;
      const order = printedPositions(items.length, answer);
      const reorder = q.type === "ordering" || q.type === "matching";
      questions.push({
        heading,
        instructions,
        type: q.type,
        prompt,
        score,
        items: q.type === "ordering" ? order.map((i) => items[i]) : items,
        targets: q.type === "matching" ? order.map((i) => targets[i]) : targets,
        answer: reorder
          ? answer.map((i) => order.indexOf(i))
          : q.type === "multiple_choice"
            ? [...answer].sort((a, b) => a - b)
            : [...answer],
      });
    }
  }
  const minutes =
    project && groups.length === 1 ? groups[0].seconds / 60 : work.minutes;
  const timed = Number.isInteger(minutes) && minutes > 0 && minutes <= 600;
  return questions.length
    ? { title, questions, ...(timed ? { minutes } : {}) }
    : null;
}

function letter(index) {
  return (letters + "ИКЛМ")[index];
}
export function keyText(q) {
  if (q.type === "long_text") return q.modelAnswer || "Оценивает преподаватель";
  if (q.targets.length)
    return q.answer.map((n, i) => letter(i) + " → " + (n + 1)).join(", ");
  return q.answer.map(letter).join(q.type === "ordering" ? " → " : ", ");
}
export const directions = {
  long_text: "Дайте развёрнутый ответ. Его проверит преподаватель",
  single_choice: "Выберите один ответ",
  multiple_choice: "Выберите все верные ответы",
  ordering: "Укажите правильную последовательность",
  matching: "Найдите пару для каждого пункта",
  classification: "Выберите категорию для каждого пункта",
};

function worksheet(data, keys, formula) {
  const keep = "<w:keepNext/><w:keepLines/>";
  const p = (value, more = "", bold = false, style = "") =>
    wordParagraph(value, style, false, bold, formula, more);
  const compact = '<w:spacing w:after="22" w:line="260" w:lineRule="auto"/>';
  let body =
    p(data.title, keep, false, "Title") +
    p(
      "ФИО ___________________________________________    Группа __________",
      keep,
    ) +
    p(
      "Дата ____________________                                  Баллы __________ / " +
        Number(data.questions.reduce((n, q) => n + q.score, 0).toFixed(2)),
      keep,
    );
  if (data.minutes)
    body += p("Время выполнения — " + data.minutes + " мин.", keep);
  const keyRows = [];
  for (const [index, q] of data.questions.entries()) {
    const last = data.questions[index - 1];
    if (
      !last ||
      last.heading !== q.heading ||
      last.instructions !== q.instructions
    ) {
      if (q.heading && q.heading !== data.title)
        body += p(q.heading, keep, false, "Heading1");
      if (q.instructions) body += p(q.instructions, keep);
    }
    const num = index + 1;
    body += p(
      num + ". " + q.prompt,
      keep + '<w:spacing w:before="155" w:after="60"/>',
      true,
    );
    body += p(directions[q.type] + ".", keep + compact);
    const short =
      q.items.join("").length < 400 && q.targets.join("").length < 180;
    for (const [i, label] of q.items.entries()) {
      body += p(
        letter(i) + ")  " + label,
        (short ? keep : "<w:keepLines/>") +
          compact +
          '<w:ind w:left="360" w:hanging="360"/>',
      );
    }
    if (q.targets.length)
      body += p(q.targets.map((t, i) => i + 1 + ") " + t).join("     "), keep);
    if (q.type === "long_text") {
      for (let line = 0; line < 5; line++)
        body += p("_".repeat(62), line < 4 ? keep : "");
    } else
      body += p(
        "Ответ  " +
          (q.targets.length
            ? q.items.map((_, i) => letter(i) + " ____").join("  ")
            : "_______________________________"),
        '<w:keepLines/><w:spacing w:before="45" w:after="65"/>',
      );
    keyRows.push(
      p(
        num +
          ".   " +
          keyText(q) +
          "      (" +
          String(q.score).replace(".", ",") +
          " б.)",
        "<w:keepLines/>",
      ),
    );
  }
  if (keys)
    body +=
      p(
        "Ключи для преподавателя",
        keep + "<w:pageBreakBefore/>",
        false,
        "Heading1",
      ) +
      p(data.title, keep, true) +
      keyRows.join("");
  const parts = wordParts({}, formula, [], body);
  const bytes = zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, value]) => [name, strToU8(value)]),
    ),
  );
  return { bytes, extension: "docx", contentType: wordType };
}

export async function assignmentDownload(data, variant) {
  if (!variants.includes(variant) || !data?.questions?.length)
    throw new TypeError("Недоступный формат задания.");
  const interactive = variant === "quiz" || variant === "score";
  const formula = await formulaRenderer({
    ...data,
    format: interactive ? "html" : "docx",
  });
  if (!interactive) return worksheet(data, variant === "teacher", formula);
  return {
    extension: "html",
    contentType: "text/html; charset=utf-8",
    bytes: Buffer.from(quizHtml(data, formula, variant === "quiz", directions)),
  };
}
