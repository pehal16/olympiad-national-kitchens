import { openAIModel } from "../shared/assistant-chat.mjs";
import express from "express";
import { createGuestGuide } from "./guest-guide.mjs";
import { createPhotoQuota } from "./assistant-photo-quota.mjs";
import { createStandby } from "./assistant-standby.mjs";
import { assistantStages } from "../shared/assistant-jobs.mjs";
import multer from "multer";
import { fail, id, safeEqual, token } from "./util.mjs";
import {
  maxTestQuestions,
  readDraft,
  readSource,
  readTestDraft,
  readTestRequest,
} from "../shared/assistant.mjs";
import {
  maxWorkFiles,
  readWorkInstruction,
  readWorkPlan,
  readWorkResult,
  workProfile,
} from "../shared/assistant-work.mjs";
import { assistantQuestions } from "../shared/authoring.js";
import { project as draftProject } from "../shared/catalog.js";
import { maxLectureBytes, readLectures } from "./assistant-documents.mjs";
import { readChatUploads } from "./assistant-upload.mjs";
import { inspectFile } from "./upload-policy.mjs";
import { researchWorkGroup, searchAssistantWeb } from "./assistant-sources.mjs";
import { searchAssistantImages } from "./assistant-web-images.mjs";
import { registerAssistantHistory } from "./assistant-history.mjs";
import {
  createAssistantProjects,
  registerAssistantChat,
} from "./assistant-chat.mjs";

const heartbeatMs = 20_000;
const waitMs = 4 * 60_000;
const runMs = 150_000;
const testRunMs = 180_000;
const workRunMs = 10 * 60_000;
const resultMs = 10 * 60_000;
const maxPending = 6;
const maxRecords = 100;

const workerErrors = {
  invalid_draft:
    "Не удалось получить задание с дословной цитатой из фрагмента. Уточните тему или попробуйте другой фрагмент.",
  invalid_test:
    "Помощник не собрал полный тест. Повторите запрос или уточните поручение.",
  local_failure:
    "Помощник на компьютере колледжа не закончил запрос. Повторите попытку позже.",
};

