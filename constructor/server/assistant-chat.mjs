import { cabinetContext, readCabinetResult } from "./assistant-cabinet.mjs";
import { createHash } from "node:crypto";
import { cabinetHost } from "../shared/platform-origin.js";
import express from "express";
import { assistantRounds } from "../shared/authoring.js";
import { project as draftProject, TYPES } from "../shared/catalog.js";
import {
  chatEditFields,
  chatEfforts,
  maxAssistantRules,
  maxChatAnswer,
  maxChatMessage,
  openAIModel,
  readChatDecision,
  readConversationText,
  referencesChatMaterial,
} from "../shared/assistant-chat.mjs";
import {
  artifactDownload,
  artifactFromWork,
  artifactIntent,
  readArtifact,
} from "../shared/assistant-artifact.mjs";
import {
  explicitIntent,
  readIntent,
  readWorkBrief,
} from "../shared/assistant-intent.mjs";
import { planAnswer } from "./assistant-plan.mjs";
import { automaticEffort, guide, profileFor, profiles, wantsCollege, canVisit, pages } from "../shared/companion.mjs";
import { attachScanExcerpts, readEvidence } from "../shared/assistant-evidence.mjs";
import {
  readReconciliation,
  reconciliationArtifact,
  reconciliationMode,
  reconciliationSources,
  reviseReconciliation,
} from "../shared/assistant-reconciliation.mjs";
import { sourceChunkBytes } from "../shared/assistant-sources-files.mjs";
import { assistantFailure } from "../shared/assistant-jobs.mjs";
import {
  imageIntent,
  wantsPhoto,
  maxAssistantImageBytes,
} from "../shared/assistant-image.mjs";
import {
  continueWork,
  maxWorkFiles,
  maxWorkInstruction,
  maxWorkQuestions,
  workProfile,
} from "../shared/assistant-work.mjs";
import { validateProject } from "./domain.mjs";
import { maxLectureText } from "./assistant-documents.mjs";
import {
  evaluateMath,
  mathInputIssue,
  mathReply,
  mathSource,
} from "../shared/assistant-math.mjs";
import { historyContext, priorPublicSources, retrieveExcerpts } from "./assistant-retrieval.mjs";
import { assignmentDownload, assignmentFromWork, assignmentIntent, creationText, variants } from "./assistant-assignment.mjs";
import { bankRequest, readBank } from "../shared/assistant-bank.mjs";
import { imageSearchLinks, webImageRequest, nextImageRequest } from "./assistant-web-images.mjs";
import { fail, id } from "./util.mjs";

const modelFailure = "Локальные модели сейчас не смогли дать готовый ответ. Ваше сообщение в истории чата.";
const openaiErrors = {
  model: "Модель " + openAIModel.label + " недоступна проекту OpenAI. Проверьте доступ к модели в настройках проекта.",
  budget: "Лимит запросов к OpenAI исчерпан. Доступно до 10 запросов в день и 100 в месяц по UTC.",
  offline: "Нет соединения с OpenAI. Проверьте доступ к сервису на компьютере колледжа.",
  auth: "OpenAI отклонил доступ. Проверьте подключение ключа и доступ к модели.",
  busy: "OpenAI временно ограничил запросы. Попробуйте позже.",
  invalid: "Не удалось получить готовый ответ от OpenAI.",
  timeout: "Время ожидания ответа OpenAI истекло. Запрос не повторялся.",
  quota: "Проверьте баланс и лимиты проекта OpenAI.",
  blocked: "Запрос к OpenAI отклонён. Проверьте текст сообщения.",
};

export function openaiReply(value, message) {
  if (value?.backend === "openai") {
    if (value.action === "answer") {
      const text = readConversationText(value.text, message);
      const answer = "OpenAI · " + openAIModel.label + "\n\n" + text;
      if (text && answer.length <= maxChatAnswer) return answer;
    }
    if (value.action === "unavailable" && typeof value.reason === "string" &&
        Object.hasOwn(openaiErrors, value.reason)) return openaiErrors[value.reason];
  }
  return openaiErrors.invalid;
}
const normalize = (value) => value.toLowerCase().replace(/ё/g, "е").trim();
const links = (projects) => projects.map(({ id, title }) => ({ id, title }));
const freshSubject =
  /^(?:(?:а\s+)?теперь[,:\s]+|давай(?:те)?[,:\s]+|пожалуйста[,:\s]+)*(?:(?:совсем\s+)?(?:нов[а-яё]+|друг[а-яё]+)\s+(?:задан|вопрос|тем|поручен)|(?:забудь(?:те)?|отмени(?:те)?)\s+(?:предыдущ|прошл)|(?:объясни(?:те)?|расскажи(?:те)?|что\s+такое|почему|зачем)(?!\p{L})|как\s+(?!(?:и\s+)?(?:раньше|обычно|прежде|(?:в|на|у)\s+(?:предыдущ|прошл)\p{L}*)(?!\p{L})))/iu;
const referringToEarlier =
  /^(?:(?:а|и|да|нет|теперь|ещё|еще|ну|хорошо|давай(?:те)?)[,\s]+)*(?:так\s+же|такую\s+же|такой\s+же|то\s+же|аналогично|продолж|добав|замен|передел|исправ|сократ|дополни|упрости|усложни|по\s+(?:этой|той\s+же)|для\s+(?:первого|второго|третьего|студентов|участников))|(?<!\p{L})(?:это|его|её|предыдущее|предыдущую|ту\s+же|те\s+же|той\s+же|ещё\s+\d+|еще\s+\d+)(?!\p{L})/iu;
const compactContext = (value, limit) =>
  typeof value === "string"
    ? value.replace(/\s+/gu, " ").trim().slice(0, limit)
    : "";
const canRetryPicture = (reason) =>
  Boolean(reason && reason !== "image_paused");
const lectureList = (documents, request) =>
  documents.map((document) => ({
    title: document.title,
    preview: retrieveExcerpts(document, request, 2)
      .map(({ excerpt, locator }) => locator + " · " + excerpt)
      .join("\n"),
  }));

function summaryOfWork(work, planned = []) {
  return {
    title: compactContext(work.title, 240),
    profile: work.profile,
    groups: work.groups.slice(0, 20).map((group, index) => {
      const block = planned[index];
      const types = [...new Set(group.questions.map(({ type }) => type))];
      const tests = types.filter(
        (type) => type === "single_choice" || type === "multiple_choice" || type === "long_text",
      );
      return {
        title: compactContext(group.title, 160),
        workTitle: compactContext(group.workTitle, 200),
        topic: compactContext(block?.topic || group.title, 230),
        count: group.questions.length,
        format:
          block?.format ||
          (tests.length === types.length
            ? "test"
            : tests.length
              ? "mixed"
              : "interactive"),
        ...(types.length === 1 ? { itemType: types[0] } : {}),
        ...(block?.directions
          ? { directions: compactContext(block.directions, 250) }
          : {}),
      };
    }),
  };
}

function earlierWork(thread, target) {
  const saved = thread.lastWork;
  const proposal = thread.proposal;
  if (proposal?.work) {
    const remembered = saved?.state === "draft" ? saved : null;
    return {
      ...(remembered || summaryOfWork(proposal.work)),
      action: proposal.action,
      state: "draft",
      projectId: proposal.target?.id,
      roundId: proposal.roundId,
    };
  }
  if (saved?.state === "saved" && saved.projectId === target?.id) return saved;
  if (!target) return undefined;
  const rounds = target.rounds || [];
  return {
    ...summaryOfWork({
      title: target.title,
      profile: target.kind === "test" ? "test" : "olympiad",
      groups: rounds.map((round) => ({ ...round, workTitle: target.title })),
    }),
    action: "create",
    state: "saved",
    projectId: target.id,
    ...(rounds.length === 1 ? { roundId: rounds[0].id } : {}),
  };
}

function followupSearch(thread, text, clarification) {
  if (clarification)
    return [
      text,
      ...clarification.replies.slice().reverse(),
      clarification.instruction,
    ].join("\n");
  if (!referringToEarlier.test(text)) return text;
  const prior = thread.messages
    .filter((message) => message.role === "user")
    .slice(-2)
    .reverse()
    .map((message) => compactContext(message.text, 1800));
  return [text, ...prior].join("\n");
}

