import express from "express";
import { assistantRounds } from "../shared/authoring.js";
import { project as draftProject, TYPES } from "../shared/catalog.js";
import {
  chatEditFields,
  maxAssistantRules,
  maxChatMessage,
  readChatDecision,
} from "../shared/assistant-chat.mjs";
import {
  artifactDownload,
  artifactIntent,
  readArtifact,
} from "../shared/assistant-artifact.mjs";
import {
  imageIntent,
  maxAssistantImageBytes,
} from "../shared/assistant-image.mjs";
import {
  maxWorkFiles,
  maxWorkInstruction,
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
import { historyContext, retrieveExcerpts } from "./assistant-retrieval.mjs";
import { fail, id } from "./util.mjs";

const modelFailure = "Помощник не закончил запрос. Попробуйте ещё раз.";
const normalize = (value) => value.toLowerCase().replace(/ё/g, "е").trim();
const links = (projects) => projects.map(({ id, title }) => ({ id, title }));
const lectureList = (documents, request) =>
  documents.map((document) => ({
    title: document.title,
    preview: retrieveExcerpts(document, request, 2)
      .map(({ excerpt, locator }) => locator + " · " + excerpt)
      .join("\n"),
  }));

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

  function save(thread, data) {
    const { id: key, owner, revision, updatedAt, ...content } = thread;
    return history.put(key, owner, revision, { ...content, ...data });
  }

  function append(thread, role, text, data = {}, extra = {}) {
    const key = extra.id || id("turn");
    if (thread.messages.some((message) => message.id === key)) return thread;
    const messages = [
      ...thread.messages,
      { id: key, role, text, ...extra },
    ].slice(-40);
    return save(thread, { ...data, messages });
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

  function detail(thread) {
    const job = jobs.get(thread.pendingId);
    return {
      id: thread.id,
      title: thread.title,
      target: thread.target,
      messages: thread.messages.map(({ artifact, ...message }) =>
        artifact
          ? {
              ...message,
              artifact: { title: artifact.title, format: artifact.format },
            }
          : message,
      ),
      materials: (thread.materials || []).map(({ title }) => title),
      proposal: thread.proposal,
      pending: job ? { state: job.state, progress: job.progress } : null,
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
    route + "/:threadId/turns/:turnId/document",
    auth,
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      const turn = thread.messages.find(({ id }) => id === req.params.turnId);
      const artifact = readArtifact(turn?.artifact);
      fail(artifact, "Документ не найден.", 404);
      const file = await artifactDownload(artifact);
      res.set("Cache-Control", "private, no-store");
      res.set("X-Content-Type-Options", "nosniff");
      res.set(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; sandbox",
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
    route + "/:threadId/turns/:turnId/image",
    auth,
    privateRoute(async (req, res) => {
      const thread = await current(req.user, req.params.threadId);
      const picture = thread.messages.find(
        ({ id }) => id === req.params.turnId,
      )?.picture;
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
      send(res, detail(job ? await current(req.user, thread.id) : thread));
    }),
  );

  app.post(
    [route + "/message", route + "/:threadId/message"],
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
      const incoming = await parseMaterials(req, res);
      if (res.destroyed) return;
      const original = req.body?.instruction;
      fail(
        original === undefined ||
          (typeof original === "string" && original.length <= maxChatMessage),
        "Сократите сообщение до 12 000 символов.",
      );
      const text =
        original?.trim() ||
        (incoming.length
          ? "Составь учебную работу по приложенным лекциям."
          : "");
      fail(text, "Напишите сообщение или прикрепите лекцию.");
      const thread = key
        ? await active(await current(user, key))
        : createThread(user);
      checkQueue(user.id);
      const pending = jobs.get(thread.pendingId);
      fail(
        !pending || pending.state === "clarify",
        "Дождитесь ответа или остановите запрос.",
        409,
      );
      const targetId =
        req.body?.projectId === undefined
          ? thread.target?.id
          : req.body.projectId;
      const visible = service.visible(user, "project");
      const target = visible.find((project) => project.id === targetId) || null;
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
      const title = thread.messages.length
        ? thread.title
        : text.replace(/\s+/g, " ").slice(0, 84);
      const attachments = incoming.map(({ title }) => title);
      const documents = pending
        ? [...pending.documents, ...incoming]
        : incoming.length
          ? incoming
          : thread.materials || [];
      if (pending) {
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
      const previousArtifact = thread.messages.findLast(
        (item) => item.artifact,
      )?.artifact;
      const artifactFormat = artifactIntent({
        message: text,
        previousArtifact,
      });
      const wantsImage = !artifactFormat && imageIntent({ message: text });
      if (
        !artifactFormat &&
        !wantsImage &&
        pending?.work &&
        (targetId || "") === (thread.target?.id || "")
      ) {
        const updated = await append(
          thread,
          "user",
          text,
          { materials: documents },
          { attachments },
        );
        pending.documents = documents;
        pending.input.lectures = lectureList(
          pending.documents,
          pending.input.instruction + "\n" + text,
        );
        resume(pending, text);
        return send(res.status(202), detail(updated));
      }
      const teacherRules = await history.rules(user.id);
      const recentMessages = historyContext(thread.messages);
      const job = enqueue({
        actor: user.id,
        documents,
        chat: {
          threadId: thread.id,
          original: pending?.chat.original || text,
          replies: pending
            ? [...(pending.input.replies || pending.chat.replies), text]
            : [],
          revisions: Object.fromEntries(
            projectList.map((p) => [p.id, p.revision]),
          ),
        },
        input: {
          kind: "chat",
          artifactEnabled: true,
          teacherRules,
          previousArtifact: artifactFormat ? previousArtifact : undefined,
          ...(wantsImage
            ? { imageScope: { owner: user.id, thread: thread.id } }
            : {}),
          mathEnabled: true,
          message: text,
          ...(pending?.chat.mathClarification
            ? {
                calculationContext: [
                  pending.chat.original,
                  ...pending.chat.replies,
                ],
              }
            : {}),
          history: recentMessages,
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
          attachments: documents.map((document) => ({
            title: document.title,
            pages: document.pages.length,
            excerpts: retrieveExcerpts(
              document,
              text,
              Math.min(12, Math.floor(16 / documents.length)),
            ).map(({ excerpt, locator }) => ({ text: excerpt, locator })),
          })),
        },
      });
      try {
        const updated = await append(
          thread,
          "user",
          text,
          {
            title,
            materials: documents,
            target: target ? links([target])[0] : null,
            pendingId: job.id,
          },
          { attachments },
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
        { pendingId: null, ...data },
        { id: job.replyId, ...extra },
      );
  }

  return {
    serial,
    async completePlan(job, value) {
      const thread = await jobThread(job);
      const user = ownerOf(job);
      if (!thread || !user) return false;
      if (value?.action === "image" && job.input.imageScope) {
        if (value.pictureId === job.id) {
          await settle(
            job,
            "Иллюстрация готова.",
            {},
            { picture: { id: job.id } },
          );
        } else {
          const notice =
            value.reason === "image_storage_full"
              ? "Место для иллюстраций закончилось. Освободите место, удалив старый чат с изображениями."
              : value.reason === "description"
                ? "Укажите, что должно быть на иллюстрации, в пределах 2000 символов."
                : value.reason === "offline"
                  ? "Генератор изображений на компьютере колледжа сейчас недоступен."
                  : "Помощник не смог подготовить изображение. Попробуйте упростить описание.";
          await settle(job, notice);
        }
        return false;
      }
      if (value?.action === "artifact") {
        const artifact = readArtifact(value.artifact);
        if (artifact && artifact.format === artifactIntent(job.input)) {
          await settle(
            job,
            artifact.summary || "Документ готов.",
            {},
            { artifact },
          );
        } else {
          await settle(
            job,
            "Помощник не смог собрать документ. Уточните тему или попросите подготовить его по частям.",
          );
        }
        return false;
      }
      const decision = readChatDecision(value);
      if (!decision) {
        await settle(job, modelFailure);
        return false;
      }
      const { action, text, instruction, roundId, edits } = decision;
      if (action === "clarify" && job.chat.replies.length < 3) {
        job.chat.mathClarification = decision.mathClarification === true;
        await waitForReply(job, text);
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
        await settle(job, text);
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
      job.chat.work = {
        action,
        target,
        revision,
        roundId: round?.id,
        roundTitle: round?.title,
      };
      job.projectId = target?.id || null;
      job.work = true;
      job.cache = new Map();
      job.contexts = [];
      job.input = {
        kind: "work",
        profile:
          workProfile(job.input.message) ||
          workProfile(job.chat.original) ||
          workProfile(instruction),
        teacherRules: job.input.teacherRules,
        instruction: job.chat.original.slice(0, maxWorkInstruction),
        contextInstruction:
          instruction === job.chat.original ? "" : instruction,
        replies: [...job.chat.replies],
        inProject: Boolean(target),
        lectures: lectureList(
          job.documents,
          [job.chat.original, ...job.chat.replies].join("\n"),
        ),
      };
      resume(job);
      return true;
    },

    async clarify(job, question) {
      const thread = await jobThread(job);
      if (thread)
        await append(thread, "assistant", question, {}, { id: job.replyId });
    },

    async finish(job, state, result) {
      if (state === "ready" && result?.work && job.chat.work) {
        const { action, target, revision, roundId, roundTitle } = job.chat.work;
        const groups = result.work.groups;
        const total = groups.reduce(
          (n, group) => n + group.questions.length,
          0,
        );
        await settle(
          job,
          `Подготовил заданий — ${total}. Проверьте работу, ключи и источники перед сохранением.`,
          {
            proposal: {
              id: id("proposal"),
              action,
              target,
              revision,
              roundId,
              roundTitle,
              work: result.work,
            },
            ...(target ? { target } : {}),
          },
        );
      } else if (state === "failed" || state === "cancelled") {
        await settle(
          job,
          state === "cancelled"
            ? "Запрос остановлен."
            : result?.error || modelFailure,
          {},
          state === "cancelled" ? { id: id("turn") } : {},
        );
      }
    },
  };
}