export function registerAssistant(
  app,
  { api, auth, wrap, send, service, workerToken, sameOrigin },
) {
  const enabled = /^[A-Za-z0-9_-]{43}$/.test(workerToken || "");
  const photos = enabled ? createPhotoQuota(service.store) : null;
  const expiry = photos && setInterval(photos.prune, 3600_000).unref();
  const jobs = new Map();
  const guest = createGuestGuide();
  app.post(api + "/public/assistant/guide", express.json({limit:"3kb"}), wrap(async (req,res)=>{
    sameOrigin(req);
    const busy = !enabled || [...jobs.values()].some(job => ["queued","running","preparing"].includes(job.state));
    const topic = await guest.classify(req.body,res,busy);
    if (!res.destroyed) send(res.set("Cache-Control","no-store"),{topic});
  }));
  let lastReady = 0;
  let lastTestReady = 0;
  let lastWorkReady = 0;
  let lastChatReady = 0;
  let lastImageReady = 0;
  let lastQwenReady = 0;
  let lastOpenAIReady = 0;
  let chat;
  const reading = new Set();

  function prune() {
    const now = Date.now();
    for (const [jobId, job] of jobs) {
      if (job.expires > now || job.completing) continue;
      if (job.state === "queued" || job.state === "running") {
        finish(job, "failed", {
          error: "Время ожидания истекло. Повторите запрос.",
        });
      } else {
        jobs.delete(jobId);
      }
    }
  }

  function finish(job, state, result) {
    Object.assign(job, { state, result, expires: Date.now() + resultMs });
    delete job.input;
    delete job.photoBucket;
    delete job.photoMessage;
    delete job.documents;
    delete job.contexts;
    delete job.cache;
  }

  const timer = enabled ? setInterval(prune, 5_000).unref() : null;
  const online = (test = false, work = false, chatMode = false) =>
    Date.now() -
      (chatMode
        ? lastChatReady
        : work
          ? lastWorkReady
          : test
            ? lastTestReady
            : lastReady) <
      heartbeatMs ||
    [...jobs.values()].some(
      (job) =>
        job.state === "running" &&
        job.expires > Date.now() &&
        (!test || job.testWorker) &&
        (!work || job.workWorker) &&
        (!chatMode || job.chatWorker),
    );

  function projectScope(req) {
    const projectId = req.params.projectId
      ? service.get(req.user, "project", req.params.projectId, true).id
      : null;
    fail(enabled, "ИИ-помощник ещё не подключён.", 503, "assistant_disabled");
    return projectId;
  }

  function ownedJob(req) {
    const projectId = projectScope(req);
    prune();
    const job = jobs.get(req.params.jobId);
    fail(
      job?.actor === req.user.id && !job.chat && job.projectId === projectId,
      "Черновик недоступен или время его хранения истекло.",
      404,
    );
    return job;
  }

  // Separate credential scoped to worker routes.
  const workerAuth = (req, res, next) => {
    if (!enabled)
      return res
        .status(404)
        .json({ ok: false, error: "ИИ-помощник ещё не подключён." });
    if (!safeEqual(req.get("authorization") || "", `Bearer ${workerToken}`)) {
      return res
        .status(401)
        .json({ ok: false, error: "Рабочий ключ помощника не принят." });
    }
    next();
  };
  const history = registerAssistantHistory(app, {
    api,
    wrap,
    send,
    store: service.store,
    workerAuth,
    enabled,
  });
  const openaiOnline = (user) =>
    enabled && user?.role === "owner" && user.active && history.online() &&
    online(false, false, true) && Date.now() - lastOpenAIReady < heartbeatMs;

  async function finishWithHistory(job, state, result) {
    if (job.chat) await chat.finish(job, state, result);
    finish(job, state, result);
  }

  const body = express.json({ limit: "24kb" });
  app.post(
    api + "/assistant/worker/pulse",
    workerAuth,
    body,
    wrap((req, res) => {
      const at = Date.now();
      if (req.body?.ready === true) lastReady = at;
      if ((req.body?.chatReady ?? req.body?.ready) === true) lastChatReady = at;
      lastImageReady = req.body?.supportsImages === true ? at : 0;
      lastQwenReady = req.body?.qwenReady === true ? at : 0;
      lastOpenAIReady = req.body?.openaiModel === openAIModel.id &&
        (req.body.chatReady ?? req.body.ready) === true ? at : 0;
      send(res, {});
    }),
  );
  app.post(
    api + "/assistant/worker/progress",
    workerAuth,
    body,
    wrap((req, res) => {
      prune();
      const job = jobs.get(req.body?.id);
      const active = Boolean(
        job?.state === "running" &&
        job.lease &&
        safeEqual(req.body?.lease || "", job.lease),
      );
      const stage = req.body?.stage;
      if (active && Object.hasOwn(assistantStages, stage)) {
        job.stage = stage;
        const { block, total } = req.body?.detail || {};
        if (job.input.bank && Number.isInteger(block) && Number.isInteger(total) &&
            block >= 1 && block <= total && total <= 5000) job.progress = { block, total };
      }
      send(res, { active });
    }),
  );
  app.post(
    api + "/assistant/worker/photo-quota",
    workerAuth,
    body,
    wrap((req, res) => {
      prune();
      const job = jobs.get(req.body?.id);
      fail(job?.chat && job.state === "running" && job.chatWorker && job.lease &&
        safeEqual(req.body?.lease || "", job.lease), "Запрос завершён.", 409);
      if (req.body.operation === "settle") {
        photos.settle(job, req.body.used);
        return send(res, { settled: true });
      }
      fail(req.body.operation === "reserve", "Неизвестная операция.");
      if (!job.photoBucket || !job.photoMessage || !service.store.user(job.actor)?.active)
        return send(res, { reason: "photo_explicit" });
      if (!photos.reserve(job, req.body.count))
        return send(res, { reason: "photo_limit" });
      send(res, { approved: true, message: job.photoMessage, edit: job.photoEdit === true });
    }),
  );
  app.post(
    api + "/assistant/worker/web-search",
    workerAuth,
    body,
    wrap(async (req, res) => {
      const job = jobs.get(req.body?.id);
      fail(
        job?.chat && !job.work && job.input?.webSearch &&
          job.state === "running" && safeEqual(req.body?.lease || "", job.lease),
        "Поиск для этого запроса недоступен.",
        409,
      );
      const input = job.input;
      job.webSearchTask ||= searchAssistantWeb(input.message, input.webPriorSources).catch(() => []);
      const sources = await job.webSearchTask;
      if (job.input !== input || job.state !== "running")
        return send(res, { sources: [] });
      input.webSources = sources;
      send(res, { sources });
    }),
  );
  app.post(
    api + "/assistant/worker/web-images",
    workerAuth,
    body,
    wrap(async (req, res) => {
      const job = jobs.get(req.body?.id);
      fail(
        job?.chat && !job.work && job.input?.imageSearch &&
          job.state === "running" && safeEqual(req.body?.lease || "", job.lease),
        "Поиск изображений для этого запроса недоступен.",
        409,
      );
      const input = job.input;
      job.webImageTask ||= searchAssistantImages(input.imageSearch, req.body?.translation, job.excludedImages)
        .catch(() => ({ images: [], unavailable: [], checked: 0 }));
      const result = await job.webImageTask;
      if (job.input === input && job.state === "running") input.webImages = result;
      send(res, {});
    }),
  );
  app.post(
    api + "/assistant/worker/evidence",
    workerAuth,
    body,
    wrap(async (req, res) => {
      const job = jobs.get(req.body?.id);
      fail(
        job?.chat && job.input?.provider !== "openai" &&
          !job.work &&
          job.state === "running" &&
          safeEqual(req.body?.lease || "", job.lease),
        "Запрос завершён.",
        409,
      );
      const input = job.input;
      const message = input.message;
      const code = message.match(/(?<!\d)\d{2}\.\d{2}\.\d{2}(?!\d)/u)?.[0];
      const urls = message.match(/https:\/\/[^\s<>"]+/giu) || [];
      if (!urls.length && !(code && /фгос/iu.test(message)))
        return send(res, { attachments: input.attachments });
      const terms =
        message.match(
          /(?:компетенц|учебн|час|программ|раздел|дисциплин|практик|результат)[а-яё]*/giu,
        ) || [];
      const topic = [code, ...new Set(terms)]
        .filter(Boolean)
        .slice(0, 6)
        .join(" ");
      const context = await researchWorkGroup(
        { instruction: message, replies: [] },
        { topic, query: "", englishQuery: "" },
        [],
        new Map(),
      );
      if (job.input !== input || job.state !== "running")
        return send(res, { attachments: [] });
      const references = context.sources
        .filter(
          ({ kind, excerpt, url }) =>
            excerpt &&
            url &&
            ["standard", "standard_excerpt", "official", "textbook"].includes(
              kind,
            ),
        )
        .slice(0, 3)
        .map(({ title, url, kind, locator, excerpt }) => ({
          title,
          url,
          kind,
          excerpts: [{ locator, text: excerpt }],
        }));
      input.attachments = [...references, ...(input.attachments || [])].slice(
        0,
        5,
      );
      send(res, { attachments: input.attachments });
    }),
  );
  app.post(
    api + "/assistant/worker/claim",
    workerAuth,
    body,
    wrap((req, res) => {
      prune();
      const ready = req.body?.ready === true;
      const supportsTests = req.body?.supportsTests === true;
      const supportsWork = req.body?.supportsWork === true;
      const supportsChat = req.body?.supportsChat === true;
      const chatReady = supportsChat && (req.body?.chatReady ?? ready) === true;
      const openaiReady = chatReady && req.body?.openaiModel === openAIModel.id;
      lastOpenAIReady = openaiReady ? Date.now() : 0;
      lastReady = ready ? Date.now() : 0;
      if (supportsTests) lastTestReady = lastReady;
      if (supportsWork) lastWorkReady = lastReady;
      if (supportsChat) lastChatReady = chatReady ? Date.now() : 0;
      lastImageReady =
        supportsChat && req.body?.supportsImages === true ? lastReady : 0;
      if ((!ready && !chatReady) || [...jobs.values()].some((job) => job.state === "running")) {
        return send(res, { job: null });
      }
      const job = [...jobs.values()].find(
        (item) =>
          item.state === "queued" &&
          (item.chat ? chatReady : ready) &&
          (item.input.provider !== "openai" ||
            (openaiReady && openaiOnline(service.store.user(item.actor)))) &&
          (!item.test || (ready && supportsTests)) &&
          (!item.work || (ready && supportsWork)),
      );
      const guidance = guest.claim(ready && req.body?.supportsGuestGuide === true, !job);
      if (!job) return send(res, { job: guidance });
      job.state = "running";
      job.stage = "plan";
      job.lease = token();
      job.replyId = id("turn");
      job.testWorker = supportsTests;
      job.workWorker = supportsWork;
      job.chatWorker = supportsChat;
      job.expires =
        Date.now() +
        (job.input.bank ? 25 * 60_000 : job.work
          ? workRunMs
          : job.test
            ? testRunMs
            : job.input.intentV2
              ? 5 * 60_000
              : runMs);
      send(res, { job: { id: job.id, lease: job.lease, input: job.input } });
    }),
  );
  app.post(
    api + "/assistant/worker/complete",
    workerAuth,
    express.json({ limit: "512kb" }),
    wrap((req, res) => {
      prune();
      if (guest.complete(req.body)) return send(res, { received: true });
      const job = jobs.get(req.body?.id);
      fail(
        job?.lease && safeEqual(req.body?.lease || "", job.lease),
        "Запрос больше не ожидает результата.",
        409,
      );
      const complete = async () => {
        if (job.state !== "running" || job.lease !== req.body.lease)
          return send(res, { received: true });
        job.completing = true;
        try {
          if (job.chatWorker) lastChatReady = Date.now();
          if (job.chat && !job.work) {
            if (!(await chat.completePlan(job, req.body?.decision)))
              finish(job, "ready");
            return send(res, { received: true });
          }
          if (job.work) {
            lastReady = lastWorkReady = Date.now();
            if (job.testWorker) lastTestReady = lastReady;
            const clarified = readWorkPlan({
              state: "clarify",
              question: req.body?.clarify,
            })?.question;
            if (clarified && !job.input.replies.length) {
              await waitForReply(job, clarified);
            } else {
              const work =
                job.plan &&
                readWorkResult(req.body?.results, job.plan, job.contexts);
              const block = req.body?.block;
              const error =
                clarified ||
                (req.body?.failure === "invalid_plan"
                  ? "Помощнику не удалось собрать план черновика. Отправьте ещё раз поручение с темой работы."
                  : req.body?.failure === "invalid_block" &&
                      Number.isInteger(block) &&
                      job.plan?.groups[block - 1]
                    ? "Помощник не составил корректные задания в блоке " +
                      block +
                      ". Попробуйте ещё раз."
                    : "Помощник не закончил работу. Повторите запрос или сузьте объём задания.");
              await finishWithHistory(
                job,
                work ? "ready" : "failed",
                work ? { work } : { error },
              );
            }
            return send(res, { received: true });
          }
          const draft = job.test
            ? readTestDraft(req.body?.draft, job.input.count)
            : readDraft(req.body?.draft, job.input.sourceText);
          lastReady = Date.now();
          if (job.testWorker) lastTestReady = lastReady;
          if (job.workWorker) lastWorkReady = lastReady;
          if (draft) {
            finish(
              job,
              "ready",
              job.test
                ? { test: draft }
                : { draft, sourceTitle: job.input.sourceTitle },
            );
          } else {
            const message =
              req.body?.failure === "local_failure"
                ? workerErrors.local_failure
                : workerErrors[job.test ? "invalid_test" : "invalid_draft"];
            finish(job, "failed", { error: message });
          }
          send(res, { received: true });
        } finally {
          delete job.completing;
        }
      };
      return job.chat ? chat.serial(job.actor, complete) : complete();
    }),
  );

  const chatOnline = () => enabled && online(false, false, true) && history.online();
  const standby = createStandby(enabled && process.env.CONSTRUCTOR_OPENAI_STANDBY_DIR);
  app.post(
    api + "/assistant/standby",
    auth,
    express.json({ limit: "64kb" }),
    wrap(async (req, res) => {
      fail(enabled, "Помощник отключён.", 503);
      fail(!chatOnline(), "Компьютер колледжа уже подключён. Отправьте вопрос в обычный чат.", 409);
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      const reply = await standby.reply(req.user, req.body, controller.signal);
      if (!res.destroyed) send(res.set("Cache-Control", "no-store"), reply);
    }),
  );

  app.get(
    api + "/assistant/status",
    auth,
    wrap((req, res) => {
      const connected = chatOnline();
      send(res.set("Cache-Control", "no-store"), {
        enabled,
        online: enabled && online(),
        testOnline: enabled && online(true),
        workOnline: enabled && online(false, true),
        chatOnline: connected,
        standby: enabled && !connected ? standby.mode(req.user) : null,
        qwenOnline: enabled && history.online() && Date.now() - lastQwenReady < heartbeatMs,
        openaiModel: openaiOnline(req.user) ? openAIModel.id : null,
        historyOnline: history.online(),
        sourceFilesOnline: history.sourceOnline(),
        photoQuota: photos ? photos.status(photos.bucket(req)) : null,
        imageOnline: connected && Date.now() - lastImageReady < heartbeatMs,
        imageBusy: [...jobs.values()].some(
          (job) => job.state === "running" && job.stage === "image",
        ),
      });
    }),
  );

  app.post(
    api + "/assistant/worker/research",
    workerAuth,
    express.json({ limit: "160kb" }),
    wrap(async (req, res) => {
      prune();
      const job = jobs.get(req.body?.id);
      fail(
        job?.work &&
          job.state === "running" &&
          safeEqual(req.body?.lease || "", job.lease),
        "Запрос завершён.",
        409,
      );
      const plan =
        job.plan || readWorkPlan(req.body?.plan, Boolean(job.projectId));
      fail(plan?.state === "plan", "Рабочий план не принят.", 400);
      const index = req.body?.group;
      fail(
        Number.isInteger(index) && plan.groups[index],
        "Блок работы не найден.",
        400,
      );
      job.plan = plan;
      job.progress = { block: index + 1, total: plan.groups.length };
      const contexts = job.contexts;
      if (!contexts[index]) {
        const sources = await researchWorkGroup(
          job.input,
          plan.groups[index],
          job.documents,
          job.cache,
        );
        fail(job.state === "running", "Запрос завершён.", 409);
        contexts[index] = sources;
      }
      send(res, contexts[index]);
    }),
  );

  function checkQueue(actor) {
    prune();
    const pending = [...jobs.values()].filter((job) =>
      ["preparing", "queued", "running"].includes(job.state),
    );
    fail(
      !pending.some((job) => job.actor === actor),
      "У вас уже есть запрос. Дождитесь результата или отмените его.",
      409,
    );
    fail(
      pending.length < maxPending && jobs.size < maxRecords,
      "Помощник занят. Попробуйте через минуту.",
      429,
    );
  }

  function registerReadAndCancel(route) {
    app.get(
      route + "/:jobId",
      auth,
      wrap((req, res) => {
        const job = ownedJob(req);
        send(res, { state: job.state, progress: job.progress, ...job.result });
      }),
    );
    app.delete(
      route + "/:jobId",
      auth,
      wrap((req, res) => {
        const job = ownedJob(req);
        if (job.state === "running") finish(job, "cancelled");
        else jobs.delete(job.id);
        send(res, {});
      }),
    );
  }

  function registerQueue(route, testOnly = false) {
    app.post(
      route,
      auth,
      body,
      wrap((req, res) => {
        const projectId = projectScope(req);
        const test = testOnly || req.body?.instruction !== undefined;
        prune();
        fail(
          online(test),
          "Компьютер колледжа сейчас недоступен. Попробуйте позже.",
          503,
          "assistant_offline",
        );
        const input = test ? readTestRequest(req.body) : readSource(req.body);
        fail(
          input,
          test
            ? "Напишите тему или поручение для теста."
            : "Укажите название материала и вставьте фрагмент от 60 до 3600 символов.",
        );
        if (test) {
          fail(
            input.count >= 1 && input.count <= maxTestQuestions,
            "Укажите от 1 до " + maxTestQuestions + " вопросов на один запрос.",
          );
        }
        checkQueue(req.user.id);
        const job = {
          id: id("draft"),
          actor: req.user.id,
          projectId,
          test,
          input,
          state: "queued",
          expires: Date.now() + waitMs,
        };
        jobs.set(job.id, job);
        res.status(202);
        send(res, { id: job.id, state: job.state });
      }),
    );
    registerReadAndCancel(route);
  }

  const parseLectures = multer({
    storage: multer.memoryStorage(),
    defParamCharset: "utf8",
    limits: {
      files: maxWorkFiles,
      fields: 7, // instruction, project, effort, web mode and the three helper controls
      fileSize: maxLectureBytes,
      fieldSize: 64 * 1024,
    },
  }).array("lectures", maxWorkFiles);
  const workBody = express.json({ limit: "64kb" });
  const worksRoute = api + "/assistant/works";

  async function parseMaterials(req, res, retainSources = false) {
    fail(
      !reading.has(req.user.id) && reading.size < 2,
      "Помощник читает документы. Попробуйте через минуту.",
      429,
    );
    reading.add(req.user.id);
    const parser = req.is("multipart/form-data") ? parseLectures : workBody;
    try {
      await new Promise((resolve, reject) => {
        parser(req, res, (error) => {
          if (error)
            reject(
              error.code?.startsWith("LIMIT_")
                ? Object.assign(new Error("До 5 материалов по 5 МБ каждый."), {
                    status: 413,
                  })
                : error,
            );
          else resolve();
        });
      });
      fail(
        req.body?.provider !== "openai" || !req.files?.length ||
          (req.user?.role === "owner" && ["recent-files","fresh-files"].includes(req.body?.cabinet)),
        "Для OpenAI отправьте только текст сообщения без вложений.",
      );
      for (const file of req.files || [])
        inspectFile(file.originalname, file.buffer, 32 * 1024 * 1024);
      return await (retainSources ? readChatUploads(req.files) : readLectures(req.files));
    } finally {
      reading.delete(req.user.id);
    }
  }

  async function waitForReply(job, question) {
    if (job.chat) await chat.clarify(job, question);
    Object.assign(job, {
      state: "clarify",
      expires: Date.now() + resultMs,
      result: { question },
    });
  }

  function resume(job, reply) {
    if (reply) job.input.replies.push(reply);
    job.result = undefined;
    job.stage = undefined;
    job.state = "queued";
    job.expires = Date.now() + waitMs;
  }

  chat = registerAssistantChat(app, {
    api,
    auth,
    wrap,
    send,
    service,
    history,
    jobs,
    enabled,
    online: () => online(false, false, true),
    openaiOnline,
    photos,
    prune,
    checkQueue,
    parseMaterials,
    resume,
    waitForReply,
    enqueue(properties) {
      const job = {
        id: id("draft"),
        state: "preparing",
        expires: Date.now() + waitMs,
        ...properties,
      };
      if (job.input?.provider === "openai") standby.countWorkerRequest(job.id);
      jobs.set(job.id, job);
      return job;
    },
    async cancel(job, notify = true) {
      if (notify) await finishWithHistory(job, "cancelled");
      else finish(job, "cancelled");
      if (!job.lease) jobs.delete(job.id);
    },
  });

  function registerWorks(route) {
    app.post(
      route,
      auth,
      wrap(async (req, res) => {
        const projectId = projectScope(req);
        fail(
          online(false, true),
          "Компьютер колледжа сейчас недоступен.",
          503,
          "assistant_offline",
        );
        checkQueue(req.user.id);
        const documents = await parseMaterials(req, res);
        let instruction = readWorkInstruction(req.body?.instruction);
        fail(
          !req.body?.instruction || instruction,
          "Поручение слишком длинное.",
          400,
        );
        if (!instruction && documents.length) {
          instruction =
            "Составь учебную работу по загруженным лекциям. Подбери тестовые и интерактивные задания.";
        }
        fail(instruction, "Опишите работу или прикрепите лекцию.", 400);
        if (res.destroyed) return;
        checkQueue(req.user.id);
        const job = {
          id: id("draft"),
          actor: req.user.id,
          projectId,
          work: true,
          state: "queued",
          expires: Date.now() + waitMs,
          documents,
          cache: new Map(),
          contexts: [],
          input: {
            kind: "work",
            profile: workProfile(instruction),
            instruction,
            replies: [],
            inProject: Boolean(projectId),
            lectures: documents.map((document) => ({
              title: document.title,
              preview: document.pages[0].text.slice(0, 650),
            })),
          },
        };
        jobs.set(job.id, job);
        res.status(202);
        send(res, { id: job.id, state: job.state });
      }),
    );
    registerReadAndCancel(route);
    app.post(
      route + "/:jobId/reply",
      auth,
      workBody,
      wrap((req, res) => {
        const job = ownedJob(req);
        fail(
          job.work && job.state === "clarify",
          "Уточнение уже принято.",
          409,
        );
        const reply = readWorkInstruction(req.body?.reply);
        fail(
          reply && reply.length <= 2500,
          "Введите ответ на уточнение (до 2500 символов).",
          400,
        );
        checkQueue(req.user.id);
        fail(
          online(false, true),
          "Компьютер колледжа сейчас недоступен.",
          503,
          "assistant_offline",
        );
        resume(job, reply);
        res.status(202);
        send(res, { id: job.id, state: job.state });
      }),
    );
  }

  registerQueue(api + "/projects/:projectId/assistant");
  const testsRoute = api + "/assistant/tests";
  registerQueue(testsRoute, true);
  registerWorks(worksRoute);
  registerWorks(api + "/projects/:projectId/assistant/work");
  app.post(
    worksRoute + "/:jobId/project",
    auth,
    wrap((req, res) => {
      const job = ownedJob(req);
      const work = job.result?.work;
      fail(
        job.work && job.state === "ready" && work,
        "Сначала подготовьте черновик работы.",
        409,
      );
      if (!job.createdProjects) {
        job.createdProjects = service.store.transaction(() =>
          createAssistantProjects(service, req.user, work).map(({ id }) => id),
        );
      }
      send(res, { id: job.createdProjects[0], ids: job.createdProjects });
    }),
  );
  app.post(
    testsRoute + "/:jobId/project",
    auth,
    wrap((req, res) => {
      const job = ownedJob(req);
      const test = job.result?.test;
      fail(
        job.state === "ready" && test,
        "Сначала подготовьте черновик теста.",
        409,
      );
      if (!job.createdProjectId) {
        const project = draftProject(test.title, "test");
        project.rounds[0].questions = assistantQuestions(test);
        job.createdProjectId = service.createProject(req.user, { project }).id;
      }
      send(res, { id: job.createdProjectId });
    }),
  );
  return () => {
    if (timer) clearInterval(timer);
    if (expiry) clearInterval(expiry);
    guest.close();
    history.close();
    jobs.clear();
  };
}