function context(project) {
  let remaining = 24;
  return {
    id: project.id,
    title: project.title,
    description: String(project.description || "").slice(0, 900),
    subject: project.subject,
    audience: project.audience,
    rounds: project.rounds.slice(0, 12).map((round) => ({
      id: round.id,
      title: round.title,
      instructions: String(round.instructions || "").slice(0, 350),
      questionCount: round.questions.length,
      questions: round.questions
        .slice(0, 10)
        .filter(() => remaining-- > 0)
        .map((q) => ({
          id: q.id,
          title: String(q.title).slice(0, 160),
          type: q.type,
        })),
    })),
  };
}

function draftChanges(project, edits) {
  const changes = [];
  const used = new Set();
  for (const { scope, field, value, roundId, questionId } of edits) {
    const round = roundId && project.rounds.find((item) => item.id === roundId);
    const question =
      questionId && round?.questions?.find((item) => item.id === questionId);
    const item = question || round || project;
    if ((roundId && !round) || (questionId && !question)) return null;
    if (scope !== (question ? "question" : round ? "round" : "project"))
      return null;
    const label = chatEditFields[scope];
    const key = item.id + "/" + field;
    if (
      !Object.hasOwn(label, field) ||
      used.has(key) ||
      (field === "title" && !value)
    )
      return null;
    used.add(key);
    const next = value.slice(
      0,
      field === "title" ? (question ? 1000 : 240) : 3000,
    );
    const previous = String(item[field] || "");
    if (previous === next) continue;
    changes.push({
      scope,
      field,
      roundId,
      questionId,
      value: next,
      previous,
      label: label[field],
      location: item.title,
    });
    item[field] = next;
  }
  return changes;
}

function projectReport(project) {
  const types = new Map();
  for (const round of project.rounds) {
    for (const q of round.questions) {
      const label = TYPES[q.type] || q.type;
      types.set(label, (types.get(label) || 0) + 1);
    }
  }
  const issues = validateProject(project);
  const lines = [
    `«${project.title}». Туров или разделов — ${project.rounds.length}, заданий — ${[...types.values()].reduce((a, b) => a + b, 0)}.`,
    [...types].map(([label, count]) => `${label} — ${count}`).join(", "),
    issues.length
      ? `Замечаний по структуре — ${issues.length}.`
      : "Проверка структуры и ключей не выявила ошибок.",
    ...issues.slice(0, 16).map((issue) => "• " + issue),
    issues.length > 16 ? "Остальные замечания доступны в редакторе." : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export function createAssistantProjects(service, user, work) {
  const titles = new Map();
  for (const group of work.groups) {
    if (!titles.has(group.workTitle)) titles.set(group.workTitle, []);
    titles.get(group.workTitle).push(group);
  }
  return [...titles].map(([title, groups]) => {
    const kind = ["olympiad", "quest"].includes(work.profile)
      ? "olympiad"
      : "test";
    const project = draftProject(title, kind);
    project.rounds = assistantRounds(groups);
    return service.createProject(user, { project });
  });
}

export function registerAssistantChat(
  app,
  {
    api,
    auth,
    wrap,
    send,
    service,
    history,
    jobs,
    enabled,
    online,
    openaiOnline,
    photos,
    prune,
    checkQueue,
    parseMaterials,
    enqueue,
    resume,
    waitForReply,
    cancel,
  },
) {
  const { store } = service;
  const route = api + "/assistant/chats";

  const mutations = new Map();

  function serial(owner, callback) {
    const previous = mutations.get(owner) || Promise.resolve();
    const next = previous.catch(() => {}).then(callback);
    mutations.set(owner, next);
    return next.finally(() => {
      if (mutations.get(owner) === next) mutations.delete(owner);
    });
  }

  const privateRoute = (callback) =>
    wrap((req, res) => serial(req.user.id, () => callback(req, res)));

  function save(thread, data, sources) {
    const { id: key, owner, revision, updatedAt, ...content } = thread;
    return history.put(key, owner, revision, { ...content, ...data }, sources);
  }

  function append(thread, role, text, data = {}, extra = {}) {
    const key = extra.id || id("turn");
    if (thread.messages.some((message) => message.id === key)) return thread;
    const messages = [
      ...(data.messages || thread.messages),
      { id: key, role, text, ...extra },
    ].slice(-40);
    return save(thread, { ...data, messages }, extra.sources?.map(({ id }) => id));
  }

  async function appendUser(thread, text, data, attachments, uploads, flags = {}) {
    if (!uploads.length) return append(thread, "user", text, data, { attachments, ...flags });
    const sources = uploads.map(({ document }) => ({
      id: document.sourceId, title: document.title, mime: document.mime,
      size: document.size, hash: document.hash,
    }));
    try {
      for (const { document, bytes } of uploads) {
        await history.stageSource(thread.owner, thread.id, document, bytes);
      }
      return await append(thread, "user", text, {
        ...data, sourceFiles: [...(thread.sourceFiles || []), ...sources],
      }, { ...flags, attachments, sources: sources.map(({ id, title }) => ({ id, title })) });
    } catch (error) {
      await Promise.allSettled(sources.map(({ id }) => history.dropSource(thread.owner, thread.id, id)));
      throw error;
    }
  }

  async function current(user, key) {
    const thread = await history.get(user.id, key);
    fail(thread?.owner === user.id, "Чат не найден.", 404);
    return thread;
  }

  function ownerOf(job) {
    const user = store.user(job.actor);
    return user?.active ? user : null;
  }

  async function jobThread(job) {
    const thread = await history.get(job.actor, job.chat.threadId);
    return thread?.pendingId === job.id ? thread : null;
  }

  function assignmentFile(data, request, format) {
    if (!data) return {};
    const primary = request.formats.length ? request.primary :
      format === "docx" && request.keys ? "teacher" : format === "html" ? (request.keys ? "quiz" : "score") : "student";
    return { assignment: { data, primary, reveal:request.keys } };
  }

  function detail(thread) {
    const job = jobs.get(thread.pendingId);
    return {
      id: thread.id,
      title: thread.title,
      target: thread.target,
      messages: thread.messages.map(({ artifact, comparison, assignment, ...message }) =>
        assignment ? {
          ...message,
          assignment: { primary: assignment.primary, reveal:assignment.reveal },
          artifact: { title: assignment.data.title, format:["quiz","score"].includes(assignment.primary) ? "html" : "docx" },
        } : artifact
          ? {
              ...message,
              artifact: { title: artifact.title, format: artifact.format, ...(comparison ? { reconciliation: true } : {}) },
            }
          : message,
      ),
      materials: (thread.materials || []).map(({ title }) => title),
      proposal: thread.proposal,
      pending: job
        ? { state: job.state, progress: job.progress, stage: job.stage }
        : thread.clarification
          ? { state: "clarify" }
          : null,
    };
  }

  function active(thread) {
    if (!thread.pendingId) return thread;
    prune();
    const job = jobs.get(thread.pendingId);
    if (
      job &&
      ["preparing", "queued", "running", "clarify"].includes(job.state)
    )
      return thread;
    if (thread.clarification) return save(thread, { pendingId: null });
    return append(
      thread,
      "assistant",
      job?.result?.error ||
        "Запрос завершился без результата. Его можно отправить ещё раз.",
      { pendingId: null },
    );
  }

  const createThread = (user) => ({
    id: id("chat"),
    owner: user.id,
    revision: null,
    messages: [],
    proposal: null,
    pendingId: null,
  });

  app.get(
    route + "/settings",
    auth,
    privateRoute(async (req, res) =>
      send(res, { rules: await history.rules(req.user.id) }),
    ),
  );

  app.put(
    route + "/settings",
    auth,
    express.json({ limit: "16kb" }),
    privateRoute(async (req, res) => {
      const rules = req.body?.rules;
      fail(
        typeof rules === "string" && rules.length <= maxAssistantRules,
        "Сократите правила до 2000 символов.",
      );
      send(res, { rules: await history.saveRules(req.user.id, rules) });
    }),
  );

  app.get(
    route + "/:threadId/sources/:sourceId",
    auth,
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      const source = (thread.sourceFiles || []).find(({ id }) => id === req.params.sourceId);
      fail(source, "Исходный файл не найден.", 404);
      const parts = [];
      for (let offset = 0, part = 0; offset < source.size; offset += sourceChunkBytes, part++) {
        if (res.destroyed) return;
        const encoded = await history.sourcePart(req.user.id, thread.id, source.id, part);
        fail(typeof encoded === "string", "Исходный файл недоступен.", 404);
        parts.push(Buffer.from(encoded, "base64"));
      }
      const bytes = Buffer.concat(parts);
      fail(bytes.length === source.size && createHash("sha256").update(bytes).digest("hex") === source.hash,
        "Файл не прошёл проверку целостности.", 503);
      res.set("Cache-Control", "private, no-store");
      res.set("X-Content-Type-Options", "nosniff");
      res.set("Content-Security-Policy", "default-src 'none'; sandbox");
      res.attachment(source.title);
      res.set("Content-Type", source.mime);
      res.send(bytes);
    }),
  );

  app.get(
    route + "/:threadId/turns/:turnId/document",
    auth,
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      const turn = thread.messages.find(({ id }) => id === req.params.turnId);
      if (turn?.assignment) {
        const { data, primary } = turn.assignment;
        const variant = req.query.variant ?? primary;
        fail(variants.includes(variant), "Неизвестный формат задания.", 400);
        const file = await assignmentDownload(data,variant);
        res.set("Cache-Control", "private, no-store");
        res.set("X-Content-Type-Options", "nosniff");
        res.set("Content-Security-Policy", "default-src 'none'; sandbox");
        res.attachment("document." + file.extension);
        res.set("Content-Type", file.contentType);
        return res.send(file.bytes);
      }
      const artifact = readArtifact(turn?.artifact);
      fail(artifact, "Документ не найден.", 404);
      const illustration = turn.illustrationId
        ? await history.picture(req.user.id, thread.id, turn.illustrationId)
        : null;
      const origin = req.hostname === cabinetHost
        ? "https://" + cabinetHost
        : process.env.CONSTRUCTOR_PUBLIC_ORIGIN || req.protocol + "://" + req.get("host");
      const references = (turn.comparison?.files || []).map(({ id, title }) => ({
        title,
        url: new URL(route + "/" + thread.id + "/sources/" + id, origin).href,
      }));
      const file = await artifactDownload(artifact, {
        png: illustration ? Buffer.from(illustration, "base64") : undefined,
        references,
      });
      res.set("Cache-Control", "private, no-store");
      res.set("X-Content-Type-Options", "nosniff");
      res.set(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
      );
      res.attachment("document." + file.extension);
      res.set("Content-Type", file.contentType);
      res.send(Buffer.from(file.bytes));
    }),
  );

  app.post(
    route + "/:threadId/clear-materials",
    auth,
    privateRoute(async (req, res) => {
      const thread = await active(await current(req.user, req.params.threadId));
      fail(
        !thread.pendingId,
        "Сначала дождитесь ответа или остановите запрос.",
        409,
      );
      send(res, detail(await save(thread, { materials: [] })));
    }),
  );

  app.get(
    [
      route + "/:threadId/turns/:turnId/image",
      route + "/:threadId/turns/:turnId/image/:variant",
    ],
    auth,
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      const turn = thread.messages.find(({ id }) => id === req.params.turnId);
      const variant = Number(req.params.variant || 0);
      const picture =
        turn?.pictures?.[variant] || (!variant ? turn?.picture : null);
      fail(
        picture && typeof picture.id === "string",
        "Изображение не найдено.",
        404,
      );
      const encoded = await history.picture(req.user.id, thread.id, picture.id);
      fail(typeof encoded === "string", "Изображение не найдено.", 404);
      const png = Buffer.from(encoded, "base64");
      fail(
        png.length <= maxAssistantImageBytes &&
          png.subarray(0, 8).toString("hex") === "89504e470d0a1a0a",
        "Изображение не удалось открыть.",
        404,
      );
      res.set("Cache-Control", "private, no-store");
      res.set("X-Content-Type-Options", "nosniff");
      res.type("png").send(png);
    }),
  );

  app.put(
    route + "/:threadId/turns/:turnId/feedback",
    auth,
    express.json({ limit: "8kb" }),
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      const note =
        typeof req.body?.note === "string" ? req.body.note.trim() : "";
      const choice = req.body?.choice || "note";
      fail(
        note.length <= 1200 && ["note", "example", "rule"].includes(choice),
        "Сократите замечание до 1200 символов.",
      );
      const turn = thread.messages.find(
        ({ id, role }) => id === req.params.turnId && role === "assistant",
      );
      fail(turn, "Ответ не найден.", 404);
      if (choice === "rule") {
        fail(note, "Напишите правило, которое нужно запомнить.");
        const rules = await history.rules(req.user.id);
        const updated = rules.split("\n").includes(note)
          ? rules
          : [rules, note].filter(Boolean).join("\n");
        fail(
          updated.length <= maxAssistantRules,
          "Освободите место в разделе «Мои правила».",
        );
        await history.saveRules(req.user.id, updated);
      }
      const messages = thread.messages.map((item) =>
        item.id === turn.id
          ? { ...item, feedback: note ? { note, choice } : undefined }
          : item,
      );
      send(res, detail(await save(thread, { messages })));
    }),
  );

  app.get(
    route,
    auth,
    privateRoute(async (req, res) => {
      send(res, await history.list(req.user.id));
    }),
  );

  app.get(
    route + "/:threadId",
    auth,
    privateRoute(async (req, res) => {
      send(
        res,
        detail(await active(await current(req.user, req.params.threadId))),
      );
    }),
  );

  app.delete(
    route + "/:threadId",
    auth,
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      await history.remove(thread.owner, thread.id, thread.revision);
      const job = jobs.get(thread.pendingId);
      if (job) await cancel(job, false);
      send(res, {});
    }),
  );

  app.post(
    route + "/:threadId/cancel",
    auth,
    privateRoute(async (req, res) => {
      const thread = await active(await current(req.user, req.params.threadId));
      const job = jobs.get(thread.pendingId);
      if (job) await cancel(job);
      const cancelled = job
        ? await current(req.user, thread.id)
        : thread.clarification
          ? await append(thread, "assistant", "Запрос остановлен.", {
              clarification: null,
              pendingId: null,
            })
          : thread;
      send(res, detail(cancelled));
    }),
  );

  app.post(
    [
      route + "/message",
      route + "/:threadId/message",
      route + "/:threadId/turns/:illustrationTurn/retry-image",
    ],
    auth,
    privateRoute(async (req, res) => {
      const user = req.user;
      const key = req.params.threadId;
      fail(
        enabled && online() && history.online(),
        "ИИ-чат сейчас недоступен. Проверьте подключение компьютера колледжа.",
        503,
      );
      if (key) await current(user, key);
      checkQueue(user.id);
      const retain = history.sourceOnline();
      const parsed = await parseMaterials(req, res, retain);
      const uploads = retain ? parsed : [];
      const incoming = retain ? uploads.map(({ document }) => document) : parsed;
      if (res.destroyed) return;
      const provider = req.body?.provider;
      fail(provider === undefined || provider === "openai", "Неизвестный режим чата.");
      if (provider === "openai") {
        fail(user.role === "owner", "Режим OpenAI доступен только владельцу.", 403);
        fail(openaiOnline(user), "OpenAI сейчас недоступен.", 503);
        fail(!req.params.illustrationTurn && (!incoming.length || req.body.cabinet) &&
          [undefined, false, "false"].includes(req.body.webSearch),
          "Поиск в интернете и иллюстрации доступны в локальном режиме.");
      }
      const original = req.body?.instruction;
      fail(
        original === undefined ||
          (typeof original === "string" && original.length <= maxChatMessage),
        "Сократите сообщение до 12 000 символов.",
      );
      const text =
        original?.trim() ||
        (incoming.length
          ? "Изучи приложенные материалы полностью."
          : "");
      fail(text, "Напишите сообщение или прикрепите лекцию.");
      if (provider === "openai") {
        fail(!/\bsk-[a-zA-Z0-9_-]{20,}|\bBearer\s+[a-zA-Z0-9._-]{16,}/i.test(text),
          "В сообщении обнаружен возможный ключ доступа. Удалите его перед отправкой.");
      }
      const requestedEffort = req.body?.effort;
      const requestedWebSearch = req.body?.webSearch;
      const webSearch = requestedWebSearch === true || requestedWebSearch === "true";
      fail(
        requestedEffort === undefined ||
          (typeof requestedEffort === "string" && Object.hasOwn(chatEfforts, requestedEffort)),
        "Неизвестный режим рассуждения.",
      );
      const thread = key
        ? await active(await current(user, key))
        : createThread(user);
      const illustrate =
        req.params.illustrationTurn &&
        thread.messages.find(
          (turn) =>
            turn.id === req.params.illustrationTurn &&
            turn.artifact?.format === "html" &&
            !turn.illustrationId &&
            turn.retry === text,
        );
      fail(
        !req.params.illustrationTurn || illustrate,
        "Документ для иллюстрации недоступен.",
        404,
      );
      checkQueue(user.id);
      const pending = jobs.get(thread.pendingId);
      fail(
        !pending || pending.state === "clarify",
        "Дождитесь ответа или остановите запрос.",
        409,
      );
      const title = thread.messages.length
        ? thread.title
        : text.replace(/\s+/g, " ").slice(0, 84);
      // An explicit picture uses the metered image route even from the paid text panel.
      const directImage = !thread.clarification && !pending &&
        explicitIntent({ message: text, previousPicture: thread.messages.findLast(t => t.picture)?.picture })?.action === "image";
      if (provider === "openai" && !directImage) {
        fail(!thread.clarification && !pending,
          "Завершите уточнение или откройте новый чат для OpenAI.", 409);
        const enhanced = req.body.cabinet !== undefined;
        const cabinet = enhanced ? cabinetContext(thread, incoming, req.body.cabinet, text) : undefined;
        const saveDraft = enhanced && req.body.saveDraft === "yes";
        // Old clients still send one isolated text. Do not infer consent from history.
        const job = enqueue({
          actor: user.id,
          chat: { threadId: thread.id, saveDraft },
          input: { kind: "chat", intentV2: true, provider, message: text, ...(cabinet ? { cabinet } : {}) },
        });
        try {
          const updated = await appendUser(thread, text, {
            title, pendingId: job.id, ...(incoming.length ? { materials: incoming } : {}),
          }, incoming.map(d => d.title), uploads, enhanced ? { openai: true } : {});
          resume(job);
          return send(res.status(202), detail(updated));
        } catch (error) {
          jobs.delete(job.id);
          throw error;
        }
      }
      const profile = typeof req.body?.companion === "string" && Object.hasOwn(profiles,req.body.companion)
        ? profileFor(req.body.companion) : null;
      const page = typeof req.body?.screen === "string" && canVisit(req.body.screen,user) ? req.body.screen : "";
      const effort = requestedEffort ?? (profile ? automaticEffort(text, incoming.length>0) : undefined);
      let siteHelp = null;
      const previous = thread.messages.at(-1)?.college;
      const manual = req.body?.college === "yes";
      const localReply=async (answer,extra={})=>{
        const messages=[...thread.messages,{id:id("turn"),role:"user",text}];
        const updated=await append(thread,"assistant",answer,{title,messages},extra);
        return send(res.status(202),detail(updated));
      };
      if(!directImage && !incoming.length && !pending && !thread.clarification && !illustrate && !webSearch) {
        const sourceQuestion = thread.materials?.length && referencesChatMaterial(text);
        const lastTurn = thread.messages.at(-1);
        if (profile && !manual && !sourceQuestion) {
          const plan = planAnswer(text,lastTurn?.planQuery);
          if (plan) {
            const {text:answer,...extra}=plan;
            return localReply(answer,extra);
          }
        }
        if(manual || (!sourceQuestion && wantsCollege(text,!!previous))){
          const follow = previous && !wantsCollege(text);
          const last = follow ? thread.messages.findLast(t=>t.role==="user")?.text : "";
          const query = (text.slice(0,620)+(last?" (предыдущий вопрос — "+last.slice(0,210)+")":"")).trim();
          const result = await history.college(query,follow?previous.map(d=>d.id):[]).catch(()=>null);
          const fallback={id:"directory",title:"Документы и локальные акты",url:"https://gorlkts.gosuslugi.ru/svedeniya-ob-obrazovatelnoy-organizatsii/dokumenty/"};
          if(!result) return localReply("Библиотека колледжа сейчас недоступна. Откройте официальный раздел или повторите вопрос позже.",{college:[fallback]});
          const sources=result.sources.filter(s=>s.kind==="official"&&/^https:\/\/gorlkts\.gosuslugi\.ru\/(netcat_files|files|uploads)\//.test(s.url)).slice(0,3);
          const college=sources.map(({id,title,url,excerpts})=>({id,title,url:excerpts[0]?.url||url,locator:excerpts[0]?.locator}));
          if(!sources.length)return localReply("Не нашёл подтверждения в доступных документах колледжа. Уточните тему или название положения.",{college:[fallback]});
          if(!sources.some(s=>s.excerpts.length)||/^(?:найди|открой|покажи|дай ссылку|где скачать) (?:мне )?(?:положени|устав|приказ|правила|документ|локальн)/iu.test(text))
            return localReply("Нашёл материалы на официальном сайте. Проверьте название и редакцию в оригинале.",{college});
          const job=enqueue({actor:user.id,chat:{threadId:thread.id,college},input:{
            kind:"chat",intentV2:true,college:true,message:query,
            attachments:sources,history:[],effort:effort||"standard",
          }});
          try{
            const updated=await appendUser(thread,text,{title,pendingId:job.id},[],[]);
            resume(job);return send(res.status(202),detail(updated));
          }catch(error){jobs.delete(job.id);throw error}
        }
        if(profile && !sourceQuestion){
          const tip=guide(text,page,user,lastTurn?.navigate);
          if(tip && !tip.reason)return localReply(tip.text,tip.target?{navigate:tip.target}:{});
          siteHelp=tip;
        }
      }
      const targetId =
        req.body?.projectId === undefined
          ? thread.target?.id
          : req.body.projectId;
      const visible = service.visible(user, "project");
      const target = visible.find((project) => project.id === targetId) || null;
      const changedTarget =
        req.body?.projectId !== undefined &&
        (targetId || "") !== (thread.target?.id || "");
      const textForSearch = normalize(text);
      const words = textForSearch.match(/[\p{L}\p{N}]{4,}/gu) || [];
      const rank = (project) => {
        const title = normalize(project.title);
        if (!title) return 0;
        return (
          (project.id === target?.id ? 50 : 0) +
          (textForSearch.includes(title) ? 100 : 0) +
          words.filter((word) => title.includes(word)).length
        );
      };
      const candidates = visible
        .map((project) => ({ project, score: rank(project) }))
        .sort((a, b) => b.score - a.score);
      const projectList = candidates.slice(0, 35).map(({ project }) => project);
      const detailed = candidates
        .filter(({ score }) => score > 0)
        .slice(0, 2)
        .map(({ project }) => project);
      const attachments = incoming.map(({ title }) => title);
      const previousDocument = thread.messages.findLast(
        (item) => item.artifact,
      );
      const lastResponse = thread.messages.findLast(({ role }) => role === "assistant");
      const exportRequest = assignmentIntent(text);
      if (exportRequest.existing && !incoming.length && !illustrate && !pending) {
        const wantsProject = changedTarget || /выбранн|текущую работу|из проекта/iu.test(text);
        const previous = lastResponse?.assignment?.data;
        const currentWork = !wantsProject && (previous || (thread.proposal?.work &&
          (thread.lastWork?.turnId === lastResponse?.id || /тест|задани|банк|черновик|эту работу/iu.test(text)) &&
          assignmentFromWork(thread.proposal.work)));
        const useProject = target && (wantsProject || lastResponse?.applied ||
          /тест|задани|черновик|эту работу/iu.test(text));
        if (currentWork || useProject) {
          const material = currentWork || assignmentFromWork(target,true);
          fail(material,"Для выгрузки нужна работа с 1–40 заданиями на выбор ответа, порядок, соответствие, классификацию или с развёрнутым ответом.",422);
          const messages = [...thread.messages, {id:id("turn"),role:"user",text}];
          const updated = await append(thread,"assistant",
            "Подготовил файлы из тех же заданий. Формулировки и ключи сохранены.",
            {messages, title, target:target ? links([target])[0] : null, clarification:null},
            assignmentFile(material,exportRequest));
          return send(res.status(202),detail(updated));
        }
      }
      const explicitDocument = referencesChatMaterial(text) ||
        /(?<!\p{L})(?:эт\p{L}*|предыдущ\p{L}*|готов\p{L}*|последн\p{L}*)\s+(?:документ|файл|отч[её]т)\p{L}*/iu.test(text);
      const previousArtifact = lastResponse?.id === previousDocument?.id || explicitDocument
        ? previousDocument?.artifact
        : undefined;
      const previousReport = previousDocument?.comparison;
      const artifactFormat = artifactIntent({
        message: text,
        previousArtifact,
      });
      const lastPictureTurn = thread.messages.findLast(
        (item) => item.picture || item.pictures?.length,
      );
      const imageVariant =
        Number(
          text.match(/(?:вариант|картинк[ауе])\s+([1-9]\d*)/iu)?.[1] || 1,
        ) - 1;
      const previousPicture = (lastPictureTurn?.pictures || [
        lastPictureTurn?.picture,
      ])[imageVariant];
      const requestIntent = explicitIntent({
        message: text,
        previousArtifact,
        previousPicture,
        history: thread.messages,
      });
      const imageSearch = !artifactFormat && !illustrate
        ? (!incoming.length && nextImageRequest(text, lastResponse)) || webImageRequest(text) : null;
      const excludedImages = imageSearch?.more ? thread.messages.flatMap((turn) =>
        turn.imageSearchLinks?.[0]?.url === imageSearchLinks(imageSearch.query)[0]?.url
          ? (turn.webImages || []).flatMap(({ page, preview }) => [page, preview]) : []) : [];
      const wantsImage = !imageSearch && !artifactFormat && imageIntent({ message: text });
      const unanswered = thread.clarification;
      const choosesFormat =
        unanswered &&
        /формат|(?:word|docx).{0,30}html|html.{0,30}(?:word|docx)/iu.test(
          unanswered.question,
        ) &&
        /^(?:(?:да|нет)[,\s]+)?(?:выбираю\s+|в\s+(?:формате\s+)?)?(?:docx|word|ворд|html|markdown|md)[.!\s]*$/iu.test(
          text,
        );
      const independent =
        Boolean(illustrate || imageSearch) ||
        (!choosesFormat && requestIntent && requestIntent.action !== "chat") ||
        freshSubject.test(text) ||
        changedTarget;
      const clarification = independent ? null : unanswered;
      const documents = clarification
        ? [...(thread.materials || []), ...incoming]
        : incoming.length
          ? incoming
          : thread.materials || [];
      const repeatBank = !incoming.length && lastResponse?.study &&
        /^(?:пожалуйста[,\s]+)?(?:повтори|попробуй (?:ещ[её] раз|снова)|переделай|сделай заново)(?: (?:запрос|задание|тест|вс[её]|банк))?[.! ]*$/iu.test(text)
        ? thread.messages.slice(Math.max(0,thread.messages.findLastIndex(t=>t.role==="user" && t.sources?.length))).findLast(t=>t.role==="user" && bankRequest(t.text,true,true,false,documents)?.count)?.text
        : null;
      const bank = !imageSearch && !illustrate &&
        bankRequest(repeatBank || text, documents.length > 0, Boolean(incoming.length || repeatBank || (text === thread.messages.findLast(t=>t.role==="user" && t.sources?.length)?.text)), Boolean(lastResponse?.study),documents);
      fail(!(bank?.minutes > 600), "Время работы не должно превышать 600 минут.");
      fail(!bank?.invalid, "Проверьте количество заданий. Можно подготовить от 1 до 40 заданий за раз.");
      const reconciliation = !bank && reconciliationMode(text, documents.filter(({ sourceId }) => sourceId).length,
        previousReport, Boolean(incoming.length), Boolean(lastResponse?.comparison));
      const normalizedMessage = normalize(text);
      const materialContext = Boolean(incoming.length) || referencesChatMaterial(text) ||
        documents.some(({ title }) => title.length >= 5 && normalizedMessage.includes(normalize(title))) ||
        Boolean(lastResponse?.citations?.length && referringToEarlier.test(text));
      if (clarification) {
        fail(
          text.length <= 2500,
          "Сократите ответ на уточнение до 2500 символов.",
        );
        fail(
          documents.length <= maxWorkFiles,
          "До 5 лекций на одно поручение.",
        );
        fail(
          documents
            .flatMap(({ pages }) => pages)
            .reduce((size, page) => size + page.text.length, 0) <=
            maxLectureText,
          "Суммарный текст превышает 240 000 символов. Разделите материалы.",
        );
      }
      const taskMessage = exportRequest.create && !bank && !clarification &&
        !/та же тема|тема прежняя|такой же|добавь|исправь|переделай|сократи/iu.test(text)
        ? creationText(exportRequest.request) : exportRequest.request;
      const searchText = followupSearch(thread, text, clarification);
      if (
        clarification?.kind === "work" &&
        !bank &&
        !reconciliation &&
        !artifactFormat &&
        !wantsImage &&
        pending?.work &&
        (targetId || "") === (thread.target?.id || "")
      ) {
        const updated = await appendUser(
          thread,
          text,
          { materials: documents, clarification: null },
          attachments,
          uploads,
        );
        pending.documents = documents;
        pending.input.lectures = lectureList(documents, searchText);
        resume(pending, text);
        return send(res.status(202), detail(updated));
      }
      const rules = await history.rules(user.id);
      const teacherRules = profile ? [
        siteHelp && "О кабинете отвечай только по этой справке, не выдумывай кнопки. "+siteHelp.text,
        page && "Открыт раздел «"+pages[page][0]+"». Не видишь содержимое экрана.",
        "Сразу дай результат простыми словами. Не повторяй вопрос. Если тема не задана, примеры по профилю «"+profile.skill+"».",
        rules,
      ].filter(Boolean).join(" ") : rules;
      const recentMessages = historyContext(thread.messages, text);
      // A classifier guess alone must never expose a private message or spend image credits.
      // Only send the current approved instruction, never a derived task or a lecture.
      const wantsGeneration = !imageSearch && !incoming.length && !webSearch && !manual &&
        (illustrate || requestIntent?.action === "image" || requestIntent?.includeImage);
      if (wantsGeneration) cabinetContext({ messages: [] }, [], "fresh", text);
      const job = enqueue({
        actor: user.id,
        ...(wantsGeneration ? {
          photoBucket: photos.bucket(req),
          photoMessage: text,
          photoEdit: requestIntent?.reviseImage === true,
        } : {}),
        excludedImages,
        documents,
        chat: {
          threadId: thread.id,
          ...(illustrate ? { illustrate: illustrate.id } : {}),
          ...(siteHelp?.target ? { navigate: siteHelp.target } : {}),
          original: clarification?.instruction || text,
          ...(taskMessage !== text ? { taskMessage } : {}),
          replies: clarification ? [...clarification.replies, text] : [],
          ...(thread.proposal?.work ? { proposalId: thread.proposal.id } : {}),
          revisions: Object.fromEntries(
            projectList.map((p) => [p.id, p.revision]),
          ),
        },
        input: {
          kind: "chat",
          intentV2: true,
          ...(effort ? { effort } : {}),
          ...(imageSearch ? { imageSearch } : {}),
          ...(bank ? { bank } : {}),
          ...(webSearch && !bank && !reconciliation && !imageSearch ? { webSearch: true, webPriorSources: priorPublicSources(lastResponse, text) } : {}),
          ...(reconciliation ? { reconciliation, previousReport } : {}),
          materialContext,
          ...(lastResponse ? { recentCabinetWork: Boolean(
            lastResponse.id === thread.lastWork?.turnId || lastResponse.projects?.length ||
            (thread.proposal?.work && lastResponse.text.startsWith("Подготовил заданий")),
          ) } : {}),
          ...(illustrate ? { retryIllustration: true } : {}),
          scope: { owner: user.id, thread: thread.id },
          artifactEnabled: true,
          teacherRules,
          previousArtifact,
          previousPicture,
          ...(requestIntent?.reviseImage && previousPicture && lastPictureTurn && !imageSearch ? {
            previousScene: lastPictureTurn.scene || thread.messages
              .slice(0, thread.messages.indexOf(lastPictureTurn))
              .findLast(turn => turn.role === "user")?.text?.slice(0, 2000),
          } : {}),
          ...(wantsImage
            ? { imageScope: { owner: user.id, thread: thread.id } }
            : {}),
          mathEnabled: true,
          message: repeatBank || taskMessage,
          ...(clarification
            ? {
                clarification,
                pendingClarification: true,
                ...(clarification.kind === "math"
                  ? {
                      calculationContext: [
                        clarification.instruction,
                        ...clarification.replies,
                      ],
                    }
                  : {}),
              }
            : {}),
          history: recentMessages,
          previousWork: earlierWork(
            changedTarget
              ? { ...thread, proposal: null, lastWork: null }
              : thread,
            target,
          ),
          projects: links(projectList),
          currentProjectId: target?.id || "",
          details: detailed.map(context),
          pendingDraft: thread.proposal?.work
            ? {
                action: thread.proposal.action,
                title: thread.proposal.work.title,
                projectId: thread.proposal.target?.id,
                roundId: thread.proposal.roundId,
                groups: thread.proposal.work.groups.map((group) => ({
                  title: group.title,
                  workTitle: group.workTitle,
                  count: group.questions.length,
                  examples: group.questions
                    .slice(0, 2)
                    .map(({ type, prompt }) => ({
                      type,
                      prompt: prompt.slice(0, 120),
                    })),
                })),
              }
            : undefined,
          attachments: documents.map((document) => {
            const limit = reconciliation ? 6 : Math.min(12, Math.floor(16 / documents.length));
            const excerpts = reconciliation && document.pages.length <= limit
              ? document.pages.filter(({ text }) => text).map(({ text, locator }) => ({ text: text.slice(0, 900), locator }))
              : retrieveExcerpts(document, searchText, limit).map(({ excerpt, locator }) => ({ text: excerpt, locator }));
            return {
              title: document.title,
              pages: document.pages.length,
              ...(document.sourceId ? {
                sourceId: document.sourceId,
                scanPages: document.pages.flatMap(({ ocrPage }) => ocrPage === undefined ? [] : [ocrPage]),
              } : {}),
              excerpts,
            };
          }),
        },
      });
      try {
        const updated = await appendUser(
          thread,
          text,
          {
            title,
            materials: documents,
            target: target ? links([target])[0] : null,
            clarification: null,
            pendingId: job.id,
          },
          attachments,
          uploads,
        );
        if (pending) await cancel(pending, false);
        resume(job);
        send(res.status(202), detail(updated));
      } catch (error) {
        jobs.delete(job.id);
        throw error;
      }
    }),
  );

  app.post(
    route + "/:threadId/apply/:proposalId",
    auth,
    privateRoute(async (req, res) => {
      const thread = await active(await current(req.user, req.params.threadId));
      const { proposalId } = req.params;
      if (thread.messages.some((message) => message.applied === proposalId))
        return send(res, detail(thread));
      const proposal = thread.proposal;
      fail(
        proposal?.id === proposalId && !thread.pendingId,
        "Сначала дождитесь ответа или запросите новый предпросмотр.",
        409,
      );
      const key = "assistant-draft-apply:" + req.user.id;
      const projects = store.transaction(() => {
        // Keep only draft IDs here so a lost acknowledgement cannot apply the proposal twice.
        const previous = store.request(key, proposalId);
        if (previous)
          return JSON.parse(previous).map((id) =>
            service.get(req.user, "project", id),
          );
        let projects;
        if (proposal.action === "create") {
          projects = createAssistantProjects(service, req.user, proposal.work);
        } else {
          const project = service.get(
            req.user,
            "project",
            proposal.target.id,
            true,
          );
          fail(
            project.revision === proposal.revision &&
              project.status !== "archived",
            "Работа изменилась после предпросмотра. Попросите помощника подготовить изменения заново.",
            409,
          );
          if (proposal.action === "add") {
            const rounds = assistantRounds(proposal.work.groups);
            if (proposal.roundId) {
              project.rounds
                .find((round) => round.id === proposal.roundId)
                .questions.push(...rounds.flatMap((round) => round.questions));
            } else {
              project.rounds.push(...rounds);
            }
          } else {
            fail(
              draftChanges(project, proposal.changes)?.length ===
                proposal.changes.length,
              "Состав работы изменился. Запросите новый предпросмотр.",
              409,
            );
          }
          projects = [
            service.saveProject(req.user, project.id, {
              project,
              expectedRevision: proposal.revision,
            }),
          ];
        }
        store.request(
          key,
          proposalId,
          projects.map(({ id }) => id),
        );
        return projects;
      });
      const result = await append(
        thread,
        "assistant",
        proposal.action === "create"
          ? "Черновик сохранён. Его можно открыть в редакторе."
          : "Изменения внесены в рабочий черновик.",
        {
          proposal: null,
          target: projects.length === 1 ? links(projects)[0] : null,
          ...(proposal.work && projects.length === 1
            ? {
                lastWork: {
                  ...earlierWork(thread, null),
                  state: "saved",
                  projectId: projects[0].id,
                  roundId:
                    proposal.roundId ||
                    (projects[0].rounds.length === 1
                      ? projects[0].rounds[0].id
                      : undefined),
                },
              }
            : {}),
        },
        { projects: links(projects), applied: proposalId },
      );
      send(res, detail(result));
    }),
  );

  async function settle(job, text, data = {}, extra = {}) {
    const thread = await jobThread(job);
    if (thread)
      await append(
        thread,
        "assistant",
        text,
        { pendingId: null, clarification: null, ...data },
        { id: job.replyId, ...extra },
      );
  }

  return {
    serial,
    async completePlan(job, value) {
      const thread = await jobThread(job);
      const user = ownerOf(job);
      if (!thread || !user) return false;
      if (job.input.college) {
        const result = readEvidence(
          value?.action === "evidence" ? value.evidence : null,
          job.input,
        );
        const text = result.citations.length
          ? result.text
          : "Точный ответ по документам подтвердить не удалось. Проверьте найденные материалы или уточните вопрос.";
        const college = result.citations.length
          ? result.citations.map((c, index) => {
              const doc = job.chat.college.find(
                (d) => d.url.split("#")[0] === c.url?.split("#")[0],
              );
              return {
                id: doc?.id || String(index),
                title: c.title,
                url: c.url || doc?.url,
                locator: c.locator,
              };
            })
          : job.chat.college;
        await settle(job, text, {}, { citations: result.citations, college });
        return false;
      }
      if (job.input.provider === "openai") {
        if (user.role !== "owner") {
          await settle(job, "Доступ к OpenAI изменён.");
          return false;
        }
        if (job.input.cabinet && value?.backend === "openai" && value.action === "cabinet") {
          const answer = readCabinetResult(value.result, job.input.message);
          if (!answer) {
            await settle(job, "Ответ OpenAI не прошёл проверку структуры или ключей. Сократите задание или уточните требования. Работа не сохранена.");
            return false;
          }
          const prefix = "OpenAI · " + openAIModel.label + "\n\n";
          if (!answer.work) {
            await settle(job, prefix + answer.text, {}, { openai: true, ...(answer.artifact ? {artifact:answer.artifact} : {}) });
            return false;
          }
          const { work, count, data } = answer;
          const file = assignmentFile(data, assignmentIntent(job.input.message));
          const lastWork = { ...summaryOfWork(work), action:"create", turnId:job.replyId, instruction:job.input.message };
          const note = "Заданий — " + count + ", туров — " + work.groups.length + ". Проверьте содержание и ключи перед проведением.";
          if (!job.chat.saveDraft) {
            await settle(job, prefix + note, {
              proposal: {id:id("proposal"), action:"create", work}, lastWork:{...lastWork,state:"draft"},
            }, { openai:true, ...file });
            return false;
          }
          // Exactly one new private draft. The model cannot choose a project ID,
          // edit a saved work, publish, share, write marks or invoke a tool.
          const key = "assistant-openai-create:" + user.id;
          const projects = store.transaction(() => {
            const previous = store.request(key, job.id);
            if (previous) return JSON.parse(previous).map(pid => service.get(user, "project", pid));
            const result = createAssistantProjects(service, user, work);
            store.request(key, job.id, result.map(p => p.id));
            return result;
          });
          await settle(job, prefix + "Сохранил личный черновик «" + work.title + "». " + note, {
            target: links(projects)[0], proposal:null,
            lastWork:{ ...lastWork, state:"saved", projectId:projects[0].id },
          }, { openai:true, projects:links(projects), ...file });
          return false;
        }
        await settle(job, openaiReply(value, job.input.message));
        return false;
      }
      if (job.input.bank) {
        if (value?.action !== "bank") {
          await settle(job, "Не удалось завершить разбор файлов на компьютере колледжа. Повторите запрос.", {}, { retry: job.input.message });
          return false;
        }
        const { text, work, study } = readBank(value, job.documents, job.input.bank);
        const format = artifactIntent(job.input);
        const file = format === "md" && work ? {artifact:artifactFromWork(work,"md",{includeKeys:assignmentIntent(job.input.message).keys})}
          : assignmentFile(assignmentFromWork(work), assignmentIntent(job.input.message),format);
        await settle(job, text, work ? {
          proposal: { id: id("proposal"), action: "create", work },
          lastWork: { ...summaryOfWork(work), state: "draft", turnId: job.replyId,
            action: "create", instruction: job.input.message },
        } : {}, { study, ...file, ...(!work && job.input.bank.count ? {retry:job.input.message} : {}) });
        return false;
      }
      if (job.input.imageSearch) {
        const { query, count, more } = job.input.imageSearch;
        const { images = [], unavailable = [], checked = 0 } = job.input.webImages || {};
        const text = images.length
          ? 'По запросу «' + query + '» найдено ' + (more ? 'ещё ' : '') + images.length + ' из ' + count + '.'
          : !query
            ? 'Укажите тему поиска. Например, «Найди фотографии слоёного теста».'
            : more && checked
              ? "Пока нет новых изображений по этой теме. Можно продолжить поиск в Яндексе или Google."
            : checked
              ? 'По запросу «' + query + '» подходящих изображений не нашлось. Уточните тему или размер.'
              : 'Сейчас не удалось получить результаты поиска изображений.';
        await settle(job, [text, unavailable.length ? "Площадки без ответа · " + unavailable.join(", ") + "." : ""].filter(Boolean).join("\n\n"),
          {}, {
            ...(query ? { imageSearchLinks: imageSearchLinks(query), imageRequest: job.input.imageSearch } : {}),
            ...(images.length ? { webImages: images } : query && !checked ? { retry: job.input.message } : {}),
          });
        return false;
      }
      const intent = job.input.intentV2 && readIntent(value?.intent, job.input);
      if (value?.action === "reconciliation" && job.input.reconciliation) {
        const previous = job.input.previousReport;
        const report = job.input.reconciliation === "revise" && previous
          ? reviseReconciliation(value.report, previous)
          : readReconciliation(value.report, reconciliationSources(job.input.attachments, value.scans));
        const artifact = report && readArtifact(reconciliationArtifact(report));
        if (!artifact) {
          await settle(job, "Предыдущий отчёт доступен в чате. Можно повторить правку.", {}, { retry: job.input.message });
          return false;
        }
        await settle(job, artifact.summary, {}, { artifact, comparison: report });
        return false;
      }
      const readablePictures = (entries) =>
        (Array.isArray(entries) ? entries.slice(0, 3) : [])
          .filter(
            (item, index) =>
              item?.id === (index ? job.id + "-" + index : job.id),
          )
          .map(({ id, width, height }) => ({
            id,
            width:
              Number.isInteger(width) && width > 0 && width <= 1536
                ? width
                : 768,
            height:
              Number.isInteger(height) && height > 0 && height <= 1536
                ? height
                : 768,
          }));
      if (
        value?.action === "image" &&
        (job.chat.illustrate ||
          job.input.imageScope ||
          ["image", "diagram"].includes(intent?.action))
      ) {
        const pictures = readablePictures(
          value.pictures || (value.pictureId ? [{ id: value.pictureId }] : []),
        );
        const scene = [intent?.reviseImage && job.input.previousScene, job.input.message]
          .filter(Boolean).join("\n").slice(-2000);
        const note = pictures.length
          ? (intent?.action === "diagram"
              ? "Схема готова."
              : wantsPhoto(scene)
                ? (pictures.length > 1 ? "Фотографии созданы в OpenAI." : "Фотография создана в OpenAI.")
                : "Иллюстрация готова в OpenAI.") +
            (value.reason ? " " + assistantFailure(value.reason) : "")
          : assistantFailure(value.reason);
        const changed =
          job.chat.illustrate && pictures[0]
            ? thread.messages.map((turn) =>
                turn.id === job.chat.illustrate
                  ? {
                      ...turn,
                      illustrationId: pictures[0].id,
                      retry: undefined,
                    }
                  : turn,
              )
            : null;
        await settle(job, note, changed ? { messages: changed } : {}, {
          ...(pictures.length ? { picture: pictures[0], pictures, ...(intent?.action === 'image' ? { scene } : {}) } : {}),
          ...(canRetryPicture(value.reason) &&
          (intent?.action === "diagram" || value.reason !== "offline") &&
          !job.chat.illustrate
            ? { retry: job.input.message }
            : {}),
        });
        return false;
      }
      if (value?.action === "artifact") {
        const artifact = readArtifact(value.artifact);
        if (
          artifact &&
          artifact.format ===
            (intent?.action === "artifact"
              ? intent.format
              : artifactIntent(job.input))
        ) {
          const illustration = intent?.includeImage
            ? readablePictures(value.pictures)[0]
            : null;
          await settle(
            job,
            [
              artifact.summary || "Документ готов.",
              value.reason ? assistantFailure(value.reason) : "",
            ]
              .filter(Boolean)
              .join("\n"),
            {},
            {
              artifact,
              ...(illustration ? { illustrationId: illustration.id } : {}),
              ...(canRetryPicture(value.reason) &&
              typeof value.retry === "string"
                ? { retry: value.retry.slice(0, maxChatMessage) }
                : {}),
            },
          );
        } else {
          await settle(
            job,
            "Помощник не смог собрать документ. Уточните тему или попросите подготовить его по частям.",
          );
        }
        return false;
      }
      if (value?.action === "evidence") {
        const evidenceInput = job.input.webSearch && !value.localMaterials
          ? { ...job.input, attachments: job.input.webSources || [] }
          : { ...job.input, attachments: attachScanExcerpts(job.input.attachments, value.scans, job.input.message) };
        const evidence = readEvidence(value.evidence, evidenceInput);
        await settle(
          job,
          job.input.webSearch && !value.localMaterials && !job.input.webSources?.length
            ? "Интернет-поиск не вернул источников. Попробуйте указать более короткий запрос."
            : evidence?.text || "По доступным материалам ответ пока не подтверждён.",
          {},
          evidence?.citations?.length ? {
            citations: evidence.citations,
            ...(job.input.webSearch && !value.localMaterials ? { webSearched: true } : {}),
          } : {},
        );
        return false;
      }
      const decision = readChatDecision(value);
      if (!decision) {
        await settle(job, modelFailure, {}, { retry: job.input.message });
        return false;
      }
      const { action, text, instruction, roundId, edits } = decision;
      if (
        action === "clarify" &&
        job.chat.replies.length <
          (job.input.intentV2 && !decision.mathClarification ? 1 : 3)
      ) {
        job.chat.mathClarification = decision.mathClarification === true;
        const firstQuestion = text.indexOf("?");
        await waitForReply(
          job,
          firstQuestion < 0 ? text : text.slice(0, firstQuestion + 1),
        );
        return true;
      }
      if (action === "calculate") {
        const result = mathInputIssue(decision.math, mathSource(job.input))
          ? null
          : evaluateMath(decision.math);
        await settle(
          job,
          result
            ? mathReply(result, decision.math.operation)
            : "Расчёт не прошёл проверку. Уточните исходные числа, формулу или требуемые единицы.",
        );
        return false;
      }
      if (action === "answer" || action === "clarify") {
        await settle(job, text, {}, job.chat.navigate && canVisit(job.chat.navigate,user) ? { navigate:job.chat.navigate } : {});
        return false;
      }
      let project;
      const projectId = decision.projectId || thread.target?.id;
      const writable = action === "add" || action === "update";
      if (action !== "create") {
        try {
          if (Object.hasOwn(job.chat.revisions, projectId))
            project = service.get(user, "project", projectId, writable);
        } catch (error) {
          if (error.status !== 404) throw error;
        }
        if (!project || (writable && project.status === "archived")) {
          await settle(
            job,
            writable
              ? "Выберите доступную для редактирования работу в поле «Работа для чата» или напишите её точное название."
              : "Уточните название работы или выберите её в поле «Работа для чата».",
          );
          return false;
        }
      }
      const target = project ? links([project])[0] : null;
      const revision = project?.revision;
      if (action === "locate" || action === "inspect") {
        await settle(
          job,
          action === "locate"
            ? `Нашёл «${project.title}».`
            : projectReport(project),
          { target },
          { projects: [target] },
        );
        return false;
      }
      if (project && revision !== job.chat.revisions[project.id]) {
        await settle(
          job,
          "Работа изменилась во время запроса. Повторите поручение для свежей редакции.",
          { target },
        );
        return false;
      }
      if (action === "update") {
        const changes = draftChanges(project, edits);
        if (!changes?.length) {
          await settle(
            job,
            changes
              ? "Указанный текст уже сохранён в работе."
              : "Уточните, какое поле, тур или задание нужно изменить.",
            { target },
          );
        } else {
          await settle(
            job,
            "Подготовил изменения. Проверьте текст перед применением.",
            {
              target,
              proposal: {
                id: id("proposal"),
                action,
                revision,
                target,
                changes,
              },
            },
          );
        }
        return false;
      }
      const round =
        action === "add" && roundId
          ? project.rounds.find((entry) => entry.id === roundId)
          : null;
      if (action === "add" && roundId && !round) {
        await settle(
          job,
          "Уточните название тура, в который добавить задания.",
          {
            target,
          },
        );
        return false;
      }
      if (target) await save(thread, { target });
      const interpreted = value?.workContinuation && continueWork(job.input);
      const continuation =
        interpreted?.action === action &&
        interpreted.workContinuation.mode === value.workContinuation.mode
          ? interpreted.workContinuation
          : null;
      const appendProposal =
        action === "create" &&
        continuation?.mode === "append" &&
        thread.proposal?.id === job.chat.proposalId &&
        thread.proposal?.action === "create"
          ? thread.proposal
          : null;
      const clarification = job.input.clarification;
      const originalIntent = clarification
        ? explicitIntent({
            message: clarification.instruction,
            previousArtifact: job.input.previousArtifact,
          })
        : undefined;
      const contextualExport =
        action === "create" &&
        continuation &&
        intent?.action === "artifact" &&
        value.intent?.action === "create" &&
        value.intent.exportFormat === intent.format
          ? intent.format
          : undefined;
      job.chat.work = {
        action,
        target,
        revision,
        roundId: round?.id,
        roundTitle: round?.title,
        exportFormat:
          contextualExport ||
          (intent?.action === "create" && intent.exportFormat) ||
          (originalIntent?.action === "create" &&
            originalIntent.exportFormat) ||
          undefined,
        includeKeys:
          !/(?:без\s+(?:ответов|ключей)|для\s+(?:учеников|студентов|участников))/iu.test(
            [job.chat.original, ...job.chat.replies].join("\n"),
          ),
        ...(appendProposal ? { appendProposalId: appendProposal.id } : {}),
      };
      job.projectId = target?.id || null;
      job.work = true;
      job.cache = new Map();
      job.contexts = [];
      const previousWork = continuation ? job.input.previousWork : undefined;
      const workBrief =
        action === "create" && intent?.action === "create" && !continuation
          ? readWorkBrief(value.workBrief, job.input)
          : null;
      job.input = {
        kind: "work",
        checkChoiceWording: true,
        profile:
          continuation?.profile ||
          workProfile(job.input.message) ||
          workProfile(job.chat.original) ||
          workBrief?.profile ||
          workProfile(instruction),
        teacherRules: job.input.teacherRules,
        instruction: (job.chat.taskMessage || job.chat.original).slice(0, maxWorkInstruction),
        contextInstruction: [
          instruction === job.chat.original ? "" : instruction,
          previousWork?.instruction,
          previousWork?.contextInstruction,
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, 9_000),
        replies: [...job.chat.replies],
        inProject: Boolean(target),
        ...(workBrief ? { workBrief } : {}),
        ...(continuation
          ? { workContinuation: continuation, previousWork }
          : {}),
        ...(appendProposal
          ? {
              previousQuestionTitles: appendProposal.work.groups
                .flatMap((group) =>
                  group.questions.map(({ prompt }) =>
                    compactContext(prompt, 160),
                  ),
                )
                .filter(Boolean)
                .slice(0, 24),
            }
          : {}),
        lectures: lectureList(
          job.documents,
          [
            job.input.message,
            ...job.chat.replies.slice(0, -1).reverse(),
            job.chat.original !== job.input.message ? job.chat.original : "",
            previousWork?.instruction,
          ]
            .filter(Boolean)
            .join("\n"),
        ),
      };
      resume(job);
      return true;
    },

    async clarify(job, question) {
      const thread = await jobThread(job);
      if (thread)
        await append(
          thread,
          "assistant",
          question,
          {
            clarification: {
              instruction: job.chat.original,
              question,
              replies: [...(job.work ? job.input.replies : job.chat.replies)],
              kind: job.work
                ? "work"
                : job.chat.mathClarification
                  ? "math"
                  : "chat",
            },
          },
          { id: job.replyId },
        );
    },

    async finish(job, state, result) {
      if (state === "ready" && result?.work && job.chat.work) {
        const {
          action,
          target,
          revision,
          roundId,
          roundTitle,
          exportFormat,
          includeKeys,
          appendProposalId,
        } = job.chat.work;
        const thread = appendProposalId ? await jobThread(job) : null;
        const prior = thread?.proposal;
        if (
          appendProposalId &&
          (prior?.id !== appendProposalId || !prior.work)
        ) {
          await settle(job, "Черновик изменился. Повторите дополнение.");
          return;
        }
        const work = prior
          ? {
              ...prior.work,
              groups: [
                ...prior.work.groups,
                ...result.work.groups.map((group) => ({
                  ...group,
                  workTitle: prior.work.groups[0].workTitle,
                })),
              ],
            }
          : result.work;
        const total = work.groups.reduce(
          (n, group) => n + group.questions.length,
          0,
        );
        if (prior && (total > maxWorkQuestions || work.groups.length > 20)) {
          await settle(
            job,
            "Дополнение превысит 40 заданий или 20 разделов. Уменьшите число новых заданий.",
          );
          return;
        }
        const wanted = assignmentIntent([job.chat.original, ...job.chat.replies].join("\n"));
        const file = exportFormat === "md" ? {artifact:artifactFromWork(work, "md", { includeKeys })}
          : assignmentFile(assignmentFromWork(work),wanted,exportFormat);
        const remembered = prior ? earlierWork(thread, null) : null;
        await settle(
          job,
          `Подготовил заданий — ${total}. Проверьте работу, ключи и источники перед сохранением.` +
            (work.groups.some(group => !group.reviewed) ? " Повторная проверка части вопросов не завершилась. Сверьте формулировки и ответы перед выдачей." : "") +
            (exportFormat && !file.artifact && !file.assignment
              ? " Черновик превысил размер экспорта."
              : ""),
          {
            proposal: {
              id: id("proposal"),
              action,
              target,
              revision,
              roundId,
              roundTitle,
              work,
            },
            lastWork: {
              ...summaryOfWork(work, [
                ...(remembered?.groups || []),
                ...(job.plan?.groups || []),
              ]),
              state: "draft",
              turnId: job.replyId,
              action,
              instruction:
                remembered?.instruction ||
                [job.input.instruction, ...job.input.replies]
                  .join("\n")
                  .slice(0, maxWorkInstruction),
              contextInstruction: job.input.contextInstruction,
            },
            ...(target ? { target } : {}),
          },
          file,
        );
      } else if (state === "failed" || state === "cancelled") {
        await settle(
          job,
          state === "cancelled"
            ? "Запрос остановлен."
            : result?.error || modelFailure,
          {},
          state === "cancelled"
            ? { id: id("turn") }
            : { retry: job.input?.message || job.chat.original },
        );
      }
    },
  };
}
