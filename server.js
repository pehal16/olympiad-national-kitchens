const crypto = require("crypto");
const publicDemo = require('./src/public-demo');
const { URL } = require("url");
const packageInfo = require("./package.json");
const { buildDishService } = require("./src/dish-service");
const storyRuns=require("./src/story-runs");
const clusterEdition = require("./src/cluster-edition");
const tourBriefings=require("./src/tour-briefing");
const participantRegistry=require('./src/participant-registry');
const { formatParticipantAnswer, reviewParticipantAnswer } = require("./src/admin-answer-view");
const {freezeStoryVariant,buildStoryResult}=require("./src/story-result");
const {certificateAvailable,buildParticipantCertificate,availableDiploma,certificateOrderFor}=require("./src/participant-certificate");
function storyEnabled(){return storyRuns.enabled();}
const {
  initStorage,
  loadOlympiad,
  loadSettings,
  loadAttempts,
  loadAttemptSummaries,
  saveAttempts,
  upsertAttempt,
  createAttemptAtomic,
  updateAttemptWithRevision,
  loadAdminSessions,
  loadAttemptById,
  loadLatestStoryAttempt,
  appendAttemptEvent,
  loadAttemptEvents,
  loadAdminSessionByToken,
  saveAdminSessions,
  loadContentDrafts,
  upsertContentDraft,
  deleteContentDraft,
  loadContentCustomQuestions,
  upsertContentCustomQuestion,
  deleteContentCustomQuestion,
  savePm01VoiceAudio,
  loadPm01VoiceAudio,
  ROOT_DIR
} = require("./src/store");
const {
  parseBody,
  sendJson,
  generateId,
  nowIso,
  normalizeText
} = require("./src/utils");
const {
  scoreQuestion,
  validateAnswerPayload,
  summarizeAttempt,
  diplomaByScore,
  compareAttemptsByRank
} = require("./src/scoring");
const { buildVariant, getCurrentQuestion, getCurrentTour, sanitizeQuestion } = require("./src/variant");
const {
  getPm01Exam,
  getPm01PublicData,
  getPm01MaterialTicket,
  isPm01TicketCompatibleWithVariant,
  buildPm01Variant,
  getPm01CurrentQuestion,
  getPm01CurrentModule,
  scorePm01Question,
  summarizePm01Attempt,
  buildPm01AttemptView,
  finalizePm01Attempt,
  applyPm01VoiceReview,
  formatPm01CorrectAnswer
} = require("./src/pm01-engine");
const { buildQuestionCatalog, buildQuestionBankSummary } = require("./src/question-bank");
const { createAttemptsCsv, createProtocolCsv, saveExportFile } = require("./src/exporter");
const { ensureFolder, uploadBuffer } = require("./src/yandex-disk");
const { handleLearningApi } = require("./src/learning/api");
const { validateOlympiadName } = require("./src/olympiad-profile");

let fsModule = null;
let pathModule = null;
let httpModule = null;

function getFs() {
  if (!fsModule) {
    fsModule = require("fs");
  }
  return fsModule;
}

function getPath() {
  if (!pathModule) {
    pathModule = require("path");
  }
  return pathModule;
}

function getHttp() {
  if (!httpModule) {
    httpModule = require("http");
  }
  return httpModule;
}

function getPublicDir() {
  return getPath().join(ROOT_DIR, "public");
}

const PORT = Number(process.env.PORT) || 3100;
const HOST = process.env.HOST || "0.0.0.0";
const APP_VERSION = packageInfo.version || "0.0.0";
const PM01_CONTROLS_DRAFT_KEY = "__pm01_controls_v1__";
const PM01_ADMIN_ATTEMPT_LIMIT_DEFAULT = 250;
const PM01_ADMIN_ATTEMPT_LIMIT_MAX = 1000;
const PM01_VOICE_AUDIO_MAX_BYTES = Number(process.env.PM01_VOICE_AUDIO_MAX_BYTES || 18 * 1024 * 1024);
const DEFAULT_PM01_CONTROLS = {
  examEnabled: true,
  freeRepeatEnabled: true,
  defaultAttempts: 1,
  grants: {},
  updatedAt: null,
  updatedBy: "system"
};

const runtimeDiagnostics = {
  apiErrors: 0,
  lastApiErrorAt: null,
  lastApiErrorMessage: "",
  lastApiErrorRoute: ""
};

const CACHE_TTL_MS = 10_000;
const CONTENT_CACHE_TTL_MS = 20_000;
const ADMIN_ATTEMPT_CACHE_TTL_MS = 60_000;
const runtimeCache = {
  settings: { value: null, loadedAt: 0 },
  olympiadBase: { value: null, loadedAt: 0 },
  customQuestionMap: { value: null, loadedAt: 0 },
  olympiadResolved: { value: null, loadedAt: 0 },
  adminAnalytics: { value: null, loadedAt: 0, revision: -1, olympiadId: "" },
  pm01AdminAttemptMap: { value: null, loadedAt: 0, revision: -1, olympiadId: "" },
  questionCatalog: { value: null, loadedAt: 0, revision: -1, olympiadId: "" },
  questionSummary: { value: null, loadedAt: 0, revision: -1, olympiadId: "" }
};
let attemptsRevision = 0;
let contentRevision = 0;

const storageReady = initStorage();

function noteApiError(pathname, error) {
  runtimeDiagnostics.apiErrors += 1;
  runtimeDiagnostics.lastApiErrorAt = nowIso();
  runtimeDiagnostics.lastApiErrorMessage = String(
    (error && error.message) || "Неизвестная ошибка сервера."
  );
  runtimeDiagnostics.lastApiErrorRoute = pathname || "";
}

function isCacheFresh(entry, ttlMs) {
  return Boolean(entry && entry.value) && Date.now() - entry.loadedAt < ttlMs;
}

function getCachedSettings() {
  if (isCacheFresh(runtimeCache.settings, CACHE_TTL_MS)) {
    return runtimeCache.settings.value;
  }

  const settings = loadSettings();
  runtimeCache.settings = {
    value: settings,
    loadedAt: Date.now()
  };
  return settings;
}

function getCachedOlympiadBase() {
  if (isCacheFresh(runtimeCache.olympiadBase, CACHE_TTL_MS)) {
    return runtimeCache.olympiadBase.value;
  }

  const olympiadBase = loadOlympiad();
  runtimeCache.olympiadBase = {
    value: olympiadBase,
    loadedAt: Date.now()
  };
  return olympiadBase;
}

async function getCachedCustomQuestionMap() {
  if (isCacheFresh(runtimeCache.customQuestionMap, CONTENT_CACHE_TTL_MS)) {
    return runtimeCache.customQuestionMap.value;
  }

  const customQuestionMap = await loadCustomQuestionMap();
  runtimeCache.customQuestionMap = {
    value: customQuestionMap,
    loadedAt: Date.now()
  };
  return customQuestionMap;
}

async function getResolvedOlympiad() {
  if (isCacheFresh(runtimeCache.olympiadResolved, CONTENT_CACHE_TTL_MS)) {
    return runtimeCache.olympiadResolved.value;
  }

  const olympiad = buildOlympiadWithCustomQuestions(
    getCachedOlympiadBase(),
    await getCachedCustomQuestionMap()
  );
  runtimeCache.olympiadResolved = {
    value: olympiad,
    loadedAt: Date.now()
  };
  return olympiad;
}

function invalidateAttemptCaches() {
  attemptsRevision += 1;
  runtimeCache.adminAnalytics = {
    value: null,
    loadedAt: 0,
    revision: -1,
    olympiadId: ""
  };
  runtimeCache.pm01AdminAttemptMap = {
    value: null,
    loadedAt: 0,
    revision: -1,
    olympiadId: ""
  };
}

function invalidateContentCaches() {
  contentRevision += 1;
  runtimeCache.customQuestionMap = { value: null, loadedAt: 0 };
  runtimeCache.olympiadResolved = { value: null, loadedAt: 0 };
  runtimeCache.questionCatalog = {
    value: null,
    loadedAt: 0,
    revision: -1,
    olympiadId: ""
  };
  runtimeCache.questionSummary = {
    value: null,
    loadedAt: 0,
    revision: -1,
    olympiadId: ""
  };
}

function isOlympiadAvailable(olympiad) {
  const now = new Date();
  const start = olympiad.startAt ? new Date(olympiad.startAt) : null;
  const end = olympiad.endAt ? new Date(olympiad.endAt) : null;
  if (start && now < start) {
    return false;
  }
  if (end && now > end) {
    return false;
  }
  return true;
}

function validateParticipantProfile(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return {
      valid: false,
      message: "Данные участника должны быть переданы как JSON-объект."
    };
  }
  const rawGroupName = String(payload.groupName || "").trim();
  const rawFullName = String(payload.fullName || "").trim();
  const rawInstitution = String(payload.institution || "").trim();
  const rawMentorName = String(payload.mentorName || "").trim();
  if (
    rawFullName.length > 160 ||
    rawInstitution.length > 240 ||
    rawGroupName.length > 120 ||
    rawMentorName.length > 160
  ) {
    return {
      valid: false,
      message: "Проверьте данные участника: одно из полей превышает допустимую длину."
    };
  }
  const groupName = normalizeGroupName(rawGroupName);
  const profile = {
    fullName: rawFullName,
    institution: rawInstitution,
    groupName,
    groupNameOriginal: rawGroupName && rawGroupName !== groupName ? rawGroupName : "",
    mentorName: rawMentorName
  };

  if (!profile.fullName || !profile.institution || !profile.groupName) {
    return {
      valid: false,
      message: "Заполните ФИО, учебное заведение и группу."
    };
  }

  return { valid: true, profile };
}

function validateOlympiadParticipantProfile(payload, run) {
  const validation = validateParticipantProfile(payload);
  if (!validation.valid) return validation;
  const name = validateOlympiadName(validation.profile.fullName);
  if (!name.valid) return name;
  validation.profile.fullName = name.fullName;
  if (clusterEdition.appliesTo(run)) {
    const specialty = String(payload.specialty || "").trim().replace(/\s+/g, " ");
    if (specialty.length > 200 || !/^\d{2}\.\d{2}\.\d{2}\s+.*\p{L}/u.test(specialty)) {
      return { valid: false, message: "Укажите код и название профессии или специальности, например 43.01.09 Повар, кондитер." };
    }
    validation.profile.specialty = specialty;
  }
  return validation;
}

function normalizeGroupLetters(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/Ё/g, "Е")
    .replace(/A/g, "А")
    .replace(/B/g, "В")
    .replace(/C/g, "С")
    .replace(/E/g, "Е")
    .replace(/H/g, "Н")
    .replace(/K/g, "К")
    .replace(/M/g, "М")
    .replace(/O/g, "О")
    .replace(/P/g, "П")
    .replace(/T/g, "Т")
    .replace(/X/g, "Х")
    .replace(/Y/g, "У");
}

function normalizeGroupKey(value) {
  return normalizeGroupLetters(value)
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();
}

function normalizeGroupName(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  const compact = normalizeGroupLetters(raw).replace(/[^\p{L}\p{N}]+/gu, "");
  const structured = compact.match(/^(\d{1,2})([\p{L}]{1,8})(\d{2,4})$/u);
  if (structured) {
    return `${structured[1]}-${structured[2]}-${structured[3]}`;
  }

  return normalizeGroupLetters(raw)
    .replace(/[._–—\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function makeParticipantSignature(profile) {
  return [
    normalizeText(profile.fullName),
    normalizeText(profile.institution),
    normalizeGroupKey(profile.groupName)
  ].join("|");
}

async function organizerParticipants(olympiad,runId){
  const registrations=await participantRegistry.list(runId),rows=new Map();
  for(const r of registrations){const participant=JSON.parse(r.participant_json);if(r.mentor_override!==null)participant.mentorName=r.mentor_override;
    rows.set(r.participant_signature,{id:r.id,runId,participant,mentorAssigned:r.mentor_override!==null,expected:Boolean(r.expected),registeredAt:r.registered_at,status:'not_started',attemptId:null,startedAt:null,finishedAt:null,totalFinalScore:null,attemptCount:0,attempts:[]});}
  const attempts=currentOlympiadAttempts(await loadAttemptSummaries(),olympiad.id).filter(a=>(a.storyRunId||'legacy')===runId);
  attempts.sort((a,b)=>(Number(a.attemptNumber)||1)-(Number(b.attemptNumber)||1)||String(a.startedAt).localeCompare(String(b.startedAt)));
  for(const a of attempts){const signature=a.participantSignature||makeParticipantSignature(a.participant),old=rows.get(signature),active=a.status==='in_progress'&&(Boolean(a.tourBriefing)||Date.parse(a.expiresAt)>Date.now());
    const participant={...a.participant};if(old?.mentorAssigned)participant.mentorName=old.participant.mentorName||'';
    const history=[...(old?.attempts||[]),{id:a.id,attemptNumber:Number(a.attemptNumber)||1,status:active?'in_progress':'completed',attemptStatus:a.status,startedAt:a.startedAt||null,finishedAt:a.finishedAt||null,totalFinalScore:a.status==='in_progress'?null:a.totalFinalScore}];
    rows.set(signature,{...old,id:participantRegistry.key(runId,signature),runId,participant,expected:old?.expected||false,registeredAt:old?.registeredAt||null,
      attemptCount:history.length,attempts:history,attemptNumber:Number(a.attemptNumber)||1,status:active?'in_progress':'completed',attemptStatus:a.status,attemptId:a.id,startedAt:a.startedAt,finishedAt:a.finishedAt,totalFinalScore:a.status==='in_progress'?null:a.totalFinalScore,signature});}
  return [...rows.values()].map(person=>{
    person.attempts.sort((a,b)=>{
      const left=Date.parse(a.startedAt),right=Date.parse(b.startedAt),validLeft=Number.isFinite(left),validRight=Number.isFinite(right);
      return validLeft!==validRight?(validLeft?-1:1):(validLeft?left-right:0)||a.attemptNumber-b.attemptNumber||a.id.localeCompare(b.id);
    });
    person.attempts=person.attempts.map((attempt,index)=>({...attempt,number:index+1,isLatest:attempt.id===person.attemptId}));
    const timed=person.attempts.filter(a=>Number.isFinite(Date.parse(a.startedAt)));
    person.firstStartedAt=timed[0]?.startedAt||null;person.lastStartedAt=timed.at(-1)?.startedAt||null;
    return person;
  }).sort((a,b)=>a.participant.fullName.localeCompare(b.participant.fullName,'ru-RU'));
}

function makeParticipantNameKey(profile) {
  return normalizeText(profile.fullName);
}

function normalizeClientIp(value) {
  const text = String(value || "").trim();
  if (!text) {
    return "unknown";
  }
  return text
    .replace(/^::ffff:/, "")
    .replace(/^::1$/, "127.0.0.1");
}

function getClientIp(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)[0];
  const realIp = String(req.headers["x-real-ip"] || "").trim();
  return normalizeClientIp(forwarded || realIp || req.socket?.remoteAddress || "");
}

function makeAttemptAccessKey(clientIp, participantNameKey) {
  return [normalizeClientIp(clientIp), participantNameKey].join("|");
}

function attemptMatchesAccess(attempt, accessKey, participantSignature, mode) {
  if ((attempt.mode || "exam") !== mode) {
    return false;
  }
  if (attempt.accessKey) {
    return attempt.accessKey === accessKey;
  }
  return attempt.participantSignature === participantSignature;
}

const { lockStationDish, isLockedDishAnswer } = require("./src/final-kitchen");

function getOlympiadPublicData(olympiad, run) {
  const timingProfile = require('./src/olympiad-timing').publicTiming(olympiad);
  const minuteMode = storyEnabled() && !clusterEdition.appliesTo(run);
  return {
    id: olympiad.id,
    slug: olympiad.slug,
    title: olympiad.title,
    subtitle: olympiad.subtitle,
    description: olympiad.description,
    durationMinutes: minuteMode ? 36 : timingProfile.durationMinutes,
    participantFlowVersion:2,
    stationPausesSupported: minuteMode,
    questionCount: olympiad.tours.find((tour) => tour.code === "T5")?.generation?.mode === "final_kitchen_stations" ? 36 : 45,
    startAt: olympiad.startAt,
    endAt: olympiad.endAt,
    registrationMode: olympiad.registrationMode,
    participantFields: olympiad.participantFields || [],
    methodologicalBasis: olympiad.methodologicalBasis || null,
    scoring: olympiad.scoring || null,
    appVersion: APP_VERSION,
    tours: (timingProfile.tours || []).map((tour) => ({
      id: tour.id,
      code: tour.code,
      order: tour.order,
      title: tour.title,
      description: tour.description,
      timeLimitMinutes: minuteMode ? ({T1:10,T2:5,T3:10,T4:8,T5:3}[tour.code]||tour.timeLimitMinutes) : tour.timeLimitMinutes,
      maxScore: tour.maxScore
    }))
  };
}

function getAttemptIndex(allAttempts, attemptId) {
  return allAttempts.findIndex((attempt) => attempt.id === attemptId);
}

async function saveAttempt(allAttempts, attempt) {
  const index = getAttemptIndex(allAttempts, attempt.id);
  if (index >= 0) {
    allAttempts[index] = attempt;
    await upsertAttempt(attempt);
  }
}

function currentOlympiadAttempts(allAttempts, olympiadId) {
  return allAttempts.filter((attempt) => attempt.olympiadId === olympiadId);
}

function parsePm01AdminAttemptLimit(url) {
  const parsed = Number(url.searchParams.get("limit") || PM01_ADMIN_ATTEMPT_LIMIT_DEFAULT);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return PM01_ADMIN_ATTEMPT_LIMIT_DEFAULT;
  }
  return Math.min(PM01_ADMIN_ATTEMPT_LIMIT_MAX, Math.trunc(parsed));
}

function lightweightAttemptActivityMs(attempt) {
  return Math.max(
    safeDateMs(attempt.finishedAt),
    safeDateMs(attempt.startedAt),
    safeDateMs(attempt.expiresAt)
  );
}

function selectRecentPm01AdminAttempts(attempts, url) {
  const limit = parsePm01AdminAttemptLimit(url);
  return attempts
    .slice()
    .sort((left, right) => lightweightAttemptActivityMs(right) - lightweightAttemptActivityMs(left))
    .slice(0, limit);
}

function findAttemptById(allAttempts, attemptId) {
  return allAttempts.find((attempt) => attempt.id === attemptId) || null;
}

function getQuestionLog(attempt, questionId) {
  attempt.questionLog = attempt.questionLog || {};
  if (!attempt.questionLog[questionId]) {
    attempt.questionLog[questionId] = {};
  }
  return attempt.questionLog[questionId];
}

function markQuestionPresented(attempt, availableAt = nowIso()) {
  if(tourBriefings.pending(attempt))return;
  const question = getCurrentQuestion(attempt);
  if (!question) {
    return;
  }

  const entry = getQuestionLog(attempt, question.id);
  if (!entry.presentedAt) {
    entry.presentedAt = clusterEdition.appliesTo(attempt.variant) ? availableAt : nowIso();
    if(require('./src/question-clock').enabled(attempt))entry.availableAt=availableAt;
    entry.sourceId = question.sourceId;
    entry.tourId = question.tourId;
    entry.optionOrder = Array.isArray(question.options)
      ? question.options.map((option) => option.id)
      : [];
    entry.itemOrder = Array.isArray(question.items)
      ? question.items.map((item) => item.id)
      : [];
  }
}

function startTourIfNeeded(attempt, tour, startedAt = nowIso()) {
  attempt.tourStates = attempt.tourStates || {};
  if (!attempt.tourStates[tour.id]) {
    if(attempt.tourBriefingsEnabled){
      attempt.tourBriefing = attempt.tourBriefing || {tourId:tour.id,pausedAt:startedAt};
      return;
    }
    attempt.tourStates[tour.id] = {
      startedAt,
      finishedAt: null
    };
  }
}

function getTourState(attempt, tourId) {
  return attempt.tourStates ? attempt.tourStates[tourId] || null : null;
}

function getTiming(attempt) {
  if (attempt.demonstration && attempt.teacherDemo) return { totalRemainingMs: null, tourRemainingMs: null };
  const currentTour = getCurrentTour(attempt);
  const now = tourBriefings.pending(attempt) ? Date.parse(attempt.tourBriefing.pausedAt) : Date.now();
  const totalRemainingMs = Math.max(
    0,
    new Date(attempt.expiresAt).getTime() - now
  );

  let tourRemainingMs = tourBriefings.pending(attempt) ? currentTour.timeLimitMinutes * 60000 : totalRemainingMs;
  if (currentTour) {
    const tourState = getTourState(attempt, currentTour.id);
    if (tourState && tourState.startedAt) {
      const tourDeadline =
        new Date(tourState.startedAt).getTime() +
        currentTour.timeLimitMinutes * 60 * 1000;
      tourRemainingMs = Math.max(0, tourDeadline - now);
    }
  }

  return {
    totalRemainingMs,
    tourRemainingMs,
    ...require('./src/question-clock').timing(attempt,getCurrentQuestion(attempt),currentTour,now)
  };
}

function makeOlympiadAttemptIdentity(olympiadId, participantSignature, settings) {
  const secret = settings.attemptIdSecret ||
    (settings.storageBackend === "file" ? `${olympiadId}:local-development-attempt-identity` : "");
  if (!secret) {
    throw new Error(
      "ATTEMPT_ID_SECRET обязателен для серверного запуска олимпиады. Задайте отдельный стабильный секрет окружения."
    );
  }
  if (settings.storageBackend !== "file" && secret.length < 32) {
    throw new Error("ATTEMPT_ID_SECRET должен содержать не менее 32 символов.");
  }
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${olympiadId}|${participantSignature}`)
    .digest("hex");
  return {
    attemptId: `attempt_${digest.slice(0, 32)}`,
    routeSeed: `nk_route_${digest}`
  };
}

function readAttemptAccessToken(req) {
  return String(req.headers["x-attempt-token"] || "").trim();
}

function isAttemptAccessTokenShapeValid(token) {
  return /^[A-Za-z0-9_-]{32,256}$/.test(String(token || ""));
}

function hashAttemptAccessToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("base64url");
}

function hasAttemptAccess(req, attempt) {
  const token = readAttemptAccessToken(req);
  return Boolean(
    attempt?.accessTokenHash &&
    isAttemptAccessTokenShapeValid(token) &&
    safeEqualText(hashAttemptAccessToken(token), attempt.accessTokenHash)
  );
}

function sendAttemptAccessDenied(res) {
  sendJson(res, 401, {
    ok: false,
    message:
      "Сессия этой попытки не подтверждена. Откройте её на исходном устройстве или обратитесь к организатору для контролируемого восстановления."
  });
}

const INTEGRITY_EVENT_TYPES = new Set([
  "tab_hidden",
  "window_blur",
  "fullscreen_exit",
  "fullscreen_required",
  "guard_restored",
  "page_hidden",
  "capture_shortcut",
  "clipboard_paste"
]);
const INTEGRITY_INCIDENT_TYPES = new Set([
  "tab_hidden",
  "window_blur",
  "fullscreen_exit",
  "page_hidden",
  "capture_shortcut",
  "clipboard_paste"
]);

function normalizeIntegrityEvent(body) {
  const eventId = String(body.eventId || "").trim().slice(0, 128);
  const eventType = String(body.eventType || "").trim();
  if (!eventId || !INTEGRITY_EVENT_TYPES.has(eventType)) {
    return null;
  }

  const occurredDate = new Date(body.occurredAt || Date.now());
  return {
    eventId,
    eventType,
    reason: String(body.reason || "").trim().slice(0, 400),
    occurredAt: Number.isNaN(occurredDate.getTime()) ? nowIso() : occurredDate.toISOString(),
    receivedAt: nowIso(),
    questionId: String(body.questionId || "").trim().slice(0, 160),
    visibilityState: String(body.visibilityState || "").trim().slice(0, 32),
    fullscreen: Boolean(body.fullscreen),
    clientIncidentCount: Math.max(0, Math.trunc(Number(body.clientIncidentCount) || 0))
  };
}

function summarizeIntegrityEvents(events) {
  const list = Array.isArray(events) ? events : [];
  const incidents = list.filter((event) => INTEGRITY_INCIDENT_TYPES.has(event.eventType));
  const countsByType = {};
  incidents.forEach((event) => {
    countsByType[event.eventType] = (countsByType[event.eventType] || 0) + 1;
  });
  return {
    incidentCount: incidents.length,
    eventCount: list.length,
    countsByType,
    lastEventAt: list.length ? list[list.length - 1].receivedAt || null : null
  };
}

function finalizeAttempt(olympiad, attempt, reason = "finished", finishedAt = nowIso()) {
  if (attempt && attempt.status !== "in_progress" && attempt.finishedAt && attempt.finalSummary) {
    return attempt;
  }
  if(tourBriefings.pending(attempt)){
    attempt.pausedMs=tourBriefings.pausedDuration(attempt);
    delete attempt.tourBriefing;
  }
  attempt.status = reason === "expired" ? "expired" : "reviewed";
  attempt.finishedAt = finishedAt;
  const summary = summarizeAttempt(olympiad, attempt);
  attempt.totalFinalScore = summary.totalFinalScore;
  attempt.totalPenalty = summary.totalPenalty;
  attempt.finalSummary = summary;
  return attempt;
}

function advanceToNextTour(attempt) {
  const currentTour = getCurrentTour(attempt);
  if (!currentTour) {
    return false;
  }

  const currentTourState = getTourState(attempt, currentTour.id);
  if (currentTourState && !currentTourState.finishedAt) {
    currentTourState.finishedAt = nowIso();
  }

  const nextTour = (attempt.variant.tours || []).find(
    (tour) => tour.order === currentTour.order + 1
  );
  if (!nextTour) {
    attempt.currentStepIndex = attempt.variant.questions.length;
    return false;
  }

  attempt.currentStepIndex = nextTour.stepStart;
  startTourIfNeeded(attempt, nextTour);
  markQuestionPresented(attempt);
  return true;
}

function normalizeAttemptState(olympiad, attempt) {
  if (!attempt || attempt.status !== "in_progress" || !attempt.variant) {
    return attempt;
  }

  if(tourBriefings.pending(attempt))return attempt;
  const untimed = attempt.demonstration && attempt.teacherDemo;
  if (!untimed && !attempt.tourBriefingsEnabled && !clusterEdition.appliesTo(attempt.variant) && Date.now() > new Date(attempt.expiresAt).getTime()) {
    return finalizeAttempt(olympiad, attempt, "expired");
  }

  let currentTour = getCurrentTour(attempt);
  if (!currentTour) {
    return finalizeAttempt(olympiad, attempt, "finished");
  }

  startTourIfNeeded(attempt, currentTour);
  if(tourBriefings.pending(attempt))return attempt;

  if (untimed) {
    markQuestionPresented(attempt);
    return attempt;
  }

  if(require('./src/question-clock').enabled(attempt)){
    markQuestionPresented(attempt);
    while(attempt.status==='in_progress'){
      const question=getCurrentQuestion(attempt),tour=getCurrentTour(attempt);
      if(!question)return finalizeAttempt(olympiad,attempt,'finished');
      const deadline=require('./src/question-clock').deadline(attempt,question,tour);
      if(deadline===null||Date.now()<deadline)break;
      const endedAt=new Date(deadline).toISOString(),log=getQuestionLog(attempt,question.id);
      require('./src/answer-draft').saveTimedOut(attempt,question,deadline);
      log.timedOutAt=endedAt;log.timeSpentMs=Math.max(0,deadline-Date.parse(log.availableAt||log.presentedAt));
      attempt.currentStepIndex+=1;
      const next=getCurrentQuestion(attempt);
      if(!next)return finalizeAttempt(olympiad,attempt,'finished',clusterEdition.appliesTo(attempt.variant)?endedAt:undefined);
      if(next.tourId!==question.tourId){
        const state=getTourState(attempt,tour.id);if(state)state.finishedAt=endedAt;
        startTourIfNeeded(attempt,getCurrentTour(attempt),endedAt);
      }
      else tourBriefings.stationPause(attempt, tour, question.id, endedAt);
      if(tourBriefings.pending(attempt))return attempt;
      markQuestionPresented(attempt,endedAt);
    }
    return attempt;
  }

  while (currentTour) {
    const timing = getTiming(attempt);
    if (timing.totalRemainingMs <= 0) {
      return finalizeAttempt(olympiad, attempt, "expired");
    }
    if (timing.tourRemainingMs > 0) {
      break;
    }

    const moved = advanceToNextTour(attempt);
    if (!moved) {
      return finalizeAttempt(olympiad, attempt, "finished");
    }
    if(tourBriefings.pending(attempt))return attempt;
    currentTour = getCurrentTour(attempt);
  }

  markQuestionPresented(attempt);
  return attempt;
}

async function normalizeAndPersistIfChanged(olympiad, attempt) {
  if (!attempt) {
    return attempt;
  }

  const expectedRevision = Math.max(0, Number(attempt.stateRevision) || 0);
  const beforeQuestionLog = JSON.parse(JSON.stringify(attempt.questionLog || {}));
  // Normalization changes attempt state, never the immutable issued variant.
  // Avoid serializing its large photo catalogue twice on every participant request.
  const serializeState = value => { const state = { ...value }; delete state.variant; return JSON.stringify(state); };
  const before = serializeState(attempt);
  const normalized = normalizeAttemptState(olympiad, attempt);
  const after = serializeState(normalized);

  if (before !== after) {
    const questionIds = new Set([
      ...Object.keys(beforeQuestionLog),
      ...Object.keys(normalized.questionLog || {})
    ]);
    const changedQuestionIds = [...questionIds].filter(
      (questionId) =>
        JSON.stringify(beforeQuestionLog[questionId] || null) !==
        JSON.stringify(normalized.questionLog?.[questionId] || null)
    );
    normalized.stateRevision = expectedRevision + 1;
    const saved = await updateAttemptWithRevision(normalized, expectedRevision, {
      changedQuestionIds,
      stateOnly: changedQuestionIds.length === 0
    });
    if (!saved) {
      return (await loadAttemptById(attempt.id)) || normalized;
    }
    invalidateAttemptCaches();
  }

  return normalized;
}

function questionCount(attempt) {
  return attempt.variant && Array.isArray(attempt.variant.questions)
    ? attempt.variant.questions.length
    : 0;
}

function buildProgress(attempt) {
  const currentQuestion = getCurrentQuestion(attempt);
  const currentTour = getCurrentTour(attempt);
  const answeredCount = Object.keys(attempt.answers || {}).length;
  const totalQuestions = questionCount(attempt);

  let tourQuestionCount = 0;
  let tourQuestionIndex = 0;

  if (currentTour) {
    tourQuestionCount = currentTour.questionCount;
    tourQuestionIndex = currentQuestion ? currentQuestion.sequenceInTour : currentTour.questionCount;
  }

  return {
    answeredCount,
    totalQuestions,
    currentQuestionIndex: currentQuestion ? currentQuestion.globalIndex : totalQuestions,
    tourQuestionIndex,
    tourQuestionCount
  };
}

function buildAttemptView(olympiad, attempt, settings) {
  const summary = summarizeAttempt(olympiad, attempt);
  const currentQuestion = tourBriefings.pending(attempt) ? null : getCurrentQuestion(attempt);
  const currentTour = getCurrentTour(attempt);
  const routeTours = (attempt.variant?.tours || []).map((tour) => ({
    id: tour.id,
    code: tour.code,
    order: tour.order,
    title: tour.title,
    description: tour.description,
    timeLimitMinutes: tour.timeLimitMinutes,
    maxScore: tour.maxScore,
    questionCount: tour.questionCount,
    stepStart: tour.stepStart,
    stepEnd: tour.stepEnd
  }));
  const scoresVisible = storyRuns.scoresVisible(attempt,settings);

  return {
    id: attempt.id,
    participant: attempt.participant,
    demonstration: Boolean(attempt.demonstration),
    teacherDemo: Boolean(attempt.demonstration && attempt.teacherDemo),
    status: attempt.status,
    startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt,
    expiresAt: attempt.expiresAt,
    attemptNumber: Number(attempt.attemptNumber)||1,
    tourBriefing: tourBriefings.view(attempt,currentTour),
    autoSaveDrafts:Boolean(attempt.autoSaveDrafts),
    stateRevision: Math.max(0, Number(attempt.stateRevision) || 0),
    currentStepIndex: attempt.currentStepIndex,
    certificateOrder: certificateOrderFor(olympiad, attempt),
    certificateAvailable: certificateAvailable(attempt, settings),
    ...(clusterEdition.appliesTo(attempt.variant) ? { diplomaDegree: availableDiploma(attempt, summary) } : {}),
    story: storyRuns.storyView(attempt),
    dishService: buildDishService(attempt),
    progress: buildProgress(attempt),
    timing: getTiming(attempt),
    currentTour: currentTour
      ? {
          id: currentTour.id,
          code: currentTour.code,
          order: currentTour.order,
          title: currentTour.title,
          description: currentTour.description,
          timeLimitMinutes: currentTour.timeLimitMinutes,
          maxScore: currentTour.maxScore
        }
      : null,
    currentQuestion: sanitizeQuestion(currentQuestion, attempt),
    currentDraft:currentQuestion ? attempt.questionLog?.[currentQuestion.id]?.draft?.answerPayload||null : null,
    summary: {
      ...summary,
      totalFinalScore: scoresVisible ? summary.totalFinalScore : null,
      totalPenalty: scoresVisible ? summary.totalPenalty : null,
      tieBreak: scoresVisible ? summary.tieBreak : null,
      tourScores: scoresVisible
        ? summary.tourScores
        : summary.tourScores.map((tour) => ({
            tourId: tour.tourId,
            code: tour.code,
            title: tour.title,
            finalScore: null,
            maxScore: tour.maxScore,
            penalty: null
          }))
    },
    route: {
      tours: routeTours,
      questionCount: questionCount(attempt)
    }
  };
}

function buildAttemptPulse(olympiad, attempt, settings) {
  const currentTour = getCurrentTour(attempt);
  const summary = summarizeAttempt(olympiad, attempt);
  const scoresVisible = storyRuns.scoresVisible(attempt,settings);

  return {
    id: attempt.id,
    certificateAvailable: certificateAvailable(attempt, settings),
    story: storyRuns.storyView(attempt),
    status: attempt.status,
    startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt,
    expiresAt: attempt.expiresAt,
    attemptNumber: Number(attempt.attemptNumber)||1,
    tourBriefing: tourBriefings.view(attempt,currentTour),
    autoSaveDrafts:Boolean(attempt.autoSaveDrafts),
    stateRevision: Math.max(0, Number(attempt.stateRevision) || 0),
    currentStepIndex: attempt.currentStepIndex,
    progress: buildProgress(attempt),
    timing: getTiming(attempt),
    currentTour: currentTour
      ? {
          id: currentTour.id,
          code: currentTour.code,
          order: currentTour.order,
          title: currentTour.title,
          timeLimitMinutes: currentTour.timeLimitMinutes,
          maxScore: currentTour.maxScore
        }
      : null,
    summary:
      attempt.status === "in_progress"
        ? null
        : scoresVisible
          ? summary
          : {
              totalFinalScore: null,
              totalPenalty: null,
              totalDurationMs: summary.totalDurationMs,
              totalMaxScore: summary.totalMaxScore,
              tourScores: summary.tourScores.map((tour) => ({
                tourId: tour.tourId,
                code: tour.code,
                title: tour.title,
                finalScore: null,
                maxScore: tour.maxScore,
                penalty: null
              })),
              tieBreak: null
            }
  };
}

function formatCorrectAnswer(question) {
  if (!question) {
    return "";
  }

  if (question.type === "dish_detective") {
    return question.answerPolicy?.canonical || "";
  }

  if (question.type === "final_kitchen") {
    return question.dishes.map((dish) => `${dish.title}: ${dish.items.filter((item) => dish.correctIngredientIds.includes(item.id))
      .map((item) => item.text).join(", ")}`).join("\n");
  }

  if (question.type === "single_choice") {
    const correct = (question.options || []).find((option) => option.isCorrect);
    return correct ? correct.text : "";
  }

  if (question.type === "sequence_drag") {
    return (question.correctSequence || [])
      .map((itemId, index) => {
        const item = (question.items || []).find((entry) => entry.id === itemId);
        return `${index + 1}. ${item ? item.text : itemId}`;
      })
      .join("\n");
  }

  if (question.type === "ingredient_matrix") {
    return (question.correctIngredientIds || [])
      .map((itemId) => {
        const item = (question.items || []).find((entry) => entry.id === itemId);
        return item ? item.text : itemId;
      })
      .join(", ");
  }

  if (question.type === "dish_assembly") {
    return (question.correctIngredientIds || [])
      .map((itemId) => {
        const item = (question.items || []).find((entry) => entry.id === itemId);
        return item ? item.text : itemId;
      })
      .join(", ");
  }

  if (question.type === "bucket_sort") {
    return (question.buckets || [])
      .map((bucket) => {
        const items = (question.items || [])
          .filter((item) => question.correctBuckets[item.id] === bucket.id)
          .map((item) => item.text);
        return `${bucket.label}: ${items.join(", ")}`;
      })
      .join("\n");
  }

  return "";
}

function pm01QuestionCount(attempt) {
  return attempt.variant && Array.isArray(attempt.variant.questions)
    ? attempt.variant.questions.length
    : 0;
}

function markPm01QuestionPresented(attempt) {
  const question = getPm01CurrentQuestion(attempt);
  if (!question) {
    return;
  }

  const entry = getQuestionLog(attempt, question.id);
  if (!entry.presentedAt) {
    entry.presentedAt = nowIso();
    entry.sourceId = question.sourceId;
    entry.moduleId = question.moduleId;
    entry.moduleCode = question.moduleCode;
    entry.optionOrder = Array.isArray(question.options)
      ? question.options.map((option) => option.id)
      : [];
    entry.itemOrder = Array.isArray(question.items)
      ? question.items.map((item) => item.id)
      : [];
  }
}

function normalizePm01AttemptState(exam, attempt) {
  if (!attempt || attempt.status !== "in_progress" || !attempt.variant) {
    return attempt;
  }

  if (attempt.expiresAt && Date.now() > new Date(attempt.expiresAt).getTime()) {
    return finalizePm01Attempt(exam, attempt, "expired");
  }

  if (!getPm01CurrentQuestion(attempt)) {
    return finalizePm01Attempt(exam, attempt, "finished");
  }

  markPm01QuestionPresented(attempt);
  return attempt;
}

async function normalizePm01AndPersistIfChanged(exam, attempt) {
  if (!attempt) {
    return attempt;
  }

  const before = JSON.stringify(attempt);
  const normalized = normalizePm01AttemptState(exam, attempt);
  const after = JSON.stringify(normalized);

  if (before !== after) {
    await upsertAttempt(normalized);
    invalidateAttemptCaches();
  }

  return normalized;
}

function hasCompletePm01AttemptShape(attempt) {
  const modules = attempt?.variant?.modules || attempt?.variant?.tours || [];
  return Boolean(
    attempt &&
      Array.isArray(modules) &&
      modules.length &&
      Array.isArray(attempt.variant?.questions) &&
      attempt.variant.questions.length
  );
}

async function getCachedPm01AdminAttemptMap(exam) {
  const cache = runtimeCache.pm01AdminAttemptMap;
  if (
    isCacheFresh(cache, ADMIN_ATTEMPT_CACHE_TTL_MS) &&
    cache.revision === attemptsRevision &&
    cache.olympiadId === exam.id
  ) {
    return cache.value;
  }

  const attempts = currentOlympiadAttempts(await loadAttempts(), exam.id);
  const value = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  runtimeCache.pm01AdminAttemptMap = {
    value,
    loadedAt: Date.now(),
    revision: attemptsRevision,
    olympiadId: exam.id
  };
  return value;
}

async function loadPm01AttemptForAdmin(exam, attemptId) {
  const attemptMap = await getCachedPm01AdminAttemptMap(exam);
  const fullAttempt = attemptMap.get(attemptId);
  if (fullAttempt && hasCompletePm01AttemptShape(fullAttempt)) {
    return fullAttempt;
  }

  const attempt = await loadAttemptById(attemptId);
  if (!attempt || attempt.olympiadId !== exam.id) {
    return attempt;
  }
  return fullAttempt || attempt;
}

function buildPm01TrainingFeedback(question, result) {
  return {
    questionId: question.id,
    sourceId: question.sourceId,
    moduleId: question.moduleId,
    moduleCode: question.moduleCode,
    prompt: question.prompt,
    score: result.finalScore,
    maxScore: question.maxScore,
    correctAnswer: formatPm01CorrectAnswer(question),
    explanation:
      question.explanation ||
      (Array.isArray(question.solutionSteps) ? question.solutionSteps.join("\n") : "") ||
      (Array.isArray(question.answerPlan) ? question.answerPlan.join("\n") : ""),
    savedAt: nowIso()
  };
}

function buildPm01StudentAttemptView(exam, attempt) {
  return buildPm01AttemptView(exam, attempt, {
    hideScores: attempt.status === "in_progress" && (attempt.mode || "exam") === "exam"
  });
}

function parseDataUrl(value) {
  const text = String(value || "");
  const match = text.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) {
    return null;
  }
  const mimeType = match[1] || "application/octet-stream";
  const isBase64 = Boolean(match[2]);
  try {
    const buffer = isBase64
      ? Buffer.from(match[3] || "", "base64")
      : Buffer.from(decodeURIComponent(match[3] || ""), "utf8");
    return { mimeType, buffer };
  } catch (error) {
    return null;
  }
}

function readRequestBuffer(req, options = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const maxBytes = Number(options.maxBytes || 8 * 1024 * 1024);
    let totalBytes = 0;
    let rejected = false;

    req.on("data", (chunk) => {
      if (rejected) {
        return;
      }
      totalBytes += chunk.length;
      if (maxBytes > 0 && totalBytes > maxBytes) {
        rejected = true;
        const error = new Error("Голосовая запись слишком большая. Запишите ответ короче или оставьте текстовую заметку.");
        error.statusCode = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!rejected) {
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", reject);
  });
}

function withTimeout(promise, ms, message) {
  let timer = null;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message || "Операция заняла слишком много времени.")), ms);
    })
  ]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

function pm01VoiceAudioUrl(attemptId, questionId) {
  return `/api/admin/pm01/attempts/${encodeURIComponent(attemptId)}/voice/${encodeURIComponent(questionId)}/audio`;
}

function sendAudioBuffer(req, res, audio, payload) {
  const buffer = audio.buffer || Buffer.alloc(0);
  const total = buffer.length;
  const mimeType = audio.meta?.mimeType || payload.mimeType || "audio/webm";
  const fileName = String(audio.meta?.fileName || payload.audioName || "pm01-voice.webm").replace(/"/g, "");
  const baseHeaders = {
    "Content-Type": mimeType,
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    "Content-Disposition": `inline; filename="${fileName}"`
  };
  const range = String(req.headers.range || "").trim();

  if (!range) {
    res.writeHead(200, {
      ...baseHeaders,
      "Content-Length": String(total)
    });
    res.end(buffer);
    return;
  }

  const match = range.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) {
    res.writeHead(416, {
      ...baseHeaders,
      "Content-Range": `bytes */${total}`
    });
    res.end();
    return;
  }

  const suffixLength = !match[1] && match[2] ? Number(match[2]) : 0;
  const requestedStart = suffixLength ? total - suffixLength : Number(match[1] || 0);
  const requestedEnd = suffixLength ? total - 1 : Number(match[2] || total - 1);
  const start = Math.max(0, Math.min(Number.isFinite(requestedStart) ? requestedStart : 0, Math.max(total - 1, 0)));
  const end = Math.max(start, Math.min(Number.isFinite(requestedEnd) ? requestedEnd : total - 1, total - 1));

  if (!total || start >= total) {
    res.writeHead(416, {
      ...baseHeaders,
      "Content-Range": `bytes */${total}`
    });
    res.end();
    return;
  }

  const chunk = buffer.subarray(start, end + 1);
  res.writeHead(206, {
    ...baseHeaders,
    "Content-Length": String(chunk.length),
    "Content-Range": `bytes ${start}-${end}/${total}`
  });
  res.end(chunk);
}

function sendDataUrlAudioRange(req, res, dataUrl, payload) {
  const text = String(dataUrl || "");
  const headerMatch = text.match(/^data:([^;,]+)?(;base64)?,/);
  const range = String(req.headers.range || "").trim();
  if (!headerMatch || !headerMatch[2] || !range) {
    return false;
  }

  const mimeType = headerMatch[1] || payload.mimeType || "audio/webm";
  const fileName = String(payload.audioName || "pm01-voice.webm").replace(/"/g, "");
  const base64Start = headerMatch[0].length;
  const base64Length = text.length - base64Start;
  const padding = (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);
  const total = Math.max(0, Math.floor((base64Length * 3) / 4) - padding);
  const baseHeaders = {
    "Content-Type": mimeType,
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    "Content-Disposition": `inline; filename="${fileName}"`
  };
  const match = range.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || !total) {
    res.writeHead(416, {
      ...baseHeaders,
      "Content-Range": `bytes */${total}`
    });
    res.end();
    return true;
  }

  const suffixLength = !match[1] && match[2] ? Number(match[2]) : 0;
  const requestedStart = suffixLength ? total - suffixLength : Number(match[1] || 0);
  const requestedEnd = suffixLength ? total - 1 : Number(match[2] || total - 1);
  const start = Math.max(0, Math.min(Number.isFinite(requestedStart) ? requestedStart : 0, total - 1));
  const end = Math.max(start, Math.min(Number.isFinite(requestedEnd) ? requestedEnd : total - 1, total - 1));
  if (start >= total) {
    res.writeHead(416, {
      ...baseHeaders,
      "Content-Range": `bytes */${total}`
    });
    res.end();
    return true;
  }

  const firstGroup = Math.floor(start / 3);
  const lastGroup = Math.floor(end / 3);
  const encodedStart = base64Start + firstGroup * 4;
  const encodedEnd = base64Start + (lastGroup + 1) * 4;
  const decoded = Buffer.from(text.slice(encodedStart, encodedEnd), "base64");
  const offset = start - firstGroup * 3;
  const chunk = decoded.subarray(offset, offset + (end - start + 1));

  res.writeHead(206, {
    ...baseHeaders,
    "Content-Length": String(chunk.length),
    "Content-Range": `bytes ${start}-${end}/${total}`
  });
  res.end(chunk);
  return true;
}

function describePm01VoiceAudio(attempt, question, answer) {
  const payload = answer?.answerPayload || {};
  const hasStored = Boolean(payload.audioId);
  const hasLegacyInline = Boolean(payload.audioDataUrl);
  const hasFileMarker = Boolean(payload.audioName);
  const hasNote = Boolean(String(payload.transcriptNote || "").trim());
  const available = hasStored || hasLegacyInline;
  let status = "missing";
  let label = "Аудио не отправлено";

  if (available) {
    status = hasStored ? "stored" : "legacy_inline";
    label = hasStored ? "Запись доступна" : "Старая запись доступна";
  } else if (hasFileMarker) {
    status = "broken_marker";
    label = "Есть отметка о записи, но файл не найден";
  } else if (hasNote) {
    status = "text_only";
    label = "Только текстовая заметка";
  }

  return {
    status,
    label,
    available,
    hasStored,
    hasLegacyInline,
    hasFileMarker,
    hasNote,
    audioId: payload.audioId || "",
    audioName: payload.audioName || "",
    mimeType: payload.mimeType || "audio/webm",
    durationMs: Number(payload.durationMs || answer?.details?.durationMs || 0),
    byteLength: Number(payload.audioBytes || 0),
    audioUrl: available ? pm01VoiceAudioUrl(attempt.id, question.id) : ""
  };
}

function sanitizePm01AnswerForAdmin(attempt, question, answer) {
  if (!answer) {
    return null;
  }
  const sanitized = {
    ...answer,
    answerPayload: { ...(answer.answerPayload || {}) }
  };
  if (question?.type === "voice_response") {
    sanitized.voiceAudio = describePm01VoiceAudio(attempt, question, answer);
    if (sanitized.answerPayload.audioDataUrl) {
      sanitized.answerPayload.legacyAudioInline = true;
      delete sanitized.answerPayload.audioDataUrl;
    }
  }
  return sanitized;
}

function summarizePm01AttemptVoiceStatus(attempt) {
  const questions = (attempt.variant?.questions || []).filter((question) => question.type === "voice_response");
  const result = {
    total: questions.length,
    pending: 0,
    reviewed: 0,
    available: 0,
    missing: 0,
    textOnly: 0,
    broken: 0
  };

  questions.forEach((question) => {
    const answer = attempt.answers?.[question.id] || null;
    if (!answer) {
      result.missing += 1;
      return;
    }
    if (answer.manualStatus === "pending_review") {
      result.pending += 1;
    }
    if (answer.manualStatus === "reviewed") {
      result.reviewed += 1;
    }
    const audio = describePm01VoiceAudio(attempt, question, answer);
    if (audio.available) {
      result.available += 1;
    } else if (audio.status === "text_only") {
      result.textOnly += 1;
    } else if (audio.status === "broken_marker") {
      result.broken += 1;
    } else {
      result.missing += 1;
    }
  });

  return result;
}

async function normalizePm01VoiceAnswerPayload(attempt, question, answerPayload, existingAnswer = null) {
  const payload = { ...(answerPayload || {}) };
  const previousPayload = existingAnswer?.answerPayload || {};
  if (
    question?.type === "voice_response" &&
    payload.audioId &&
    !payload.audioDataUrl &&
    previousPayload.audioDataUrl &&
    previousPayload.audioId === payload.audioId
  ) {
    payload.audioDataUrl = previousPayload.audioDataUrl;
    payload.audioUploadStatus = previousPayload.audioUploadStatus || "inline_fallback";
    payload.audioUploadMessage = previousPayload.audioUploadMessage || "Запись сохранена в совместимом режиме.";
    payload.audioBytes = payload.audioBytes || previousPayload.audioBytes || 0;
    payload.mimeType = payload.mimeType || previousPayload.mimeType || "audio/webm";
    payload.audioName = payload.audioName || previousPayload.audioName || `${question.id}.webm`;
    return payload;
  }
  if (!question || question.type !== "voice_response" || !payload.audioDataUrl) {
    return payload;
  }

  const parsed = parseDataUrl(payload.audioDataUrl);
  if (!parsed || !parsed.buffer.length) {
    delete payload.audioDataUrl;
    payload.audioUploadStatus = "invalid";
    payload.audioUploadMessage = "Запись не удалось прочитать на сервере.";
    return payload;
  }

  if (PM01_VOICE_AUDIO_MAX_BYTES > 0 && parsed.buffer.length > PM01_VOICE_AUDIO_MAX_BYTES) {
    const error = new Error("Голосовая запись слишком большая. Запишите ответ короче или оставьте текстовую заметку.");
    error.statusCode = 413;
    throw error;
  }

  try {
    const audioId = generateId("pm01voice");
    const meta = await savePm01VoiceAudio(
      {
        id: audioId,
        attemptId: attempt.id,
        questionId: question.id,
        fileName: `${question.id}.webm`,
        mimeType: parsed.mimeType || "audio/webm",
        durationMs: Number(payload.durationMs || 0),
        byteLength: parsed.buffer.length,
        createdAt: nowIso()
      },
      parsed.buffer
    );

    delete payload.audioDataUrl;
    payload.audioId = meta.id || audioId;
    payload.audioName = payload.audioName || meta.fileName || `${question.id}.webm`;
    payload.mimeType = meta.mimeType || parsed.mimeType || "audio/webm";
    payload.audioBytes = meta.byteLength || parsed.buffer.length;
    payload.audioUploadStatus = "stored";
  } catch (error) {
    payload.mimeType = parsed.mimeType || payload.mimeType || "audio/webm";
    payload.audioBytes = parsed.buffer.length;
    payload.audioName = payload.audioName || `${question.id}.webm`;
    payload.audioUploadStatus = "inline_fallback";
    payload.audioUploadMessage = "Запись сохранена в совместимом режиме.";
  }
  return payload;
}

function normalizePm01Controls(raw = {}) {
  const defaultAttempts = Math.max(1, Math.min(10, Math.trunc(Number(raw.defaultAttempts || 1)) || 1));
  const grants = {};
  Object.entries(raw.grants || {}).forEach(([signature, grant]) => {
    const key = String(signature || "").trim();
    if (!key) {
      return;
    }
    const extraAttempts = Math.max(0, Math.min(20, Math.trunc(Number(grant?.extraAttempts || 0)) || 0));
    grants[key] = {
      extraAttempts,
      note: String(grant?.note || "").slice(0, 240),
      updatedAt: grant?.updatedAt || null
    };
  });

  return {
    ...DEFAULT_PM01_CONTROLS,
    ...raw,
    examEnabled: raw.examEnabled !== false,
    freeRepeatEnabled: raw.freeRepeatEnabled !== false,
    defaultAttempts,
    grants
  };
}

async function loadPm01Controls() {
  const drafts = await loadContentDrafts();
  return normalizePm01Controls(drafts[PM01_CONTROLS_DRAFT_KEY] || {});
}

async function savePm01Controls(controls, updatedBy = "admin") {
  const normalized = normalizePm01Controls({
    ...controls,
    updatedAt: nowIso(),
    updatedBy
  });
  await upsertContentDraft(PM01_CONTROLS_DRAFT_KEY, normalized);
  return normalized;
}

function pm01AttemptParticipantSignature(attempt) {
  const participant = attempt.participant || {};
  return makeParticipantSignature({
    fullName: participant.fullName || "",
    institution: participant.institution || "",
    groupName: participant.groupName || "",
    mentorName: participant.mentorName || ""
  });
}

function buildPm01ParticipantAccess(controls, attempts, participantSignature) {
  const signature = String(participantSignature || "").trim();
  const examAttempts = attempts
    .filter((attempt) => (attempt.mode || "exam") === "exam")
    .filter((attempt) => pm01AttemptParticipantSignature(attempt) === signature)
    .map((attempt) => ({
      ...attempt,
      participantSignature: pm01AttemptParticipantSignature(attempt)
    }));
  const completedAttempts = examAttempts.filter((attempt) => attempt.status !== "in_progress").length;
  const activeAttempts = examAttempts.filter((attempt) => attempt.status === "in_progress").length;
  const grant = controls.grants?.[signature] || { extraAttempts: 0, note: "", updatedAt: null };
  const allowedAttempts = controls.freeRepeatEnabled
    ? null
    : Number(controls.defaultAttempts || 1) + Number(grant.extraAttempts || 0);
  const latest = [...examAttempts].sort((left, right) => safeDateMs(right.startedAt) - safeDateMs(left.startedAt))[0] || null;

  return {
    participantSignature: signature,
    fullName: latest?.participant?.fullName || "",
    groupName: normalizeGroupName(latest?.participant?.groupName || ""),
    groupNameOriginal: latest?.participant?.groupNameOriginal || latest?.participant?.groupName || "",
    groupKey: normalizeGroupKey(latest?.participant?.groupName || ""),
    institution: latest?.participant?.institution || "",
    completedAttempts,
    activeAttempts,
    totalAttempts: examAttempts.length,
    extraAttempts: Number(grant.extraAttempts || 0),
    allowedAttempts,
    remainingAttempts: controls.freeRepeatEnabled ? null : Math.max(0, Number(allowedAttempts || 0) - completedAttempts),
    note: grant.note || "",
    updatedAt: grant.updatedAt || null
  };
}

function buildPm01ControlsView(controls, attempts) {
  const normalized = normalizePm01Controls(controls);
  const signatures = new Set([
    ...attempts
      .filter((attempt) => (attempt.mode || "exam") === "exam")
      .map((attempt) => pm01AttemptParticipantSignature(attempt)),
    ...Object.keys(normalized.grants || {})
  ]);

  const participants = Array.from(signatures)
    .filter(Boolean)
    .map((signature) => buildPm01ParticipantAccess(normalized, attempts, signature))
    .sort((left, right) => {
      const byGroup = (left.groupName || "").localeCompare(right.groupName || "", "ru");
      if (byGroup) {
        return byGroup;
      }
      return (left.fullName || left.participantSignature).localeCompare(
        right.fullName || right.participantSignature,
        "ru"
      );
    });

  return {
    ...normalized,
    participants
  };
}

function findActivePm01Attempt(exam, attempts, participantSignature, mode) {
  const normalizedMode = mode === "training" ? "training" : "exam";
  const signature = String(participantSignature || "").trim();
  return attempts
    .map((attempt) => normalizePm01AttemptState(exam, attempt))
    .find(
      (attempt) =>
        attempt &&
        (attempt.mode || "exam") === normalizedMode &&
        pm01AttemptParticipantSignature(attempt) === signature &&
        attempt.status === "in_progress"
    ) || null;
}

function summarizePm01AttemptsForAdmin(exam, attempts, settings) {
  const normalizedAttempts = attempts.map((attempt) => normalizePm01AttemptState(exam, attempt));
  const participantKeys = new Set();
  const institutions = new Set();
  const groups = new Set();
  const mentors = new Set();
  const statuses = new Set();
  const gradeMap = new Map();

  const scoredAttempts = normalizedAttempts.map((attempt) => ({
    attempt,
    summary: summarizePm01Attempt(exam, attempt)
  }));

  scoredAttempts.forEach(({ attempt, summary }) => {
    const participant = attempt.participant || {};
    const normalizedGroup = normalizeGroupName(participant.groupName || "");
    participantKeys.add(pm01AttemptParticipantSignature(attempt));
    if (participant.institution) {
      institutions.add(participant.institution);
    }
    if (normalizedGroup) {
      groups.add(normalizedGroup);
    }
    if (participant.mentorName) {
      mentors.add(participant.mentorName);
    }
    if (attempt.status) {
      statuses.add(attempt.status);
    }
    if (attempt.status !== "in_progress") {
      gradeMap.set(summary.grade, (gradeMap.get(summary.grade) || 0) + 1);
    }
  });

  const completed = scoredAttempts.filter(({ attempt }) => attempt.status !== "in_progress");
  const moduleAnalytics = (exam.modules || []).map((module) => {
    const scores = completed
      .map(({ summary }) => summary.moduleScores.find((item) => item.moduleId === module.id))
      .filter(Boolean);
    const total = scores.reduce((sum, item) => sum + Number(item.finalScore || 0), 0);
    const pendingManualReviews = scoredAttempts.reduce((sum, { summary }) => {
      const moduleScore = summary.moduleScores.find((item) => item.moduleId === module.id);
      return sum + Number(moduleScore?.pendingManualReviews || 0);
    }, 0);

    return {
      moduleId: module.id,
      code: module.code,
      title: module.title,
      maxScore: module.maxScore,
      attempts: scores.length,
      averageScore: scores.length ? Number((total / scores.length).toFixed(2)) : 0,
      pendingManualReviews
    };
  });

  const pendingVoice = scoredAttempts
    .flatMap(({ attempt }) =>
      (attempt.variant?.questions || [])
        .filter((question) => question.type === "voice_response")
        .map((question) => ({
          attempt,
          question,
          answer: attempt.answers?.[question.id] || null
        }))
    )
    .filter((entry) => entry.answer?.manualStatus === "pending_review")
    .map(({ attempt, question, answer }) => ({
      attemptId: attempt.id,
      questionId: question.id,
      participant: attempt.participant,
      variantTitle: attempt.variant?.variantTitle || "",
      prompt: question.prompt,
      savedAt: answer.savedAt || null
    }))
    .sort((left, right) => safeDateMs(left.savedAt) - safeDateMs(right.savedAt));

  const lastActivityCandidates = normalizedAttempts
    .map((attempt) => latestAttemptActivity(attempt))
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((value) => !Number.isNaN(value));

  return {
    exam: getPm01PublicData(exam),
    counts: {
      participants: participantKeys.size,
      attempts: normalizedAttempts.length,
      activeAttempts: normalizedAttempts.filter((attempt) => attempt.status === "in_progress").length,
      completed: normalizedAttempts.filter((attempt) => attempt.status !== "in_progress").length,
      pendingReview: normalizedAttempts.filter((attempt) => attempt.status === "pending_review").length,
      reviewed: normalizedAttempts.filter((attempt) => attempt.status === "reviewed" && (options.forceScores || !attempt.storyRunId || attempt._storyRun?.publishedAt)).length,
      institutions: institutions.size,
      groups: groups.size,
      mentors: mentors.size
    },
    catalogs: {
      institutions: sortCatalog(Array.from(institutions)),
      groups: sortCatalog(Array.from(groups)),
      mentors: sortCatalog(Array.from(mentors)),
      statuses: sortCatalog(Array.from(statuses))
    },
    gradeDistribution: Array.from(gradeMap.entries()).map(([grade, count]) => ({ grade, count })),
    moduleAnalytics,
    pendingVoice,
    capabilities: {
      storageBackend: settings.storageBackend || "file"
    },
    diagnostics: {
      appVersion: APP_VERSION,
      refreshedAt: nowIso(),
      serverTime: nowIso(),
      lastActivityAt: lastActivityCandidates.length
        ? new Date(Math.max(...lastActivityCandidates)).toISOString()
        : null,
      apiErrors: runtimeDiagnostics.apiErrors,
      lastApiErrorAt: runtimeDiagnostics.lastApiErrorAt,
      lastApiErrorMessage: runtimeDiagnostics.lastApiErrorMessage,
      lastApiErrorRoute: runtimeDiagnostics.lastApiErrorRoute
    }
  };
}

function buildPm01AdminAttemptDetail(exam, attempt) {
  const summary = summarizePm01Attempt(exam, attempt);
  const modules = (attempt.variant?.modules || attempt.variant?.tours || []).map((module) => ({
    id: module.id,
    code: module.code,
    title: module.title,
    maxScore: module.maxScore,
    questionCount: module.questionCount,
    score: summary.moduleScores.find((item) => item.moduleId === module.id) || null,
    questions: (attempt.variant?.questions || [])
      .filter((question) => question.moduleId === module.id)
      .map((question) => ({
        id: question.id,
        sourceId: question.sourceId,
        type: question.type,
        prompt: question.prompt,
        note: question.note || "",
        image: question.image || "",
        moduleId: question.moduleId,
        moduleCode: question.moduleCode,
        maxScore: question.maxScore,
        options: (question.options || []).map((option) => ({
          id: option.id,
          text: option.text,
          isCorrect: option.isCorrect
        })),
        items: question.items || [],
        slots: question.slots || [],
        buckets: question.buckets || [],
        fields: (question.fields || []).map((field) => ({ ...field })),
        hotspots: (question.hotspots || []).map((hotspot) => ({ ...hotspot })),
        answerPlan: question.answerPlan || [],
        rubric: question.rubric || [],
        formulas: question.formulas || [],
        solutionSteps: question.solutionSteps || [],
        explanation: question.explanation || "",
        correctAnswer: formatPm01CorrectAnswer(question),
        answer: sanitizePm01AnswerForAdmin(attempt, question, attempt.answers?.[question.id] || null),
        log: attempt.questionLog ? attempt.questionLog[question.id] || null : null
      }))
  }));

  return {
    attempt: {
      id: attempt.id,
      olympiadId: attempt.olympiadId,
      participant: {
        ...(attempt.participant || {}),
        groupName: normalizeGroupName(attempt.participant?.groupName || ""),
        groupNameOriginal: attempt.participant?.groupNameOriginal || attempt.participant?.groupName || ""
      },
      participantSignature: pm01AttemptParticipantSignature(attempt),
      clientIp: attempt.clientIp || "",
      accessKey: attempt.accessKey || "",
      selectedVariantId: attempt.selectedVariantId,
      selectedTicketId: attempt.selectedTicketId || attempt.variant?.materialTicket?.id || "",
      mode: attempt.mode || "exam",
      status: attempt.status,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
      expiresAt: attempt.expiresAt,
      variantMeta: {
        variantId: attempt.variant?.variantId,
        variantTitle: attempt.variant?.variantTitle,
        materialTicket: attempt.variant?.materialTicket || null,
        issuedQuestionIds: attempt.variant?.issuedQuestionIds || []
      }
    },
    summary,
    modules
  };
}

function csvEscape(value) {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, "\"\"")}"`;
}

async function buildPm01ExportRows(exam) {
  return currentOlympiadAttempts(await loadAttempts(), exam.id).map((attempt) => {
    const summary = summarizePm01Attempt(exam, attempt);
    const byModule = Object.fromEntries(
      summary.moduleScores.map((module) => [module.moduleId, module.finalScore])
    );
    return {
      fullName: attempt.participant?.fullName || "",
      institution: attempt.participant?.institution || "",
      groupName: normalizeGroupName(attempt.participant?.groupName || ""),
      groupNameOriginal: attempt.participant?.groupNameOriginal || attempt.participant?.groupName || "",
      mentorName: attempt.participant?.mentorName || "",
      clientIp: attempt.clientIp || "",
      mode: attempt.mode || "exam",
      variantTitle: attempt.variant?.variantTitle || "",
      ticketNumber: attempt.variant?.materialTicket?.number || "",
      ticketProduct: attempt.variant?.materialTicket?.product || "",
      status: attempt.status,
      startedAt: attempt.startedAt || "",
      finishedAt: attempt.finishedAt || "",
      situation: byModule.situation || 0,
      test: byModule.test || 0,
      calculation: byModule.calculation || 0,
      voice: byModule.voice || 0,
      simulation: byModule.simulation || 0,
      totalFinalScore: summary.totalFinalScore,
      grade: summary.grade,
      pendingManualReviews: summary.pendingManualReviews,
      totalDurationMs: summary.totalDurationMs
    };
  });
}

function createPm01AttemptsCsv(rows) {
  const headers = [
    "ФИО",
    "Учреждение",
    "Группа",
    "Преподаватель",
    "IP",
    "Режим",
    "Вариант",
    "Билет",
    "Полуфабрикат",
    "Статус",
    "Начало",
    "Завершение",
    "М0 Ситуация",
    "М1 Тест",
    "М2 Расчет",
    "М3 Голос",
    "М4 Симуляция",
    "Итоговый балл",
    "Оценка",
    "Ожидает проверки",
    "Время (мс)"
  ];

  const lines = [headers.map(csvEscape).join(";")];
  rows.forEach((row) => {
    lines.push(
      [
        row.fullName,
        row.institution,
        row.groupName,
        row.mentorName,
        row.clientIp,
        row.mode,
        row.variantTitle,
        row.ticketNumber,
        row.ticketProduct,
        row.status,
        row.startedAt,
        row.finishedAt,
        row.situation,
        row.test,
        row.calculation,
        row.voice,
        row.simulation,
        row.totalFinalScore,
        row.grade,
        row.pendingManualReviews,
        row.totalDurationMs
      ]
        .map(csvEscape)
        .join(";")
    );
  });
  return `\ufeff${lines.join("\n")}`;
}

function participantReportKey(attempt) {
  return attempt.participantSignature || pm01AttemptParticipantSignature(attempt) || attempt.participant?.fullName || attempt.id;
}

function comparePm01BestAttempt(left, right) {
  const leftScore = Number(left.summary?.totalFinalScore || 0);
  const rightScore = Number(right.summary?.totalFinalScore || 0);
  if (rightScore !== leftScore) {
    return rightScore - leftScore;
  }
  return safeDateMs(right.finishedAt || right.startedAt) - safeDateMs(left.finishedAt || left.startedAt);
}

function buildPm01GroupReportRows(exam, attempts, options = {}) {
  const filterGroupKey = String(options.groupKey || "").trim();
  const normalizedFilterGroupKey = normalizeGroupKey(filterGroupKey);
  const filtered = attempts
    .filter((attempt) => attempt && attempt.olympiadId === exam.id)
    .filter((attempt) => {
      if (!filterGroupKey) {
        return true;
      }
      const keys = [
        normalizeGroupKey(attempt.participant?.groupName || ""),
        normalizeGroupKey(attempt.participant?.groupNameOriginal || "")
      ].filter(Boolean);
      return keys.includes(filterGroupKey) || keys.includes(normalizedFilterGroupKey);
    })
    .map((attempt) => ({
      ...attempt,
      summary: summarizePm01Attempt(exam, attempt)
    }));
  const byStudent = new Map();

  filtered.forEach((attempt) => {
    const key = participantReportKey(attempt);
    if (!byStudent.has(key)) {
      byStudent.set(key, []);
    }
    byStudent.get(key).push(attempt);
  });

  return Array.from(byStudent.values())
    .map((items) => {
      const latest = [...items].sort((left, right) => safeDateMs(right.startedAt) - safeDateMs(left.startedAt))[0] || {};
      const examAttempts = items.filter((attempt) => (attempt.mode || "exam") !== "training");
      const trainingAttempts = items.filter((attempt) => (attempt.mode || "exam") === "training");
      const completedExamAttempts = examAttempts.filter((attempt) => attempt.status !== "in_progress");
      const best = [...completedExamAttempts].sort(comparePm01BestAttempt)[0] || null;
      const bestGrade = best?.summary?.grade || "";
      const bestScore = best ? best.summary.totalFinalScore : "";
      const passed = best ? Number(bestGrade || 0) >= 3 : false;
      const result = best ? (passed ? "прошел" : "не прошел") : "нет завершенного экзамена";
      const pending = best ? Number(best.summary.pendingManualReviews || 0) : 0;
      return {
        fullName: latest.participant?.fullName || "",
        groupName: normalizeGroupName(latest.participant?.groupName || ""),
        groupNameOriginal: latest.participant?.groupNameOriginal || latest.participant?.groupName || "",
        institution: latest.participant?.institution || "",
        mentorName: latest.participant?.mentorName || "",
        result,
        bestScore,
        bestGrade,
        bestStatus: best?.status || "",
        pendingManualReviews: pending,
        examAttempts: examAttempts.length,
        trainingAttempts: trainingAttempts.length,
        hadTraining: trainingAttempts.length ? "да" : "нет",
        totalAttempts: items.length,
        lastStartedAt: latest.startedAt || "",
        lastFinishedAt: latest.finishedAt || "",
        bestAttemptId: best?.id || ""
      };
    })
    .sort((left, right) => {
      const groupCompare = String(left.groupName || "").localeCompare(String(right.groupName || ""), "ru");
      if (groupCompare) {
        return groupCompare;
      }
      return String(left.fullName || "").localeCompare(String(right.fullName || ""), "ru");
    });
}

function createPm01GroupReportCsv(rows) {
  const headers = [
    "ФИО",
    "Группа",
    "Группа введена",
    "Учреждение",
    "Преподаватель",
    "Результат",
    "Лучший балл",
    "Оценка",
    "Статус лучшей попытки",
    "Голос на проверке",
    "Попыток экзамена",
    "Тренировок",
    "Была тренировка",
    "Всего попыток",
    "Последний старт",
    "Последнее завершение",
    "ID лучшей попытки"
  ];

  const lines = [headers.map(csvEscape).join(";")];
  rows.forEach((row) => {
    lines.push(
      [
        row.fullName,
        row.groupName,
        row.groupNameOriginal,
        row.institution,
        row.mentorName,
        row.result,
        row.bestScore,
        row.bestGrade,
        row.bestStatus,
        row.pendingManualReviews,
        row.examAttempts,
        row.trainingAttempts,
        row.hadTraining,
        row.totalAttempts,
        row.lastStartedAt,
        row.lastFinishedAt,
        row.bestAttemptId
      ]
        .map(csvEscape)
        .join(";")
    );
  });
  return `\ufeff${lines.join("\n")}`;
}

function safeExportNamePart(value, fallback = "group") {
  const text = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/п/g, "p")
    .replace(/к/g, "k")
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return text || fallback;
}

function cloneValue(value) {
  return global.structuredClone
    ? global.structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function parseCookies(req) {
  const source = String(req.headers.cookie || "");
  if (!source) {
    return {};
  }

  return source.split(";").reduce((accumulator, part) => {
    const [rawKey, ...rest] = part.split("=");
    const key = String(rawKey || "").trim();
    if (!key) {
      return accumulator;
    }

    accumulator[key] = decodeURIComponent(rest.join("=").trim());
    return accumulator;
  }, {});
}

function buildAdminCookie(token, expiresAt) {
  const parts = [
    `olympiad_admin_token=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${24 * 60 * 60}`
  ];

  if (expiresAt) {
    parts.push(`Expires=${new Date(expiresAt).toUTCString()}`);
  }

  return parts.join("; ");
}

function getAdminRequestTokens(req) {
  const authHeader = req.headers.authorization || "";
  const headerToken = req.headers["x-admin-token"] || "";
  const cookieToken = parseCookies(req).olympiad_admin_token || "";
  const authToken = authHeader.replace("Bearer ", "");

  return Array.from(
    new Set(
      [cookieToken, headerToken, authToken]
        .map((value) => String(value || "").trim())
        .filter(Boolean)
    )
  );
}

function adminTokenSecret(settings) {
  return [
    String(settings.adminPassword || ""),
    APP_VERSION,
    "olympiad-admin-session-v2"
  ].join("|");
}

function signAdminTokenPayload(payload, settings) {
  return crypto
    .createHmac("sha256", adminTokenSecret(settings))
    .update(payload)
    .digest("base64url");
}

function safeEqualText(left, right) {
  const leftBuffer = Buffer.from(String(left || ""));
  const rightBuffer = Buffer.from(String(right || ""));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function createStatelessAdminSession(settings) {
  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
  const nonce = generateId("nonce");
  const payload = `${expiresAt}.${nonce}`;
  const signature = signAdminTokenPayload(payload, settings);
  return {
    token: `stateless.${payload}.${signature}`,
    createdAt: nowIso(),
    expiresAt
  };
}

function verifyStatelessAdminSession(token, settings) {
  const parts = String(token || "").split(".");
  if (parts.length !== 4 || parts[0] !== "stateless") {
    return null;
  }

  const expiresAt = Number(parts[1]);
  const nonce = parts[2];
  const signature = parts[3];
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || !nonce || !signature) {
    return null;
  }

  const expected = signAdminTokenPayload(`${parts[1]}.${nonce}`, settings);
  if (!safeEqualText(signature, expected)) {
    return null;
  }

  return {
    token,
    createdAt: null,
    expiresAt,
    stateless: true
  };
}

async function requireAdmin(req) {
  const tokens = getAdminRequestTokens(req);
  if (!tokens.length) {
    return null;
  }

  const settings = getCachedSettings();
  for (const token of tokens) {
    const session = verifyStatelessAdminSession(token, settings);
    if (session) {
      return session;
    }
  }

  return null;
}

async function buildRankedAttempts(olympiad, settings, options = {}) {
  const exposeScores = options.forceScores || settings.showParticipantScore;
  const baseAttempts = options.attempts || currentOlympiadAttempts(await loadAttempts(), olympiad.id);
  for(const attempt of baseAttempts) await storyRuns.hydrate(attempt);

  const prepared = baseAttempts
    .map((attempt) => {
      const normalized = normalizeAttemptState(olympiad, attempt);
      const summary = summarizeAttempt(olympiad, normalized);
      return {
        ...normalized,
        _storyRun: normalized._storyRun,
        summary,
        diploma: diplomaByScore(summary.totalFinalScore)
      };
    });

  const canRank = attempt => (clusterEdition.appliesTo(attempt.variant) ? clusterEdition.eligible(attempt) : attempt.status === "reviewed") &&
    (!attempt.storyRunId || options.forceScores || attempt._storyRun?.publishedAt);
  const rankedCompleted = prepared
    .filter(canRank)
    .sort(compareAttemptsByRank)
    .map((attempt, index, sorted) => {
      const group = sorted.filter(a => require('./src/story-dialogue').rankingGroup(a) === require('./src/story-dialogue').rankingGroup(attempt));
      const groupIndex = group.indexOf(attempt);
      const rank =
        groupIndex > 0 && compareAttemptsByRank(attempt, group[groupIndex - 1]) === 0
          ? group[groupIndex - 1]._assignedRank
          : groupIndex + 1;
      attempt._assignedRank = rank;
      return { rank, _source: attempt };
    });

  const unranked = prepared
    .filter(attempt => !canRank(attempt))
    .sort((left, right) => safeDateMs(right.startedAt) - safeDateMs(left.startedAt))
    .map((attempt) => ({ rank: null, _source: attempt }));

  return [...rankedCompleted, ...unranked].map(({ rank, _source: attempt }) => ({
      rank,
      id: attempt.id,
      conditionVersion: require('./src/story-dialogue').conditionVersion(attempt),
      storyRunId: attempt.storyRunId || null,
      participant: attempt.participant,
      status: attempt.status,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
      summary: (attempt.storyRunId ? (options.forceScores || attempt._storyRun?.publishedAt) : exposeScores)
        ? attempt.summary
        : { totalFinalScore:null,totalMaxScore:attempt.summary.totalMaxScore,tourScores:attempt.summary.tourScores.map(t=>({tourId:t.tourId,code:t.code,title:t.title,maxScore:t.maxScore,finalScore:null,penalty:null})),totalPenalty:null,tieBreak:null },
      diploma: canRank(attempt) ? attempt.diploma : ""
    }));
}

function safeDateMs(value) {
  if (!value) {
    return 0;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeContentDraftPayload(payload) {
  const text = (value) => String(value || "").trim();
  const list = (value) =>
    (Array.isArray(value) ? value : [])
      .map((item) => String(item || "").trim())
      .filter(Boolean);

  const difficulty = text(payload.difficulty || "basic");
  const difficultyMap = {
    basic: "Базовый уровень",
    standard: "Повышенный уровень",
    advanced: "Высокий уровень"
  };

  return {
    theme: text(payload.theme),
    topic: text(payload.topic),
    focus: text(payload.focus),
    studentAction: text(payload.studentAction),
    difficulty: ["basic", "standard", "advanced"].includes(difficulty) ? difficulty : "basic",
    difficultyLabel: text(payload.difficultyLabel) || difficultyMap[difficulty] || difficultyMap.basic,
    estimatedTimeSec: Math.max(15, Number(payload.estimatedTimeSec) || 60),
    okCodes: list(payload.okCodes),
    pkFocus: list(payload.pkFocus),
    methodicalPurpose: text(payload.methodicalPurpose),
    updatedAt: nowIso()
  };
}

async function getCachedAdminAnalytics(olympiad, settings) {
  if (
    runtimeCache.adminAnalytics.value &&
    runtimeCache.adminAnalytics.revision === attemptsRevision &&
    runtimeCache.adminAnalytics.olympiadId === olympiad.id &&
    Date.now() - runtimeCache.adminAnalytics.loadedAt < CACHE_TTL_MS
  ) {
    return runtimeCache.adminAnalytics.value;
  }

  const rawAttempts = currentOlympiadAttempts(await loadAttempts(), olympiad.id).map((attempt) =>
    normalizeAttemptState(olympiad, attempt)
  );
  const ranked = await buildRankedAttempts(olympiad, settings, {
    attempts: rawAttempts,
    forceScores: true
  });

  const analytics = { rawAttempts, ranked };
  runtimeCache.adminAnalytics = {
    value: analytics,
    loadedAt: Date.now(),
    revision: attemptsRevision,
    olympiadId: olympiad.id
  };
  return analytics;
}

async function getCachedQuestionCatalog(olympiadBase, customQuestionMap) {
  if (
    runtimeCache.questionCatalog.value &&
    runtimeCache.questionCatalog.revision === contentRevision &&
    runtimeCache.questionCatalog.olympiadId === olympiadBase.id &&
    Date.now() - runtimeCache.questionCatalog.loadedAt < CONTENT_CACHE_TTL_MS
  ) {
    return runtimeCache.questionCatalog.value;
  }

  const catalog = buildQuestionCatalog(olympiadBase, customQuestionMap);
  runtimeCache.questionCatalog = {
    value: catalog,
    loadedAt: Date.now(),
    revision: contentRevision,
    olympiadId: olympiadBase.id
  };
  return catalog;
}

async function getCachedQuestionSummary(olympiadBase, customQuestionMap) {
  if (
    runtimeCache.questionSummary.value &&
    runtimeCache.questionSummary.revision === contentRevision &&
    runtimeCache.questionSummary.olympiadId === olympiadBase.id &&
    Date.now() - runtimeCache.questionSummary.loadedAt < CONTENT_CACHE_TTL_MS
  ) {
    return runtimeCache.questionSummary.value;
  }

  const summary = buildQuestionBankSummary(olympiadBase, customQuestionMap);
  runtimeCache.questionSummary = {
    value: summary,
    loadedAt: Date.now(),
    revision: contentRevision,
    olympiadId: olympiadBase.id
  };
  return summary;
}

function normalizeCustomQuestionPayload(payload, existingQuestion = null) {
  const text = (value) => String(value || "").trim();
  const normalizeOption = (value) => text(value).replace(/\s+/g, " ").trim();
  const parseList = (value) =>
    String(value || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

  const allowedTours = new Set(["T1", "T4"]);
  const cuisineCatalog = {
    ru: { label: "Русская кухня", group: "slavic", groupLabel: "Славянские кухни" },
    fr: { label: "Французская кухня", group: "western_europe", groupLabel: "Западная Европа" },
    it: { label: "Итальянская кухня", group: "western_europe", groupLabel: "Западная Европа" },
    jp: { label: "Японская кухня", group: "east_asia", groupLabel: "Восточная Азия" },
    mx: { label: "Мексиканская кухня", group: "latin_america", groupLabel: "Латинская Америка" },
    de: { label: "Немецкая кухня", group: "western_europe", groupLabel: "Западная Европа" },
    uk: { label: "Английская кухня", group: "western_europe", groupLabel: "Западная Европа" },
    balkan: { label: "Балканские кухни", group: "balkan", groupLabel: "Балканский регион" },
    mixed: { label: "Смешанный блок", group: "general", groupLabel: "Общий блок" }
  };

  const prompt = text(payload.prompt);
  if (!prompt) {
    throw new Error("Введите формулировку вопроса.");
  }

  const tourCode = text(payload.tourCode || "T1").toUpperCase();
  if (!allowedTours.has(tourCode)) {
    throw new Error("Сейчас авторские тесты можно добавлять для туров T1 и T4.");
  }

  const cuisine = text(payload.cuisine || "mixed").toLowerCase();
  const cuisineMeta = cuisineCatalog[cuisine];
  if (!cuisineMeta) {
    throw new Error("Выберите кухню для нового вопроса.");
  }

  const options = (Array.isArray(payload.options) ? payload.options : [])
    .map((option, index) => ({
      id: `option-${index + 1}`,
      text: normalizeOption(option.text),
      isCorrect: Boolean(option.isCorrect)
    }))
    .filter((option) => option.text);

  if (options.length < 4) {
    throw new Error("Заполните не меньше четырёх вариантов ответа.");
  }

  if (options.filter((option) => option.isCorrect).length !== 1) {
    throw new Error("Отметьте ровно один правильный вариант ответа.");
  }

  const difficulty = text(payload.difficulty || "basic");
  const difficultyMap = {
    basic: "Базовый уровень",
    standard: "Повышенный уровень",
    advanced: "Высокий уровень"
  };

  const id = existingQuestion?.id || text(payload.id) || generateId("custom_test");
  const dishLabel = text(payload.dishLabel || payload.theme || "Авторский тест");
  const estimatedTimeSec = Math.max(20, Number(payload.estimatedTimeSec) || 60);
  const maxScore = Math.max(1, Number(payload.maxScore) || (tourCode === "T4" ? 4 : 2));
  const createdAt = existingQuestion?.metadata?.createdAt || nowIso();

  return {
    id,
    type: "single_choice",
    tourCode,
    cuisine,
    cuisineLabel: cuisineMeta.label,
    cuisineGroup: cuisineMeta.group,
    cuisineGroupLabel: cuisineMeta.groupLabel,
    dishId: id,
    dishLabel,
    prompt,
    scenario: text(payload.scenario),
    note: text(payload.note),
    maxScore,
    options,
    metadata: {
      theme: text(payload.theme || dishLabel),
      topic: text(payload.topic),
      focus: text(payload.focus),
      studentAction: text(payload.studentAction || "Выберите правильный ответ"),
      difficulty: ["basic", "standard", "advanced"].includes(difficulty) ? difficulty : "basic",
      difficultyLabel: difficultyMap[difficulty] || difficultyMap.basic,
      estimatedTimeSec,
      okCodes: parseList(payload.okCodes),
      pkFocus: parseList(payload.pkFocus),
      methodicalPurpose: text(payload.methodicalPurpose),
      createdAt,
      updatedAt: nowIso()
    }
  };
}

function latestAttemptActivity(attempt) {
  const timestamps = [attempt.startedAt, attempt.finishedAt];

  Object.values(attempt.answers || {}).forEach((answer) => {
    if (answer && answer.savedAt) {
      timestamps.push(answer.savedAt);
    }
  });

  Object.values(attempt.questionLog || {}).forEach((entry) => {
    if (entry && entry.presentedAt) {
      timestamps.push(entry.presentedAt);
    }
    if (entry && entry.answeredAt) {
      timestamps.push(entry.answeredAt);
    }
  });

  const validTimestamps = timestamps
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((value) => !Number.isNaN(value));

  if (!validTimestamps.length) {
    return null;
  }

  return new Date(Math.max(...validTimestamps)).toISOString();
}

function sortCatalog(values) {
  return Array.from(new Set(values.filter(Boolean))).sort((left, right) =>
    left.localeCompare(right, "ru-RU")
  );
}

async function loadCustomQuestionMap() {
  return (await loadContentCustomQuestions()) || {};
}

function buildOlympiadWithCustomQuestions(olympiad, customQuestionsMap = {}) {
  const customQuestions = Object.values(customQuestionsMap || {});
  if (!customQuestions.length) {
    return olympiad;
  }

  const prepared = cloneValue(olympiad);
  prepared.questionBank = prepared.questionBank || {};
  prepared.questionBank.tour1Pools = Array.isArray(prepared.questionBank.tour1Pools)
    ? prepared.questionBank.tour1Pools
    : [];
  prepared.questionBank.tour4Tasks = Array.isArray(prepared.questionBank.tour4Tasks)
    ? prepared.questionBank.tour4Tasks
    : [];

  const tour1Questions = customQuestions.filter(
    (question) => question.type === "single_choice" && question.tourCode === "T1"
  );
  if (tour1Questions.length) {
    prepared.questionBank.tour1Pools.push({
      id: "author-custom-tests",
      title: "Авторские тестовые вопросы",
      questions: tour1Questions.map((question) => cloneValue(question))
    });
  }

  const tour4Questions = customQuestions.filter(
    (question) => question.type === "single_choice" && question.tourCode === "T4"
  );
  if (tour4Questions.length) {
    prepared.questionBank.tour4Tasks.push(
      ...tour4Questions.map((question) => cloneValue(question))
    );
  }

  return prepared;
}

function buildSuspiciousAttemptReport(olympiad, attempt, summary) {
  const answers = Object.keys(attempt.answers || {}).length;
  const totalQuestions = questionCount(attempt);
  const timings = Object.values(attempt.questionLog || {})
    .map((entry) => Number(entry.timeSpentMs))
    .filter((value) => Number.isFinite(value) && value >= 0);

  const veryFastAnswers = timings.filter((value) => value > 0 && value < 1500).length;
  const instantAnswers = timings.filter((value) => value >= 0 && value < 400).length;
  const averageTimeMs = timings.length
    ? Math.round(timings.reduce((sum, value) => sum + value, 0) / timings.length)
    : null;

  const signals = [];
  let severity = 0;

  if (attempt.status !== "in_progress" && answers < totalQuestions) {
    signals.push("Попытка завершена не по всем вопросам");
    severity += 2;
  }

  if (veryFastAnswers >= 4 && veryFastAnswers / Math.max(1, timings.length) >= 0.35) {
    signals.push(`Много очень быстрых ответов: ${veryFastAnswers}`);
    severity += 2;
  }

  if (instantAnswers >= 2) {
    signals.push(`Есть почти мгновенные ответы: ${instantAnswers}`);
    severity += 1;
  }

  if (
    summary.totalDurationMs &&
    answers >= 12 &&
    summary.totalDurationMs < Math.max(answers, 1) * 1500
  ) {
    signals.push("Общая скорость прохождения аномально высокая");
    severity += 1;
  }

  const startedAtMs = safeDateMs(attempt.startedAt);
  if (
    attempt.status === "in_progress" &&
    startedAtMs &&
    Date.now() - startedAtMs > 30 * 60 * 1000
  ) {
    signals.push("Попытка зависла в статусе in_progress более 30 минут");
    severity += 1;
  }

  if (!signals.length) {
    return null;
  }

  return {
    id: attempt.id,
    participant: attempt.participant,
    status: attempt.status,
    totalFinalScore: summary.totalFinalScore,
    answeredCount: answers,
    totalQuestions,
    averageTimeMs,
    veryFastAnswers,
    instantAnswers,
    lastActivityAt: latestAttemptActivity(attempt),
    severity,
    signals
  };
}

function getQuestionMetadata(question) {
  return question && question.metadata && typeof question.metadata === "object"
    ? question.metadata
    : {};
}

function metadataList(metadata, ...keys) {
  const values = keys.flatMap((key) => {
    const value = metadata[key];
    if (Array.isArray(value)) {
      return value;
    }
    return value ? [value] : [];
  });

  return Array.from(
    new Set(values.map((value) => String(value || "").trim()).filter(Boolean))
  );
}

function buildQuestionAnalytics(attempts) {
  const bySource = new Map();

  attempts.forEach((attempt) => {
    const questions = attempt.variant && Array.isArray(attempt.variant.questions)
      ? attempt.variant.questions
      : [];

    questions.forEach((question) => {
      const answer = attempt.answers ? attempt.answers[question.id] || null : null;
      const log = attempt.questionLog ? attempt.questionLog[question.id] || null : null;
      const sourceId = question.sourceId || question.id;
      const metadata = getQuestionMetadata(question);
      const competencyTags = metadataList(metadata, "competencyTags", "pkFocus");
      const fgosCodes = metadataList(metadata, "fgosCodes", "okCodes");

      if (!bySource.has(sourceId)) {
        bySource.set(sourceId, {
          sourceId,
          prompt: question.prompt,
          tourCode: question.tourCode || "",
          cuisine: question.cuisine || "mixed",
          dishLabel: question.dishLabel || "",
          difficulty: metadata.difficulty || "standard",
          taskKind: metadata.taskKind || metadata.typeLabel || question.type,
          theme: metadata.theme || "",
          competencyTags,
          fgosCodes,
          attempts: 0,
          answered: 0,
          totalScore: 0,
          totalMaxScore: 0,
          totalTimeMs: 0,
          tooFastCount: 0
        });
      }

      const row = bySource.get(sourceId);
      row.attempts += 1;

      if (answer) {
        const timeSpentMs = Number(
          answer.timeSpentMs || (log && log.timeSpentMs) || 0
        );
        row.answered += 1;
        row.totalScore += Number(answer.finalScore || 0);
        row.totalMaxScore += Number(question.maxScore || 0);
        row.totalTimeMs += timeSpentMs;
        if (timeSpentMs > 0 && timeSpentMs < 2500) {
          row.tooFastCount += 1;
        }
      } else if (log && log.answeredAt) {
        row.answered += 1;
      }
    });
  });

  return [...bySource.values()]
    .map((row) => {
      const avgScore = row.answered ? row.totalScore / row.answered : 0;
      const avgTimeMs = row.answered ? row.totalTimeMs / row.answered : 0;
      const successRate = row.totalMaxScore
        ? row.totalScore / row.totalMaxScore
        : 0;

      return {
        ...row,
        avgScore: Math.round(avgScore * 100) / 100,
        avgTimeMs: Math.round(avgTimeMs),
        successRate: Math.round(successRate * 1000) / 10,
        heatScore: Math.round((1 - successRate) * 1000) / 10
      };
    })
    .sort((left, right) => {
      if (right.heatScore !== left.heatScore) {
        return right.heatScore - left.heatScore;
      }
      return right.attempts - left.attempts;
    });
}

function buildCompetencyCoverage(attempts) {
  const coverage = new Map();

  attempts.forEach((attempt) => {
    const questions = attempt.variant && Array.isArray(attempt.variant.questions)
      ? attempt.variant.questions
      : [];

    questions.forEach((question) => {
      const metadata = getQuestionMetadata(question);
      const codes = metadataList(metadata, "fgosCodes", "okCodes");
      const competencyTags = metadataList(metadata, "competencyTags", "pkFocus");
      const labels = [
        ...codes.map((code) => ({ id: code, label: code })),
        ...competencyTags.map((tag) => ({ id: `tag:${tag}`, label: tag }))
      ];

      labels.forEach((item) => {
        if (!coverage.has(item.id)) {
          coverage.set(item.id, {
            id: item.id,
            label: item.label,
            questionCount: 0,
            attempts: 0,
            totalScore: 0,
            totalMaxScore: 0
          });
        }
        const bucket = coverage.get(item.id);
        bucket.questionCount += 1;

        const answer = attempt.answers ? attempt.answers[question.id] || null : null;
        if (answer) {
          bucket.attempts += 1;
          bucket.totalScore += Number(answer.finalScore || 0);
          bucket.totalMaxScore += Number(question.maxScore || 0);
        }
      });
    });
  });

  return [...coverage.values()]
    .map((item) => ({
      ...item,
      successRate: item.totalMaxScore
        ? Math.round((item.totalScore / item.totalMaxScore) * 1000) / 10
        : 0
    }))
    .sort((left, right) => left.label.localeCompare(right.label, "ru"));
}

function buildSuspiciousEvents(attempts) {
  const events = [];

  attempts.forEach((attempt) => {
    const participant = attempt.participant || {};
    const base = {
      attemptId: attempt.id,
      fullName: participant.fullName || "Без имени",
      institution: participant.institution || "",
      groupName: participant.groupName || ""
    };

    const answeredCount = Object.keys(attempt.answers || {}).length;
    const totalQuestions =
      attempt.variant && Array.isArray(attempt.variant.questions)
        ? attempt.variant.questions.length
        : 0;

    if (attempt.status === "expired" && answeredCount && totalQuestions) {
      events.push({
        ...base,
        type: "expired_attempt",
        severity: answeredCount < Math.ceil(totalQuestions * 0.5) ? "medium" : "low",
        label: "Попытка завершилась по таймауту",
        detail: `Отвечено ${answeredCount} из ${totalQuestions}`,
        happenedAt: attempt.finishedAt || attempt.startedAt || null
      });
    }

    const logs = attempt.questionLog || {};
    Object.entries(logs).forEach(([questionId, log]) => {
      const timeSpentMs = Number(log && log.timeSpentMs ? log.timeSpentMs : 0);
      if (timeSpentMs > 0 && timeSpentMs < 2500) {
        events.push({
          ...base,
          type: "too_fast_answer",
          severity: timeSpentMs < 1200 ? "high" : "medium",
          label: "Подозрительно быстрый ответ",
          detail: `${questionId}: ${timeSpentMs} мс`,
          happenedAt: log.answeredAt || log.presentedAt || attempt.startedAt || null
        });
      }
    });
  });

  return events
    .sort((left, right) => safeDateMs(right.happenedAt) - safeDateMs(left.happenedAt))
    .slice(0, 40);
}

function buildAdminSummary(olympiad, rawAttempts, ranked, settings) {
  const participantKeys = new Set();
  const institutions = new Set();
  const groups = new Set();
  const mentors = new Set();
  const statuses = new Set();
  const activeAttempts = rawAttempts.filter((attempt) => attempt.status === "in_progress");
  const institutionMap = new Map();
  const scoredAttempts = rawAttempts.map((attempt) => ({
    attempt,
    summary: summarizeAttempt(olympiad, attempt)
  }));

  rawAttempts.forEach((attempt) => {
    const participant = attempt.participant || {};
    const signature =
      attempt.participantSignature ||
      makeParticipantSignature({
        fullName: participant.fullName || "",
        institution: participant.institution || "",
        groupName: participant.groupName || "",
        mentorName: participant.mentorName || ""
      });

    participantKeys.add(signature);

    if (participant.institution) {
      institutions.add(participant.institution);
    }
    if (participant.groupName) {
      groups.add(participant.groupName);
    }
    if (participant.mentorName) {
      mentors.add(participant.mentorName);
    }
    if (attempt.status) {
      statuses.add(attempt.status);
    }
  });

  const lastActivityCandidates = rawAttempts
    .map((attempt) => latestAttemptActivity(attempt))
    .filter(Boolean)
    .map((value) => new Date(value).getTime())
    .filter((value) => !Number.isNaN(value));

  const completedAttempts = rawAttempts.filter((attempt) => attempt.status !== "in_progress");
  const completedAttemptSummaries = scoredAttempts
    .filter((entry) => entry.attempt.status !== "in_progress")
    .map((entry) => entry.summary);

  const tourAnalytics = (olympiad.tours || []).map((tour) => {
    const scores = completedAttemptSummaries
      .map((summary) => summary.tourScores.find((item) => item.tourId === tour.id))
      .filter(Boolean);

    const totalScore = scores.reduce((sum, item) => sum + item.finalScore, 0);

    return {
      tourId: tour.id,
      code: tour.code,
      title: tour.title,
      attempts: scores.length,
      averageScore: scores.length ? Number((totalScore / scores.length).toFixed(2)) : 0,
      completionRate: completedAttempts.length
        ? Number(((scores.length / completedAttempts.length) * 100).toFixed(1))
        : 0,
      maxScore: tour.maxScore
    };
  });

  ranked.forEach((attempt) => {
    const participant = attempt.participant || {};
    const institutionName = participant.institution || "Не указано";
    if (!institutionMap.has(institutionName)) {
      institutionMap.set(institutionName, {
        institution: institutionName,
        participants: new Set(),
        groups: new Set(),
        mentors: new Set(),
        attempts: 0,
        completed: 0,
        active: 0,
        totalScore: 0
      });
    }

    const entry = institutionMap.get(institutionName);
    entry.attempts += 1;
    entry.participants.add(
      makeParticipantSignature({
        fullName: participant.fullName || "",
        institution: participant.institution || "",
        groupName: participant.groupName || "",
        mentorName: participant.mentorName || ""
      })
    );
    if (participant.groupName) {
      entry.groups.add(participant.groupName);
    }
    if (participant.mentorName) {
      entry.mentors.add(participant.mentorName);
    }
    if (attempt.status === "in_progress") {
      entry.active += 1;
    } else {
      entry.completed += 1;
      entry.totalScore += Number(attempt.summary.totalFinalScore || 0);
    }
  });

  const institutionAnalytics = Array.from(institutionMap.values())
    .map((entry) => ({
      institution: entry.institution,
      participants: entry.participants.size,
      groups: entry.groups.size,
      mentors: entry.mentors.size,
      attempts: entry.attempts,
      completed: entry.completed,
      active: entry.active,
      averageScore: entry.completed
        ? Number((entry.totalScore / entry.completed).toFixed(2))
        : 0
    }))
    .sort((left, right) => {
      if (right.attempts !== left.attempts) {
        return right.attempts - left.attempts;
      }
      return left.institution.localeCompare(right.institution, "ru-RU");
    });

  const suspiciousAttempts = scoredAttempts
    .map((entry) => buildSuspiciousAttemptReport(olympiad, entry.attempt, entry.summary))
    .filter(Boolean)
    .sort((left, right) => {
      if (right.severity !== left.severity) {
        return right.severity - left.severity;
      }
      return safeDateMs(right.lastActivityAt) - safeDateMs(left.lastActivityAt);
    })
    .slice(0, 12);

  const startedDates = rawAttempts
    .map((attempt) => attempt.startedAt)
    .filter(Boolean)
    .map((value) => value.slice(0, 10))
    .sort();

  return {
    olympiad: getOlympiadPublicData(olympiad),
    counts: {
      participants: participantKeys.size,
      attempts: rawAttempts.length,
      completed: completedAttempts.length,
      activeAttempts: activeAttempts.length,
      institutions: institutions.size,
      groups: groups.size,
      mentors: mentors.size
    },
    catalogs: {
      institutions: sortCatalog(Array.from(institutions)),
      groups: sortCatalog(Array.from(groups)),
      mentors: sortCatalog(Array.from(mentors)),
      statuses: sortCatalog(Array.from(statuses)),
      startedDateMin: startedDates[0] || "",
      startedDateMax: startedDates[startedDates.length - 1] || ""
    },
    capabilities: {
      storageBackend: settings.storageBackend,
      yandexDiskEnabled: Boolean(
        settings.yandexDiskIntegration &&
          settings.yandexDiskIntegration.enabled &&
          settings.yandexDiskIntegration.oauthToken
      ),
      yandexDiskFolder:
        settings.yandexDiskIntegration && settings.yandexDiskIntegration.folder
          ? settings.yandexDiskIntegration.folder
          : ""
    },
    diagnostics: {
      appVersion: APP_VERSION,
      storageBackend: settings.storageBackend || "file",
      refreshedAt: nowIso(),
      serverTime: nowIso(),
      lastActivityAt: lastActivityCandidates.length
        ? new Date(Math.max(...lastActivityCandidates)).toISOString()
        : null,
      apiErrors: runtimeDiagnostics.apiErrors,
      lastApiErrorAt: runtimeDiagnostics.lastApiErrorAt,
      lastApiErrorMessage: runtimeDiagnostics.lastApiErrorMessage,
      lastApiErrorRoute: runtimeDiagnostics.lastApiErrorRoute
    },
    tourAnalytics,
    institutionAnalytics,
    suspiciousAttempts,
    questionAnalytics: buildQuestionAnalytics(rawAttempts),
    competencyCoverage: buildCompetencyCoverage(rawAttempts),
    suspiciousEvents: buildSuspiciousEvents(rawAttempts)
  };
}

async function buildExportRows(olympiad) {
  return currentOlympiadAttempts(await loadAttempts(), olympiad.id)
    .map((attempt) => {
      const summary = summarizeAttempt(olympiad, attempt);
      const byTour = Object.fromEntries(
        summary.tourScores.map((tour) => [tour.tourId, tour.finalScore])
      );
      return {
        fullName: attempt.participant.fullName,
        conditionVersion: require('./src/story-dialogue').conditionVersion(attempt),
        storyRunId: attempt.storyRunId || '',
        institution: attempt.participant.institution,
        groupName: attempt.participant.groupName,
        mentorName: attempt.participant.mentorName || "",
        status: attempt.status,
        startedAt: attempt.startedAt || "",
        finishedAt: attempt.finishedAt || "",
        totalFinalScore: summary.totalFinalScore,
        diploma: diplomaByScore(summary.totalFinalScore),
        tour1: byTour["tour-1"] || 0,
        tour2: byTour["tour-2"] || 0,
        tour3: byTour["tour-3"] || 0,
        tour4: byTour["tour-4"] || 0,
        tour5: byTour["tour-5"] || 0,
        totalDurationMs: summary.totalDurationMs
      };
    });
}

function sanitizeAttemptForExport(attempt) {
  if (!attempt || typeof attempt !== "object") {
    return attempt;
  }
  const { accessTokenHash, ...safeAttempt } = attempt;
  return safeAttempt;
}

async function uploadExportsToYandexDisk(olympiad, settings) {
  const disk = settings.yandexDiskIntegration || {};
  if (!disk.enabled || !disk.oauthToken) {
    throw new Error("В настройках не включена интеграция с Яндекс Диском или не указан OAuth-токен.");
  }

  const allAttempts = await loadAttempts();
  const rows = await buildExportRows(olympiad);
  const timestamp = Date.now();
  const baseFolder = `${disk.folder || "/Олимпиада_Национальные_кухни"}/${new Date()
    .toISOString()
    .slice(0, 10)}`;
  await ensureFolder(baseFolder, disk.oauthToken);

  const csvFileName = `results_${timestamp}.csv`;
  const jsonFileName = `results_${timestamp}.json`;
  const csvContent = createAttemptsCsv(rows);
  const jsonContent = JSON.stringify(
    currentOlympiadAttempts(allAttempts, olympiad.id).map(sanitizeAttemptForExport),
    null,
    2
  );

  const localCsvPath = saveExportFile(csvFileName, csvContent);
  const localJsonPath = saveExportFile(jsonFileName, jsonContent);

  await uploadBuffer(`${baseFolder}/${csvFileName}`, csvContent, disk.oauthToken);
  await uploadBuffer(`${baseFolder}/${jsonFileName}`, jsonContent, disk.oauthToken);

  return {
    folder: baseFolder,
    files: [
      { name: csvFileName, localPath: localCsvPath },
      { name: jsonFileName, localPath: localJsonPath }
    ]
  };
}

function serveStatic(req, res, pathname) {
  const fs = getFs();
  const path = getPath();
  const publicDir = getPublicDir();
  const filePath = path.join(
    publicDir,
    pathname === "/" ? "index.html" : pathname.slice(1)
  );

  if (!filePath.startsWith(publicDir)) {
    sendJson(res, 403, { ok: false, message: "Доступ запрещён." });
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    sendJson(res, 404, { ok: false, message: "Файл не найден." });
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".ico": "image/x-icon",
    ".png": "image/png",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml"
  };
  const isHtml = ext === ".html" || pathname === "/";
  const isServiceWorker = path.basename(filePath) === "sw.js";
  const cacheHeaders =
    isHtml || isServiceWorker
      ? {
          "Cache-Control": "no-cache, must-revalidate",
          Pragma: "no-cache",
          Expires: "0"
        }
      : {
          "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"
        };

  res.writeHead(200, {
    "Content-Type": contentTypes[ext] || "application/octet-stream",
    ...cacheHeaders
  });
  fs.createReadStream(filePath).pipe(res);
}

async function handleApi(req, res, url, runtime = {}) {
  await storageReady;

  const method = req.method;
  const pathname = url.pathname;
  if (publicDemo.demoEnabled() && pathname.startsWith('/api/admin/')) {
    sendJson(res,403,{ok:false,message:'Кабинет организатора недоступен в демоверсии.'}); return;
  }
  if (pathname === "/api/learning" || pathname.startsWith("/api/learning/")) {
    await handleLearningApi(req, res, url, runtime.learning || runtime);
    return;
  }
  const settings = getCachedSettings();
  let olympiadBase = null;
  let customQuestionMap = null;
  let olympiad = null;

  const ensureOlympiadBase = () => {
    olympiadBase = olympiadBase || getCachedOlympiadBase();
    return olympiadBase;
  };

  const ensureCustomQuestionMap = async () => {
    customQuestionMap = customQuestionMap || (await getCachedCustomQuestionMap());
    return customQuestionMap;
  };

  const ensureOlympiad = async () => {
    if (!olympiad) {
      olympiad = await getResolvedOlympiad();
      olympiadBase = olympiadBase || getCachedOlympiadBase();
      customQuestionMap = customQuestionMap || (await getCachedCustomQuestionMap());
    }
    return olympiad;
  };

  if (method === "GET" && pathname === "/api/health") {
    const olympiadHealth = ensureOlympiadBase();
    const pm01Health = getPm01Exam();
    sendJson(res, 200, {
      ok: true,
      app: "national-kitchens-olympiad",
      demonstration: publicDemo.demoEnabled(),
      appVersion: APP_VERSION,
      now: nowIso(),
      olympiadId: olympiadHealth.id,
      schemaVersion: olympiadHealth.schemaVersion,
      pm01: {
        id: pm01Health.id,
        schemaVersion: pm01Health.schemaVersion,
        variants: Array.isArray(pm01Health.variants) ? pm01Health.variants.length : 0,
        modules: Array.isArray(pm01Health.modules) ? pm01Health.modules.length : 0,
        totalMaxScore: pm01Health.scoring?.totalMaxScore || 0,
        routes: {
          student: "/pm01.html",
          admin: "/pm01-admin.html"
        }
      },
      storageBackend: settings.storageBackend || "file"
    });
    return;
  }

  if (method === "GET" && pathname === "/api/pm01/public/exam") {
    const exam = getPm01Exam();
    sendJson(res, 200, {
      ok: true,
      data: {
        ...getPm01PublicData(exam),
        appVersion: APP_VERSION
      }
    });
    return;
  }

  if (method === "POST" && pathname === "/api/pm01/public/register") {
    const exam = getPm01Exam();
    const body = await parseBody(req);
    const validation = validateParticipantProfile(body);
    if (!validation.valid) {
      sendJson(res, 400, { ok: false, message: validation.message });
      return;
    }

    const clientIp = getClientIp(req);

    sendJson(res, 200, {
      ok: true,
      data: {
        participant: validation.profile,
        activeAttemptId: null,
        activeTrainingAttemptId: null,
        alreadyCompleted: false,
        trainingAlreadyCompleted: false,
        clientIp
      }
    });
    return;
  }

  if (method === "POST" && pathname === "/api/pm01/public/attempts/start") {
    const exam = getPm01Exam();
    const body = await parseBody(req);
    const validation = validateParticipantProfile(body.participant || body);
    if (!validation.valid) {
      sendJson(res, 400, { ok: false, message: validation.message });
      return;
    }

    const mode = body.mode === "training" ? "training" : "exam";
    const variantId = String(body.variantId || "").trim();
    const selectedVariantId = mode === "exam" ? "mixed" : variantId || exam.variants[0].id;
    const ticketId = mode === "exam" ? "" : String(body.ticketId || "").trim();
    const materialTicket = ticketId ? getPm01MaterialTicket(ticketId) : null;
    if (mode === "training" && variantId && !exam.variants.some((variant) => variant.id === variantId)) {
      sendJson(res, 400, { ok: false, message: "Выберите корректный вариант ПМ.01." });
      return;
    }
    if (ticketId && !materialTicket) {
      sendJson(res, 400, { ok: false, message: "Выберите корректное комплексное задание ПМ.01." });
      return;
    }
    if (materialTicket && !isPm01TicketCompatibleWithVariant(selectedVariantId, materialTicket)) {
      sendJson(res, 400, {
        ok: false,
        message: "Комплексное задание не относится к выбранному варианту ПМ.01."
      });
      return;
    }

    const participantSignature = makeParticipantSignature(validation.profile);
    const participantNameKey = makeParticipantNameKey(validation.profile);
    const clientIp = getClientIp(req);
    const accessKey = makeAttemptAccessKey(clientIp, participantNameKey);
    const existingAttempts = currentOlympiadAttempts(await loadAttemptSummaries(), exam.id)
      .map((attempt) => normalizePm01AttemptState(exam, attempt));
    const activeAttemptSummary = findActivePm01Attempt(exam, existingAttempts, participantSignature, mode);

    if (activeAttemptSummary) {
      const activeAttempt = normalizePm01AttemptState(
        exam,
        (await loadAttemptById(activeAttemptSummary.id)) || activeAttemptSummary
      );
      await upsertAttempt(activeAttempt);
      invalidateAttemptCaches();
      sendJson(res, 200, {
        ok: true,
        data: buildPm01StudentAttemptView(exam, activeAttempt)
      });
      return;
    }

    if (mode === "exam") {
      const controls = await loadPm01Controls();
      if (!controls.examEnabled) {
        sendJson(res, 403, {
          ok: false,
          message: "Экзамен временно закрыт преподавателем. Дождитесь команды на начало."
        });
        return;
      }

      if (!controls.freeRepeatEnabled) {
        const participantAccess = buildPm01ParticipantAccess(controls, existingAttempts, participantSignature);

        if (participantAccess.remainingAttempts <= 0) {
          sendJson(res, 403, {
            ok: false,
            message: "Лимит экзаменационных попыток исчерпан. Обратитесь к преподавателю, чтобы он выдал дополнительную попытку."
          });
          return;
        }
      }
    }

    const routeSeed = generateId("pm01_route");
    const variant = buildPm01Variant(exam, selectedVariantId, {
      ticketId,
      seed: routeSeed,
      includePractice: mode === "training"
    });
    const startedAt = nowIso();
    const attempt = {
      id: generateId("pm01_attempt"),
      olympiadId: exam.id,
      schemaVersion: exam.schemaVersion || 1,
      participant: validation.profile,
      participantSignature,
      participantNameKey,
      clientIp,
      accessKey,
      selectedVariantId: variant.variantId,
      selectedTicketId: variant.materialTicket?.id || "",
      routeSeed,
      mode,
      startedAt,
      expiresAt: new Date(Date.now() + exam.durationMinutes * 60 * 1000).toISOString(),
      finishedAt: null,
      status: "in_progress",
      currentStepIndex: 0,
      variant,
      answers: {},
      questionLog: {},
      lastFeedback: null,
      totalFinalScore: 0,
      totalPenalty: 0
    };

    markPm01QuestionPresented(attempt);
    await upsertAttempt(attempt);
    invalidateAttemptCaches();

    sendJson(res, 201, {
      ok: true,
      data: buildPm01StudentAttemptView(exam, attempt)
    });
    return;
  }

  if (method === "GET" && pathname.match(/^\/api\/pm01\/public\/attempts\/[^/]+$/)) {
    const exam = getPm01Exam();
    const attemptId = pathname.split("/")[5];
    const attempt = await loadAttemptById(attemptId);
    if (!attempt || attempt.olympiadId !== exam.id) {
      sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
      return;
    }

    const normalized = await normalizePm01AndPersistIfChanged(exam, attempt);
    sendJson(res, 200, {
      ok: true,
      data: buildPm01StudentAttemptView(exam, normalized)
    });
    return;
  }

  if (method === "POST" && pathname.match(/^\/api\/pm01\/public\/attempts\/[^/]+\/jump$/)) {
    const exam = getPm01Exam();
    const attemptId = pathname.split("/")[5];
    const body = await parseBody(req);
    let attempt = await loadAttemptById(attemptId);

    if (!attempt || attempt.olympiadId !== exam.id) {
      sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
      return;
    }

    attempt = normalizePm01AttemptState(exam, attempt);
    if (attempt.status !== "in_progress") {
      await upsertAttempt(attempt);
      invalidateAttemptCaches();
      sendJson(res, 409, {
        ok: false,
        message: "Попытка ПМ.01 уже завершена.",
        data: buildPm01StudentAttemptView(exam, attempt)
      });
      return;
    }

    if ((attempt.mode || "exam") !== "training") {
      sendJson(res, 403, {
        ok: false,
        message: "Выбор модуля доступен только в тренировочном режиме."
      });
      return;
    }

    const moduleId = String(body.moduleId || "").trim();
    const module = (attempt.variant?.modules || []).find((entry) => entry.id === moduleId);
    if (!module || !Number.isInteger(module.stepStart)) {
      sendJson(res, 400, { ok: false, message: "Выберите корректный модуль ПМ.01." });
      return;
    }

    const practiceFamily = String(body.practiceFamily || "").trim();
    if (practiceFamily) {
      const questionIndex = (attempt.variant?.questions || []).findIndex(
        (question, index) =>
          index >= module.stepStart &&
          index <= module.stepEnd &&
          question.practiceOnly &&
          question.practiceFamily === practiceFamily
      );
      if (questionIndex < 0) {
        sendJson(res, 400, { ok: false, message: "Выберите корректный тренажер PX." });
        return;
      }
      attempt.currentStepIndex = questionIndex;
    } else {
      attempt.currentStepIndex = module.stepStart;
    }
    attempt.lastFeedback = null;
    markPm01QuestionPresented(attempt);
    await upsertAttempt(attempt);
    invalidateAttemptCaches();

    sendJson(res, 200, {
      ok: true,
      data: buildPm01StudentAttemptView(exam, attempt)
    });
    return;
  }

  if (method === "POST" && pathname.match(/^\/api\/pm01\/public\/attempts\/[^/]+\/voice\/[^/]+\/audio$/)) {
    const exam = getPm01Exam();
    const attemptId = pathname.split("/")[5];
    const questionId = decodeURIComponent(pathname.split("/")[7] || "");
    let attempt = await loadAttemptById(attemptId);

    if (!attempt || attempt.olympiadId !== exam.id) {
      sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
      return;
    }

    attempt = normalizePm01AttemptState(exam, attempt);
    if (attempt.status !== "in_progress") {
      sendJson(res, 409, {
        ok: false,
        message: "Попытка ПМ.01 уже завершена."
      });
      return;
    }

    const currentQuestion = getPm01CurrentQuestion(attempt);
    const question = (attempt.variant?.questions || []).find((item) => item.id === questionId);
    if (!question || question.type !== "voice_response" || currentQuestion?.id !== question.id) {
      sendJson(res, 400, {
        ok: false,
        message: "Голосовую запись можно прикрепить только к текущему голосовому заданию."
      });
      return;
    }

    let buffer;
    try {
      buffer = await readRequestBuffer(req, { maxBytes: PM01_VOICE_AUDIO_MAX_BYTES });
    } catch (error) {
      sendJson(res, error.statusCode || 400, {
        ok: false,
        message: error.message || "Не удалось прочитать голосовую запись."
      });
      return;
    }

    if (!buffer.length) {
      sendJson(res, 400, { ok: false, message: "Голосовая запись пустая. Запишите ответ еще раз." });
      return;
    }

    const mimeType = String(req.headers["content-type"] || "audio/webm").split(";")[0] || "audio/webm";
    const durationMs = Number(req.headers["x-pm01-duration-ms"] || url.searchParams.get("durationMs") || 0);
    const audioId = generateId("pm01voice");
    const audioName = `${question.id}.webm`;
    const meta = {
      id: audioId,
      attemptId: attempt.id,
      questionId: question.id,
      fileName: audioName,
      mimeType,
      durationMs,
      byteLength: buffer.length,
      createdAt: nowIso()
    };

    try {
      const stored = await withTimeout(
        savePm01VoiceAudio(meta, buffer),
        3500,
        "Отдельное хранилище аудио временно недоступно."
      );
      sendJson(res, 201, {
        ok: true,
        data: {
          audioId: stored.id || audioId,
          durationMs,
          audioBytes: buffer.length,
          mimeType,
          audioName: stored.fileName || audioName,
          audioUploadStatus: "stored",
          audioUploadMessage: "Запись загружена."
        }
      });
      return;
    } catch (error) {
      const savedAt = nowIso();
      const previousAnswer = attempt.answers?.[question.id] || null;
      const answerPayload = {
        audioId,
        audioDataUrl: `data:${mimeType};base64,${buffer.toString("base64")}`,
        durationMs,
        audioBytes: buffer.length,
        mimeType,
        transcriptNote: previousAnswer?.answerPayload?.transcriptNote || "",
        audioName,
        audioUploadStatus: "inline_fallback",
        audioUploadMessage: "Запись загружена в совместимом режиме."
      };
      const result = scorePm01Question(question, answerPayload, previousAnswer);
      attempt.answers = attempt.answers || {};
      attempt.answers[question.id] = {
        questionId: question.id,
        sourceId: question.sourceId,
        moduleId: question.moduleId,
        moduleCode: question.moduleCode,
        answerPayload,
        autoScore: result.autoScore,
        finalScore: result.finalScore,
        penalty: result.penalty || 0,
        details: result.details || {},
        manualStatus: result.manualStatus || null,
        manualReview: previousAnswer ? previousAnswer.manualReview || null : null,
        savedAt,
        timeSpentMs: previousAnswer?.timeSpentMs || 0
      };
      attempt._lastChangedQuestionId = question.id;
      await upsertAttempt(attempt);
      invalidateAttemptCaches();
      sendJson(res, 201, {
        ok: true,
        data: {
          audioId,
          durationMs,
          audioBytes: buffer.length,
          mimeType,
          audioName,
          audioUploadStatus: "inline_fallback",
          audioUploadMessage: "Запись загружена. Можно нажать «Ответить и далее»."
        }
      });
      return;
    }
  }

  if (method === "POST" && pathname.match(/^\/api\/pm01\/public\/attempts\/[^/]+\/answer$/)) {
    const exam = getPm01Exam();
    const attemptId = pathname.split("/")[5];
    const body = await parseBody(req, { maxBytes: 64 * 1024 * 1024 });
    let attempt = await loadAttemptById(attemptId);

    if (!attempt || attempt.olympiadId !== exam.id) {
      sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
      return;
    }

    attempt = normalizePm01AttemptState(exam, attempt);
    if (attempt.status !== "in_progress") {
      await upsertAttempt(attempt);
      invalidateAttemptCaches();
      sendJson(res, 409, {
        ok: false,
        message: "Попытка ПМ.01 уже завершена.",
        data: buildPm01StudentAttemptView(exam, attempt)
      });
      return;
    }

    const currentQuestion = getPm01CurrentQuestion(attempt);
    if (!currentQuestion) {
      const finalized = finalizePm01Attempt(exam, attempt, "finished");
      await upsertAttempt(finalized);
      invalidateAttemptCaches();
      sendJson(res, 200, {
        ok: true,
        data: buildPm01StudentAttemptView(exam, finalized)
      });
      return;
    }

    if (body.questionId && body.questionId !== currentQuestion.id) {
      sendJson(res, 200, {
        ok: true,
        data: buildPm01StudentAttemptView(exam, attempt)
      });
      return;
    }

    const savedAt = nowIso();
    const logEntry = getQuestionLog(attempt, currentQuestion.id);
    const timeSpentMs = logEntry.presentedAt
      ? Math.max(0, new Date(savedAt).getTime() - new Date(logEntry.presentedAt).getTime())
      : 0;
    const previousAnswer = attempt.answers[currentQuestion.id] || null;
    const answerPayload = await normalizePm01VoiceAnswerPayload(
      attempt,
      currentQuestion,
      body.answerPayload || {},
      previousAnswer
    );
    const result = scorePm01Question(currentQuestion, answerPayload, previousAnswer);

    attempt.answers[currentQuestion.id] = {
      questionId: currentQuestion.id,
      sourceId: currentQuestion.sourceId,
      moduleId: currentQuestion.moduleId,
      moduleCode: currentQuestion.moduleCode,
      answerPayload,
      autoScore: result.autoScore,
      finalScore: result.finalScore,
      penalty: result.penalty || 0,
      details: result.details || {},
      manualStatus: result.manualStatus || null,
      manualReview: previousAnswer ? previousAnswer.manualReview || null : null,
      savedAt,
      timeSpentMs
    };

    if (attempt.mode === "training") {
      attempt.lastFeedback = buildPm01TrainingFeedback(currentQuestion, result);
    } else {
      attempt.lastFeedback = null;
    }

    logEntry.answeredAt = savedAt;
    logEntry.timeSpentMs = timeSpentMs;
    attempt._lastChangedQuestionId = currentQuestion.id;
    attempt.currentStepIndex += 1;

    if (attempt.currentStepIndex >= pm01QuestionCount(attempt)) {
      attempt = finalizePm01Attempt(exam, attempt, "finished");
      await upsertAttempt(attempt);
      invalidateAttemptCaches();
      sendJson(res, 200, {
        ok: true,
        data: buildPm01StudentAttemptView(exam, attempt)
      });
      return;
    }

    markPm01QuestionPresented(attempt);
    attempt = normalizePm01AttemptState(exam, attempt);
    await upsertAttempt(attempt);
    invalidateAttemptCaches();

    sendJson(res, 200, {
      ok: true,
      data: buildPm01StudentAttemptView(exam, attempt)
    });
    return;
  }

  if (method === "POST" && pathname.match(/^\/api\/pm01\/public\/attempts\/[^/]+\/finish$/)) {
    const exam = getPm01Exam();
    const attemptId = pathname.split("/")[5];
    let attempt = await loadAttemptById(attemptId);

    if (!attempt || attempt.olympiadId !== exam.id) {
      sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
      return;
    }

    attempt = finalizePm01Attempt(exam, attempt, "finished");
    await upsertAttempt(attempt);
    invalidateAttemptCaches();
    sendJson(res, 200, {
      ok: true,
      data: buildPm01StudentAttemptView(exam, attempt)
    });
    return;
  }

  if (method === "GET" && pathname === "/api/public/olympiad") {
    const run = storyEnabled() ? await storyRuns.currentRun() : null;
    const data=getOlympiadPublicData(await ensureOlympiad(), run);
    data.demonstration=publicDemo.demoEnabled();
    data.teacherDemo=publicDemo.teacherDemoRequested(url);
    data.storyEnabled=storyEnabled();
    data.story=storyRuns.publicRun(run);
    if(storyRuns.recoveryPolicy())data.recovery=storyRuns.recoveryPolicy();
    sendJson(res, 200, { ok: true, data });
    return;
  }

  if (method === "POST" && pathname === "/api/public/register") {
    const olympiadData = await ensureOlympiad();
    const body = await parseBody(req, { maxBytes: 16 * 1024 });
    const run=storyEnabled()?await storyRuns.currentRun():null;
    const profile = publicDemo.demoEnabled() ? publicDemo.anonymousProfile(req, publicDemo.teacherDemoRequested(url)) : body;
    if(!profile){sendJson(res,400,{ok:false,message:'Обновите демоверсию: не удалось создать анонимную сессию.'});return;}
    const validation = validateOlympiadParticipantProfile(profile, run);
    if (!validation.valid) {
      sendJson(res, 400, { ok: false, message: validation.message });
      return;
    }

    if (!storyEnabled() && !isOlympiadAvailable(olympiadData)) {
      sendJson(res, 403, { ok: false, message: "Олимпиада сейчас недоступна." });
      return;
    }

    const signature = makeParticipantSignature(validation.profile);
    if(run&&!run.publishedAt)await participantRegistry.register(run.id,signature,validation.profile);
    const ownAttempt=run?await loadLatestStoryAttempt(run.id,signature):null;
    const attempts = run?(ownAttempt?[ownAttempt]:[]):currentOlympiadAttempts(await loadAttemptSummaries(), olympiadData.id).filter(
      (attempt) => attempt.participantSignature === signature && !attempt.storyRunId
    );
    const activeAttempt = attempts.find((attempt) => attempt.status === "in_progress");
    const completedAttempt = attempts.find((attempt) => attempt.status !== "in_progress");

    sendJson(res, 200, {
      ok: true,
      data: {
        participant: validation.profile,
        activeAttemptId: activeAttempt ? activeAttempt.id : null,
        alreadyCompleted: Boolean(completedAttempt && !activeAttempt),
        completedAttemptId: completedAttempt?.id || null,
        repeatAllowed: Boolean(run&&!clusterEdition.appliesTo(run)&&!run.publishedAt&&storyRuns.entryOpen(run))
      }
    });
    return;
  }

  if (method === "POST" && pathname === "/api/public/attempts/start") {
    const olympiadData = await ensureOlympiad();
    const body = await parseBody(req, { maxBytes: 16 * 1024 });
    const run=storyEnabled()?await storyRuns.currentRun():null;
    const cluster = clusterEdition.appliesTo(run);
    const teacherDemo = publicDemo.teacherDemoRequested(url);
    const profile = publicDemo.demoEnabled() ? publicDemo.anonymousProfile(req, teacherDemo) : (body.participant || body);
    if(!profile){sendJson(res,400,{ok:false,message:'Обновите демоверсию: не удалось создать анонимную сессию.'});return;}
    const validation = validateOlympiadParticipantProfile(profile, run);
    if (!validation.valid) {
      sendJson(res, 400, { ok: false, message: validation.message });
      return;
    }

    if (!storyEnabled() && !isOlympiadAvailable(olympiadData)) {
      sendJson(res, 403, { ok: false, message: "Олимпиада сейчас недоступна." });
      return;
    }

    const accessToken = readAttemptAccessToken(req);
    if (!isAttemptAccessTokenShapeValid(accessToken)) {
      sendJson(res, 400, {
        ok: false,
        message: "Не удалось создать защищённую сессию попытки. Обновите страницу и повторите старт."
      });
      return;
    }

    if (cluster && body.acceptedRules !== true) {
      sendJson(res, 400, { ok: false, message: "Подтвердите согласие с правилами олимпиады." });
      return;
    }

    const participantSignature = makeParticipantSignature(validation.profile);
    // New runs have a deterministic indexed identity. Avoid scanning all
    // participant summaries for every simultaneous start.
    let identity=makeOlympiadAttemptIdentity(run ? `${olympiadData.id}|${run.id}` : olympiadData.id,participantSignature,settings);
    let ownAttempt=run ? await loadLatestStoryAttempt(run.id,participantSignature) : null;
    let previousAttemptId=null,attemptNumber=1;
    if(body.retakeOf!==undefined){
      if (cluster) {
        sendJson(res, 409, { ok: false, message: "Положение предусматривает одну попытку на участника." });
        return;
      }
      if(!run||typeof body.retakeOf!=='string'||!/^attempt_[a-f0-9]{32}$/.test(body.retakeOf)){
        sendJson(res,400,{ok:false,message:'Некорректная повторная попытка.'});return;
      }
      // Deterministic child identity makes double clicks and lost responses idempotent.
      if(ownAttempt?.previousAttemptId===body.retakeOf){
        if(!hasAttemptAccess(req,ownAttempt)){sendAttemptAccessDenied(res);return;}
        const normalized=await normalizeAndPersistIfChanged(olympiadData,ownAttempt);
        sendJson(res,200,{ok:true,data:buildAttemptView(olympiadData,normalized,settings)});return;
      }
      if(!ownAttempt||ownAttempt.id!==body.retakeOf||ownAttempt.status==='in_progress'){
        sendJson(res,409,{ok:false,message:'Сначала завершите текущую попытку и обновите регистрацию.'});return;
      }
      previousAttemptId=ownAttempt.id;attemptNumber=(Number(ownAttempt.attemptNumber)||1)+1;
      identity=makeOlympiadAttemptIdentity(`${olympiadData.id}|${run.id}|retake:${previousAttemptId}`,participantSignature,settings);
      ownAttempt=null;
    }
    const currentAttempts = run ? (ownAttempt?[ownAttempt]:[]) : currentOlympiadAttempts(
      await loadAttemptSummaries(),olympiadData.id
    ).filter(a=>!a.storyRunId);
    const activeAttemptSummary = currentAttempts.find(
      (attempt) =>
        attempt.participantSignature === participantSignature &&
        attempt.status === "in_progress"
    );

    if (activeAttemptSummary) {
      const activeAttempt =
        (await loadAttemptById(activeAttemptSummary.id)) || activeAttemptSummary;
      if (!hasAttemptAccess(req, activeAttempt)) {
        sendAttemptAccessDenied(res);
        return;
      }
      const normalized = await normalizeAndPersistIfChanged(olympiadData, activeAttempt);
      sendJson(res, 200, {
        ok: true,
        data: buildAttemptView(olympiadData, normalized, settings)
      });
      return;
    }

    const completedAttempt = currentAttempts.find(
      (attempt) =>
        attempt.participantSignature === participantSignature &&
        attempt.status !== "in_progress"
    );
    if (completedAttempt) {
      sendJson(res, 403, {
        ok: false,
        message: "Для этого участника попытка уже завершена."
      });
      return;
    }

    const { attemptId, routeSeed } = identity;
    if (run ? !storyRuns.entryOpen(run) : storyEnabled()) {
      sendJson(res, 403, { ok: false, message: "Вход закрыт. Начатые попытки продолжаются." });
      return;
    }
    const variant = buildVariant(olympiadData, { seed: routeSeed, edition: run?.edition });
    if(run) freezeStoryVariant(variant,run);
    const tourPauses = Boolean(run && !cluster && body.tourBriefings === true);
    if(tourPauses)require('./src/answer-draft').minuteVariant(variant);
    const startedAt = nowIso();
    const attempt = {
      id: attemptId,
      ...(run?{storyRunId:run.id}:{}),
      olympiadId: olympiadData.id,
      schemaVersion: olympiadData.schemaVersion || 2,
      participant: validation.profile,
      participantSignature,
      attemptNumber,
      ...(previousAttemptId?{previousAttemptId}:{}),
      tourBriefingsEnabled:tourPauses,
      stationPausesEnabled:tourPauses && body.stationPauses === true,
      demonstration:publicDemo.demoEnabled(),
      ...(teacherDemo?{teacherDemo:true}:{}),
      ...(publicDemo.demoEnabled()?{demoVisitorHash:require('./src/demo-analytics').visitorKey(req.headers['x-demo-session'])}:{}),
      autoSaveDrafts:tourPauses,
      routeSeed,
      accessTokenHash: hashAttemptAccessToken(accessToken),
      stateRevision: 0,
      startedAt,
      expiresAt: teacherDemo ? null : new Date(
        Date.parse(startedAt) + (variant.durationMinutes || olympiadData.durationMinutes) * 60 * 1000
      ).toISOString(),
      finishedAt: null,
      status: "in_progress",
      currentStepIndex: 0,
      variant,
      answers: {},
      tourStates: {
        [variant.tours[0].id]: {
          startedAt,
          finishedAt: null
        }
      },
      questionLog: {},
      totalFinalScore: 0,
      totalPenalty: 0
    };

    if(attempt.tourBriefingsEnabled){attempt.tourStates={};startTourIfNeeded(attempt,variant.tours[0],startedAt);}
    if (teacherDemo && tourBriefings.pending(attempt)) tourBriefings.begin(attempt, variant.tours[0], Date.parse(startedAt));
    if(run) Object.defineProperty(attempt,"_storyRun",{value:run,configurable:true});
    markQuestionPresented(attempt);
    const creation = await createAttemptAtomic(attempt);
    if (!creation.created) {
      if(creation.entryClosed){sendJson(res,403,{ok:false,message:"Вход закрыт. Начатые попытки продолжаются."});return;}
      const existing = creation.attempt || (await loadAttemptById(attempt.id));
      if (!existing || existing.olympiadId !== olympiadData.id) {
        sendJson(res, 409, {
          ok: false,
          message: "Не удалось согласовать одновременный старт. Повторите попытку."
        });
        return;
      }
      if (!hasAttemptAccess(req, existing)) {
        sendAttemptAccessDenied(res);
        return;
      }
      const normalized = await normalizeAndPersistIfChanged(olympiadData, existing);
      sendJson(res, 200, {
        ok: true,
        data: buildAttemptView(olympiadData, normalized, settings)
      });
      return;
    }
    invalidateAttemptCaches();

    sendJson(res, 201, {
      ok: true,
      data: buildAttemptView(olympiadData, attempt, settings)
    });
    return;
  }

  if(method==='POST'&&pathname.match(/^\/api\/public\/attempts\/[^/]+\/draft$/)){
    const olympiad=await ensureOlympiad(),id=pathname.split('/')[4],body=await parseBody(req,{maxBytes:16*1024});
    for(let retry=0;retry<4;retry++){
      let attempt=await loadAttemptById(id);
      if(!attempt||attempt.olympiadId!==olympiad.id){sendJson(res,404,{ok:false,message:'Попытка не найдена.'});return;}
      if(!hasAttemptAccess(req,attempt)){sendAttemptAccessDenied(res);return;}
      attempt=await normalizeAndPersistIfChanged(olympiad,attempt);
      const question=getCurrentQuestion(attempt);
      if(!attempt.autoSaveDrafts||attempt.status!=='in_progress'||tourBriefings.pending(attempt)||question?.id!==body.questionId){
        sendJson(res,409,{ok:false,message:'Время этого задания завершилось.'});return;
      }
      if(!require('./src/answer-draft').valid(attempt,question,body.answerPayload)){
        sendJson(res,422,{ok:false,message:'Некорректный черновик ответа.'});return;
      }
      const expected=Number(attempt.stateRevision)||0,savedAt=nowIso();
      getQuestionLog(attempt,question.id).draft={answerPayload:body.answerPayload,savedAt};
      if(await updateAttemptWithRevision(attempt,expected,{changedQuestionIds:[question.id]})){
        invalidateAttemptCaches();sendJson(res,200,{ok:true,data:{questionId:question.id,savedAt}});return;
      }
    }
    sendJson(res,409,{ok:false,message:'Ответ изменился в другом окне. Повторите сохранение.'});return;
  }

  if(method==='POST'&&pathname.match(/^\/api\/public\/attempts\/[^/]+\/tour\/start$/)){
    const olympiad=await ensureOlympiad(),attemptId=pathname.split('/')[4],body=await parseBody(req,{maxBytes:4096});
    for(let retry=0;retry<4;retry++){
      let attempt=await loadAttemptById(attemptId);
      if(!attempt||attempt.olympiadId!==olympiad.id){sendJson(res,404,{ok:false,message:'Попытка не найдена.'});return;}
      if(!hasAttemptAccess(req,attempt)){sendAttemptAccessDenied(res);return;}
      attempt=await normalizeAndPersistIfChanged(olympiad,attempt);
      const tour=getCurrentTour(attempt);
      if(attempt.status!=='in_progress'||tour?.id!==body.tourId){sendJson(res,409,{ok:false,message:'Этот тур уже завершён. Обновите страницу.'});return;}
      if(!tourBriefings.pending(attempt)){sendJson(res,200,{ok:true,data:buildAttemptView(olympiad,attempt,settings)});return;}
      if(attempt.tourBriefing.stationTransition&&body.fromQuestionId!==attempt.tourBriefing.fromQuestionId){sendJson(res,409,{ok:false,message:'Эта подача уже пройдена. Обновите страницу.'});return;}
      const expected=Number(attempt.stateRevision)||0;
      tourBriefings.begin(attempt,tour);markQuestionPresented(attempt);
      if(await updateAttemptWithRevision(attempt,expected,{changedQuestionIds:[getCurrentQuestion(attempt).id]})){
        invalidateAttemptCaches();sendJson(res,200,{ok:true,data:buildAttemptView(olympiad,attempt,settings)});return;
      }
    }
    sendJson(res,409,{ok:false,message:'Не удалось согласовать старт тура. Нажмите ещё раз.'});return;
  }

  if (method === "GET" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/certificate$/)) {
    const olympiad=await ensureOlympiad();let attempt=await loadAttemptById(pathname.split("/")[4]);
    if(!attempt||attempt.olympiadId!==olympiad.id){sendJson(res,404,{ok:false,message:"Попытка не найдена."});return;}
    if(!hasAttemptAccess(req,attempt)){sendAttemptAccessDenied(res);return;}
    attempt=await normalizeAndPersistIfChanged(olympiad,attempt);
    const certificate=buildParticipantCertificate(olympiad,attempt,settings,url.searchParams.get('document'));
    sendJson(res,certificate?200:409,certificate?{ok:true,data:certificate}:{ok:false,message:"Свидетельство доступно после завершения олимпиады."},{"Cache-Control":"private, no-store"});return;
  }
  if (method === "GET" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/story-result$/)) {
    const olympiad=await ensureOlympiad();let attempt=await loadAttemptById(pathname.split("/")[4]);
    if(!attempt||attempt.olympiadId!==olympiad.id){sendJson(res,404,{ok:false,message:"Попытка не найдена."});return;}
    if(!hasAttemptAccess(req,attempt)){sendAttemptAccessDenied(res);return;}
    attempt=await normalizeAndPersistIfChanged(olympiad,attempt);
    sendJson(res,200,{ok:true,data:buildStoryResult(olympiad,attempt)},{"Cache-Control":"private, no-store"});return;
  }
  if (method === "GET" && pathname.match(/^\/api\/public\/attempts\/[^/]+$/)) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    const attempt = await loadAttemptById(attemptId);
    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
      return;
    }
    if (!hasAttemptAccess(req, attempt)) {
      sendAttemptAccessDenied(res);
      return;
    }

    const normalized = await normalizeAndPersistIfChanged(olympiadData, attempt);
    sendJson(res, 200, {
      ok: true,
      data: buildAttemptView(olympiadData, normalized, settings)
    });
    return;
  }

  if (method === "GET" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/current$/)) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    const attempt = await loadAttemptById(attemptId);
    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
      return;
    }
    if (!hasAttemptAccess(req, attempt)) {
      sendAttemptAccessDenied(res);
      return;
    }

    const normalized = await normalizeAndPersistIfChanged(olympiadData, attempt);
    const receiptQuestionId = url.searchParams.get("receiptQuestionId");
    const view = buildAttemptView(olympiadData, normalized, settings);
    if (receiptQuestionId !== null) {
      const issued = normalized.variant.questions.find(question => question.id === receiptQuestionId && question.type === "final_kitchen");
      if (!issued) {
        sendJson(res, 422, { ok: false, message: "Станция не принадлежит этой попытке." });
        return;
      }
      view.answerReceipt = { questionId: receiptQuestionId, saved: Boolean(normalized.answers?.[receiptQuestionId]) };
    }
    sendJson(res, 200, {
      ok: true,
      data: view
    });
    return;
  }

  if (method === "GET" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/pulse$/)) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    const attempt = await loadAttemptById(attemptId);
    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
      return;
    }
    if (!hasAttemptAccess(req, attempt)) {
      sendAttemptAccessDenied(res);
      return;
    }

    const normalized = await normalizeAndPersistIfChanged(olympiadData, attempt);
    sendJson(res, 200, {
      ok: true,
      data: buildAttemptPulse(olympiadData, normalized, settings)
    });
    return;
  }

  if (
    (method === "GET" || method === "POST") &&
    pathname.match(/^\/api\/public\/attempts\/[^/]+\/integrity$/)
  ) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    const attempt = await loadAttemptById(attemptId);
    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
      return;
    }
    if (!hasAttemptAccess(req, attempt)) {
      sendAttemptAccessDenied(res);
      return;
    }

    let events = await loadAttemptEvents(attemptId);
    if (method === "POST") {
      const finishedAtMs = attempt.finishedAt ? new Date(attempt.finishedAt).getTime() : 0;
      if (
        attempt.status !== "in_progress" &&
        (!finishedAtMs || Date.now() - finishedAtMs > 2 * 60 * 1000)
      ) {
        sendJson(res, 409, {
          ok: false,
          message: "Журнал этой попытки уже закрыт."
        });
        return;
      }
      const body = await parseBody(req, { maxBytes: 16 * 1024 });
      const event = normalizeIntegrityEvent(body);
      if (!event) {
        sendJson(res, 400, { ok: false, message: "Некорректное событие контроля." });
        return;
      }

      if (
        event.questionId &&
        !(attempt.variant?.questions || []).some((question) => question.id === event.questionId)
      ) {
        event.questionId = "";
      }
      const appendResult = await appendAttemptEvent(attemptId, event, 250);
      events = await loadAttemptEvents(attemptId);
      if (
        appendResult?.stored === false &&
        !events.some((item) => item.eventId === event.eventId)
      ) {
        sendJson(res, 429, { ok: false, message: "Лимит событий контроля исчерпан." });
        return;
      }
    }

    sendJson(res, 200, {
      ok: true,
      data: {
        summary: summarizeIntegrityEvents(events)
      }
    });
    return;
  }

  if (method === "POST" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/dish-selection$/)) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    const attempt = await loadAttemptById(attemptId);
    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." }); return;
    }
    if (!hasAttemptAccess(req, attempt)) { sendAttemptAccessDenied(res); return; }
    const body = await parseBody(req, { maxBytes: 4 * 1024 });
    if(tourBriefings.pending(attempt)){sendJson(res,409,{ok:false,message:'Сначала начните тур.'});return;}
    const result = await lockStationDish(attempt, body, {
      normalize: (stored) => normalizeAndPersistIfChanged(olympiadData, stored),
      save: updateAttemptWithRevision, load: loadAttemptById, onSaved: invalidateAttemptCaches
    });
    sendJson(res, result.status, result.status === 200 ? {
      ok: true, data: buildAttemptView(olympiadData, result.attempt, settings)
    } : { ok: false, message: result.message });
    return;
  }

  if (method === "POST" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/answer$/)) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    let attempt = await loadAttemptById(attemptId);

    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
      return;
    }
    if (!hasAttemptAccess(req, attempt)) {
      sendAttemptAccessDenied(res);
      return;
    }
    const body = await parseBody(req, { maxBytes: 32 * 1024 });

    const answerView = (stored) => {
      const view = buildAttemptView(olympiadData, stored, settings);
      const issued = stored.variant?.questions?.find((question) => question.id === body.questionId);
      if (issued?.interactionMode === "guest_order" || issued?.type === "final_kitchen" || (issued&&require('./src/question-clock').enabled(stored))) {
        view.answerReceipt = { questionId: body.questionId, saved: Boolean(stored.answers?.[body.questionId]) };
      }
      return view;
    };
    attempt = await normalizeAndPersistIfChanged(olympiadData, attempt);
    if (attempt.status !== "in_progress") {
      if (body.questionId && attempt.answers?.[body.questionId]) {
        sendJson(res, 200, {
          ok: true,
          data: answerView(attempt)
        });
        return;
      }
      sendJson(res, 409, {
        ok: false,
        message: "Попытка уже завершена."
      });
      return;
    }

    if(tourBriefings.pending(attempt)){
      if(body.questionId&&attempt.answers?.[body.questionId]){sendJson(res,200,{ok:true,data:answerView(attempt)});return;}
      sendJson(res,409,{ok:false,message:'Сначала прочитайте пояснение и нажмите «Начать тур».'});return;
    }
    const currentQuestion = getCurrentQuestion(attempt);
    if (!currentQuestion) {
      const expectedRevision = Math.max(0, Number(attempt.stateRevision) || 0);
      const finalized = finalizeAttempt(olympiadData, attempt, "finished");
      finalized.stateRevision = expectedRevision + 1;
      const saved = await updateAttemptWithRevision(finalized, expectedRevision, {
        stateOnly: true
      });
      const persisted = saved ? finalized : (await loadAttemptById(attemptId)) || finalized;
      if (saved) invalidateAttemptCaches();
      sendJson(res, 200, {
        ok: true,
        data: answerView(persisted)
      });
      return;
    }

    if (!body.questionId) {
      sendJson(res, 400, { ok: false, message: "Не указан идентификатор текущего задания." });
      return;
    }

    if (body.questionId !== currentQuestion.id) {
      sendJson(res, 200, {
        ok: true,
        data: answerView(attempt)
      });
      return;
    }

    if (!isLockedDishAnswer(attempt, currentQuestion, body.answerPayload)) {
      sendJson(res, 409, { ok: false, message: "Сначала подтвердите выбор блюда на этой станции." });
      return;
    }
    if (!validateAnswerPayload(currentQuestion, body.answerPayload)) {
      sendJson(res, 422, {
        ok: false,
        message: "Ответ содержит неизвестные элементы. Обновите страницу и повторите выбор."
      });
      return;
    }

    const expectedRevision = Math.max(0, Number(attempt.stateRevision) || 0);
    const questionLogBeforeAnswer = JSON.parse(JSON.stringify(attempt.questionLog || {}));
    const result = scoreQuestion(currentQuestion, body.answerPayload);
    const logEntry = getQuestionLog(attempt, currentQuestion.id);
    const savedAt = nowIso();
    const timeSpentMs = logEntry.presentedAt
      ? Math.max(0, new Date(savedAt).getTime() - new Date(logEntry.presentedAt).getTime())
      : 0;

    attempt.answers[currentQuestion.id] = {
      questionId: currentQuestion.id,
      sourceId: currentQuestion.sourceId,
      tourId: currentQuestion.tourId,
      answerPayload: body.answerPayload || {},
      autoScore: result.autoScore,
      finalScore: result.finalScore,
      penalty: result.penalty || 0,
      savedAt,
      timeSpentMs
    };

    logEntry.answeredAt = savedAt;
    logEntry.timeSpentMs = timeSpentMs;
    attempt._lastChangedQuestionId = currentQuestion.id;

    attempt.currentStepIndex += 1;
    const changedQuestionIds = [currentQuestion.id];
    if (attempt.currentStepIndex >= questionCount(attempt)) {
      attempt = finalizeAttempt(olympiadData, attempt, "finished");
    } else {
      const nextQuestion = getCurrentQuestion(attempt);
      const previousTourId = currentQuestion.tourId;
      if (nextQuestion && nextQuestion.tourId === previousTourId) tourBriefings.stationPause(attempt, getCurrentTour(attempt), currentQuestion.id, savedAt);
      const cluster = clusterEdition.appliesTo(attempt.variant);
      if (nextQuestion && nextQuestion.tourId !== previousTourId) {
        const previousTourState = getTourState(attempt, previousTourId);
        if (previousTourState && !previousTourState.finishedAt) {
          previousTourState.finishedAt = savedAt;
        }
        const nextTour = getCurrentTour(attempt);
        if (nextTour) {
          startTourIfNeeded(attempt, nextTour, cluster ? savedAt : undefined);
        }
      }
      markQuestionPresented(attempt, cluster ? savedAt : undefined);
      if (nextQuestion) changedQuestionIds.push(nextQuestion.id);
      attempt = normalizeAttemptState(olympiadData, attempt);
    }

    for (const questionId of new Set([
      ...Object.keys(questionLogBeforeAnswer),
      ...Object.keys(attempt.questionLog || {})
    ])) {
      if (
        JSON.stringify(questionLogBeforeAnswer[questionId] || null) !==
        JSON.stringify(attempt.questionLog?.[questionId] || null)
      ) {
        changedQuestionIds.push(questionId);
      }
    }
    attempt.stateRevision = expectedRevision + 1;
    const saved = await updateAttemptWithRevision(attempt, expectedRevision, {
      changedQuestionIds: [...new Set(changedQuestionIds)]
    });
    if (!saved) {
      const latest = await loadAttemptById(attemptId);
      if (latest?.answers?.[currentQuestion.id]) {
        sendJson(res, 200, {
          ok: true,
          data: answerView(latest)
        });
        return;
      }
      sendJson(res, 409, {
        ok: false,
        message: "Состояние попытки изменилось в другом окне. Обновите страницу."
      });
      return;
    }
    invalidateAttemptCaches();

    sendJson(res, 200, {
      ok: true,
      data: answerView(attempt)
    });
    return;
  }

  if (method === "POST" && pathname.match(/^\/api\/public\/attempts\/[^/]+\/finish$/)) {
    const olympiadData = await ensureOlympiad();
    const attemptId = pathname.split("/")[4];
    let attempt = await loadAttemptById(attemptId);

    if (!attempt || attempt.olympiadId !== olympiadData.id) {
      sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
      return;
    }
    if (!hasAttemptAccess(req, attempt)) {
      sendAttemptAccessDenied(res);
      return;
    }

    attempt = await normalizeAndPersistIfChanged(olympiadData, attempt);
    if (attempt.status !== "in_progress") {
      sendJson(res, 200, {
        ok: true,
        data: buildAttemptView(olympiadData, attempt, settings)
      });
      return;
    }

    const expectedRevision = Math.max(0, Number(attempt.stateRevision) || 0);
    attempt = finalizeAttempt(olympiadData, attempt, "finished");
    attempt.stateRevision = expectedRevision + 1;
    const saved = await updateAttemptWithRevision(attempt, expectedRevision, {
      stateOnly: true
    });
    if (!saved) {
      const latest = await loadAttemptById(attemptId);
      if (!latest || latest.olympiadId !== olympiadData.id) {
        sendJson(res, 409, {
          ok: false,
          message: "Не удалось подтвердить актуальное состояние попытки. Повторите завершение."
        });
        return;
      }
      attempt = latest;
      if (attempt.status === "in_progress") {
        sendJson(res, 409, {
          ok: false,
          message: "Состояние попытки изменилось во время завершения. Повторите завершение."
        });
        return;
      }
    } else {
      invalidateAttemptCaches();
    }
    sendJson(res, 200, {
      ok: true,
      data: buildAttemptView(olympiadData, attempt, settings)
    });
    return;
  }

  if (method === "POST" && pathname === "/api/admin/login") {
    const body = await parseBody(req);
    const password = String(body.password || "").trim();
    if (!settings.adminPassword) {
      sendJson(res, 503, {
        ok: false,
        message: "Пароль администратора не настроен. Укажите ADMIN_PASSWORD или adminPassword в config/settings.json."
      });
      return;
    }
    if (password !== String(settings.adminPassword || "").trim()) {
      sendJson(res, 401, {
        ok: false,
        message: "Неверный пароль администратора."
      });
      return;
    }

    const session = createStatelessAdminSession(settings);
    sendJson(
      res,
      200,
      { ok: true, data: { token: session.token, expiresAt: session.expiresAt } },
      { "Set-Cookie": buildAdminCookie(session.token, session.expiresAt) }
    );
    return;
  }

  if (method === "GET" && pathname === "/api/admin/session") {
    const session = await requireAdmin(req);
    if (!session) {
      sendJson(res, 401, {
        ok: false,
        message: "Требуется вход администратора."
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      data: {
        active: true,
        expiresAt: session.expiresAt
      }
    });
    return;
  }

  if (pathname.startsWith("/api/admin/")) {
    const session = await requireAdmin(req);
    if (!session) {
      sendJson(res, 401, {
        ok: false,
        message: "Требуется вход администратора."
      });
      return;
    }

    if(pathname==="/api/admin/story-runs"&&method==="GET") {
      const current=storyEnabled()?await storyRuns.currentRun():null,now=Date.now();
      const runs=await storyRuns.listRuns(),olympiad=await ensureOlympiad(),normalized=[];
      for(const a of (await loadAttemptSummaries()).filter(a=>a.storyRunId)) normalized.push(a.status==='in_progress'&&Date.parse(a.expiresAt)<=now?await normalizeAndPersistIfChanged(olympiad,await loadAttemptById(a.id)):a);
      sendJson(res,200,{ok:true,data:runs.map(run=>{
        const own=normalized.filter(a=>a.storyRunId===run.id),active=own.filter(a=>a.status==='in_progress').length;
        const closed=storyRuns.publicationClosed(run,now);
        const end=storyRuns.admissionEndsAt(run);
        const effectiveEntryEndsAt=Number.isFinite(end)?new Date(end).toISOString():null;
        const publicationBlockers=[...(!closed?['Приём новых участников ещё не завершён.']:[]),...(active?[`Активных попыток: ${active}.`]:[])];
        return {...storyRuns.publicRun(run,now),effectiveEntryEndsAt,isCurrent:run.id===current?.id,started:own.length,completed:own.length-active,active,canPublish:!run.publishedAt&&closed&&!active,publicationBlockers};
      })});return;
    }
    if(pathname==="/api/admin/story-runs"&&method==="POST") {
      const body=await parseBody(req,{maxBytes:4096});try{const run=await storyRuns.createRun(body.date,{startTime:body.startTime,endTime:body.endTime});invalidateAttemptCaches();sendJson(res,201,{ok:true,data:storyRuns.publicRun(run)});}catch(error){sendJson(res,409,{ok:false,message:error.message});}return;
    }
    if(pathname==='/api/admin/story-runs/current'&&method==='PATCH'){
      const body=await parseBody(req,{maxBytes:4096});try{const run=await storyRuns.selectRun(body.runId);invalidateAttemptCaches();sendJson(res,200,{ok:true,data:storyRuns.publicRun(run)});}catch(error){sendJson(res,409,{ok:false,message:error.message});}return;
    }
    if(pathname.match(/^\/api\/admin\/story-runs\/[^/]+\/schedule$/)&&method==='PATCH'){
      const body=await parseBody(req,{maxBytes:4096});
      if(Object.keys(body).some(k=>!['entryStartsAt','entryEndsAt'].includes(k))){sendJson(res,400,{ok:false,message:'Укажите только дату и время открытия и закрытия.'});return;}
      try{const run=await storyRuns.rescheduleRun(pathname.split('/')[4],body);invalidateAttemptCaches();sendJson(res,200,{ok:true,data:storyRuns.publicRun(run)});}
      catch(error){sendJson(res,409,{ok:false,message:/UNIQUE/.test(error.message)?'На эту дату уже есть проведение. Выберите его или другую дату.':error.message});}return;
    }
    if(pathname.match(/^\/api\/admin\/story-runs\/[^/]+$/)&&method==="PATCH") {
      const body=await parseBody(req,{maxBytes:4096});if(Object.keys(body).some(k=>!["stopped","decorationsDisabled","admissionMode"].includes(k))){sendJson(res,400,{ok:false,message:"Дата и версии закреплены. Создайте другое проведение."});return;}
      if(body.admissionMode!==undefined && (!['auto','open','closed'].includes(body.admissionMode)||body.stopped!==undefined)){sendJson(res,400,{ok:false,message:"Выберите один режим допуска: включено, выключено или по расписанию."});return;}
      try{const run=await storyRuns.updateRun(pathname.split("/")[4],body);invalidateAttemptCaches();sendJson(res,200,{ok:true,data:storyRuns.publicRun(run)});}catch(error){sendJson(res,409,{ok:false,message:error.message});}return;
    }
    if(pathname.match(/^\/api\/admin\/story-runs\/[^/]+\/publish$/)&&method==="POST") {
      const id=pathname.split("/")[4],olympiad=await ensureOlympiad();
      const run = await storyRuns.getRun(id);
      if (clusterEdition.appliesTo(run) && !run.publishedAt) {
        const body = await parseBody(req, {maxBytes:4096});
        if (body.approvedProtocol !== true) {
          sendJson(res, 409, {ok:false,message:'Подтвердите, что жюри утвердило итоговый протокол.'});
          return;
        }
      }
      for(const a of (await loadAttemptSummaries()).filter(a=>a.storyRunId===id&&a.status==="in_progress")) await normalizeAndPersistIfChanged(olympiad,await loadAttemptById(a.id));
      try{const run=await storyRuns.publishRun(id);invalidateAttemptCaches();sendJson(res,200,{ok:true,data:storyRuns.publicRun(run)});}catch(error){sendJson(res,409,{ok:false,message:error.message});}return;
    }
    if (pathname.startsWith("/api/admin/content/")) {
      olympiadBase = ensureOlympiadBase();
      customQuestionMap = await ensureCustomQuestionMap();
    }

    if (method === "GET" && pathname === "/api/admin/pm01/summary") {
      const exam = getPm01Exam();
      const attempts = selectRecentPm01AdminAttempts(
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        url
      );
      const controls = await loadPm01Controls();
      const summary = summarizePm01AttemptsForAdmin(exam, attempts, settings);
      summary.controls = buildPm01ControlsView(controls, attempts);
      sendJson(res, 200, {
        ok: true,
        data: summary
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/pm01/controls") {
      const exam = getPm01Exam();
      const attempts = selectRecentPm01AdminAttempts(
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        url
      )
        .map((attempt) => normalizePm01AttemptState(exam, attempt));
      const controls = await loadPm01Controls();
      sendJson(res, 200, {
        ok: true,
        data: buildPm01ControlsView(controls, attempts)
      });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/pm01/controls") {
      const exam = getPm01Exam();
      const body = await parseBody(req);
      const current = await loadPm01Controls();
      const controls = await savePm01Controls({
        ...current,
        examEnabled: body.examEnabled !== false,
        freeRepeatEnabled: body.freeRepeatEnabled === true,
        defaultAttempts: body.defaultAttempts
      });
      const attempts = selectRecentPm01AdminAttempts(
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        url
      )
        .map((attempt) => normalizePm01AttemptState(exam, attempt));
      sendJson(res, 200, {
        ok: true,
        data: buildPm01ControlsView(controls, attempts)
      });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/pm01/grants") {
      const exam = getPm01Exam();
      const body = await parseBody(req);
      const participantSignature = String(body.participantSignature || "").trim();
      if (!participantSignature) {
        sendJson(res, 400, { ok: false, message: "Не найден участник для выдачи попытки." });
        return;
      }

      const current = await loadPm01Controls();
      const currentGrant = current.grants?.[participantSignature] || { extraAttempts: 0, note: "", updatedAt: null };
      const nextExtra = Object.prototype.hasOwnProperty.call(body, "extraAttempts")
        ? Number(body.extraAttempts)
        : Number(currentGrant.extraAttempts || 0) + Number(body.delta || 1);
      const extraAttempts = Math.max(0, Math.min(20, Math.trunc(nextExtra) || 0));
      const controls = await savePm01Controls({
        ...current,
        grants: {
          ...(current.grants || {}),
          [participantSignature]: {
            extraAttempts,
            note: String(body.note || currentGrant.note || "").slice(0, 240),
            updatedAt: nowIso()
          }
        }
      });
      const attempts = selectRecentPm01AdminAttempts(
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        url
      )
        .map((attempt) => normalizePm01AttemptState(exam, attempt));
      sendJson(res, 200, {
        ok: true,
        data: buildPm01ControlsView(controls, attempts)
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/pm01/attempts") {
      const exam = getPm01Exam();
      const attempts = selectRecentPm01AdminAttempts(
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        url
      )
        .map((attempt) => normalizePm01AttemptState(exam, attempt))
        .map((attempt) => {
          const summary = summarizePm01Attempt(exam, attempt);
          return {
            id: attempt.id,
            participantSignature: pm01AttemptParticipantSignature(attempt),
            fullName: attempt.participant?.fullName || "",
            institution: attempt.participant?.institution || "",
            groupName: normalizeGroupName(attempt.participant?.groupName || ""),
            groupNameOriginal: attempt.participant?.groupNameOriginal || attempt.participant?.groupName || "",
            groupKey: normalizeGroupKey(attempt.participant?.groupName || ""),
            mentorName: attempt.participant?.mentorName || "",
            clientIp: attempt.clientIp || "",
            mode: attempt.mode || "exam",
            selectedVariantId: attempt.selectedVariantId || attempt.variant?.variantId || "",
            variantNumber: attempt.variant?.variantNumber || null,
            variantTitle: attempt.variant?.variantTitle || "",
            ticketNumber: attempt.variant?.materialTicket?.number || null,
            ticketProduct: attempt.variant?.materialTicket?.product || "",
            status: attempt.status,
            startedAt: attempt.startedAt,
            finishedAt: attempt.finishedAt,
            totalDurationMs: summary.totalDurationMs,
            totalFinalScore: summary.totalFinalScore,
            grade: summary.grade,
            moduleScores: summary.moduleScores.map((module) => ({
              moduleId: module.moduleId,
              code: module.code,
              title: module.title,
              finalScore: module.finalScore,
              maxScore: module.maxScore,
              answered: module.answered,
              questionCount: module.questionCount,
              pendingManualReviews: module.pendingManualReviews
            })),
            pendingManualReviews: summary.pendingManualReviews,
            voice: summarizePm01AttemptVoiceStatus(attempt)
          };
        })
        .sort((left, right) => {
          if (Number(right.totalFinalScore) !== Number(left.totalFinalScore)) {
            return Number(right.totalFinalScore) - Number(left.totalFinalScore);
          }
          return safeDateMs(right.startedAt) - safeDateMs(left.startedAt);
        });

      sendJson(res, 200, { ok: true, data: attempts });
      return;
    }

    if (method === "GET" && pathname.match(/^\/api\/admin\/pm01\/attempts\/[^/]+$/)) {
      const exam = getPm01Exam();
      const attemptId = pathname.split("/")[5];
      const attempt = await loadPm01AttemptForAdmin(exam, attemptId);

      if (!attempt || attempt.olympiadId !== exam.id) {
        sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
        return;
      }

      const normalized = normalizePm01AttemptState(exam, attempt);
      sendJson(res, 200, {
        ok: true,
        data: buildPm01AdminAttemptDetail(exam, normalized)
      });
      return;
    }

    if (method === "GET" && pathname.match(/^\/api\/admin\/pm01\/attempts\/[^/]+\/voice\/[^/]+\/audio$/)) {
      const exam = getPm01Exam();
      const attemptId = pathname.split("/")[5];
      const questionId = decodeURIComponent(pathname.split("/")[7] || "");
      const attempt = await loadPm01AttemptForAdmin(exam, attemptId);

      if (!attempt || attempt.olympiadId !== exam.id) {
        sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
        return;
      }

      const question = (attempt.variant?.questions || []).find((item) => item.id === questionId);
      const answer = attempt.answers?.[questionId] || null;
      const payload = answer?.answerPayload || {};
      let audio = null;

      if (payload.audioId) {
        try {
          audio = await loadPm01VoiceAudio(payload.audioId);
        } catch (error) {
          audio = null;
        }
      }
      if (!audio && payload.audioDataUrl) {
        if (question?.type === "voice_response" && sendDataUrlAudioRange(req, res, payload.audioDataUrl, payload)) {
          return;
        }
        const parsed = parseDataUrl(payload.audioDataUrl);
        if (parsed) {
          audio = {
            meta: {
              mimeType: parsed.mimeType || payload.mimeType || "audio/webm",
              fileName: payload.audioName || `${questionId}.webm`
            },
            buffer: parsed.buffer
          };
        }
      }

      if (!question || question.type !== "voice_response" || !audio || !audio.buffer?.length) {
        sendJson(res, 404, { ok: false, message: "Аудиозапись не найдена или не была отправлена." });
        return;
      }

      sendAudioBuffer(req, res, audio, payload);
      return;
    }

    if (method === "POST" && pathname.match(/^\/api\/admin\/pm01\/attempts\/[^/]+\/voice\/[^/]+\/review$/)) {
      const exam = getPm01Exam();
      const attemptId = pathname.split("/")[5];
      const questionId = decodeURIComponent(pathname.split("/")[7] || "");
      const body = await parseBody(req);
      const attempt = await loadPm01AttemptForAdmin(exam, attemptId);

      if (!attempt || attempt.olympiadId !== exam.id) {
        sendJson(res, 404, { ok: false, message: "Попытка ПМ.01 не найдена." });
        return;
      }

      try {
        const reviewed = applyPm01VoiceReview(exam, attempt, questionId, body);
        await upsertAttempt(reviewed);
        invalidateAttemptCaches();
        sendJson(res, 200, {
          ok: true,
          data: buildPm01AdminAttemptDetail(exam, reviewed)
        });
      } catch (error) {
        sendJson(res, 400, {
          ok: false,
          message: error.message || "Не удалось сохранить проверку голосового ответа."
        });
      }
      return;
    }

    if (method === "POST" && pathname === "/api/admin/pm01/exports/csv") {
      const exam = getPm01Exam();
      const fileName = `pm01_results_${Date.now()}.csv`;
      const filePath = saveExportFile(fileName, createPm01AttemptsCsv(await buildPm01ExportRows(exam)));
      sendJson(res, 200, { ok: true, data: { fileName, filePath } });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/pm01/exports/json") {
      const exam = getPm01Exam();
      const fileName = `pm01_results_${Date.now()}.json`;
      const filePath = saveExportFile(
        fileName,
        JSON.stringify(
          currentOlympiadAttempts(await loadAttempts(), exam.id).map(sanitizeAttemptForExport),
          null,
          2
        )
      );
      sendJson(res, 200, { ok: true, data: { fileName, filePath } });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/pm01/exports/group-csv") {
      const exam = getPm01Exam();
      const body = await parseBody(req);
      const groupKey = String(body.groupKey || "").trim();
      const groupSuffix = groupKey ? `_${safeExportNamePart(groupKey)}` : "_all_groups";
      const fileName = `pm01_group_report${groupSuffix}_${Date.now()}.csv`;
      const rows = buildPm01GroupReportRows(
        exam,
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        { groupKey }
      );
      const filePath = saveExportFile(fileName, createPm01GroupReportCsv(rows));
      sendJson(res, 200, {
        ok: true,
        data: {
          fileName,
          filePath,
          rows: rows.length,
          groupKey: groupKey || ""
        }
      });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/pm01/exports/group-csv/download") {
      const exam = getPm01Exam();
      const body = await parseBody(req);
      const groupKey = String(body.groupKey || "").trim();
      const groupSuffix = groupKey ? `_${safeExportNamePart(groupKey)}` : "_all_groups";
      const fileName = `pm01_group_report${groupSuffix}_${Date.now()}.csv`;
      const rows = buildPm01GroupReportRows(
        exam,
        currentOlympiadAttempts(await loadAttempts(), exam.id),
        { groupKey }
      );
      const csv = createPm01GroupReportCsv(rows);
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "Content-Length": String(Buffer.byteLength(csv)),
        "X-PM01-Report-Rows": String(rows.length)
      });
      res.end(csv);
      return;
    }

    if (method === "GET" && pathname === "/api/admin/summary") {
      const olympiadData = await ensureOlympiad();
      const { rawAttempts, ranked } = await getCachedAdminAnalytics(olympiadData, settings);

      sendJson(res, 200, {
        ok: true,
        data: buildAdminSummary(olympiadData, rawAttempts, ranked, settings)
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/content/summary") {
      const olympiadBaseData = ensureOlympiadBase();
      const customQuestionMapData = await ensureCustomQuestionMap();
      sendJson(res, 200, {
        ok: true,
        data: await getCachedQuestionSummary(olympiadBaseData, customQuestionMapData)
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/content/questions") {
      const olympiadBaseData = ensureOlympiadBase();
      const customQuestionMapData = await ensureCustomQuestionMap();
      sendJson(res, 200, {
        ok: true,
        data: await getCachedQuestionCatalog(olympiadBaseData, customQuestionMapData)
      });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/content/questions") {
      const body = await parseBody(req);
      const question = normalizeCustomQuestionPayload(body);
      await upsertContentCustomQuestion(question.id, question);
      invalidateContentCaches();
      sendJson(res, 200, {
        ok: true,
        data: question
      });
      return;
    }

    if (method === "PUT" && pathname.match(/^\/api\/admin\/content\/questions\/[^/]+$/)) {
      const customQuestionMapData = await ensureCustomQuestionMap();
      const questionId = decodeURIComponent(pathname.split("/")[5] || "");
      const existingQuestion = customQuestionMapData[questionId];
      if (!existingQuestion) {
        sendJson(res, 404, {
          ok: false,
          message: "Авторский вопрос не найден."
        });
        return;
      }

      const body = await parseBody(req);
      const question = normalizeCustomQuestionPayload(
        {
          ...body,
          id: questionId
        },
        existingQuestion
      );
      await upsertContentCustomQuestion(question.id, question);
      invalidateContentCaches();
      sendJson(res, 200, {
        ok: true,
        data: question
      });
      return;
    }

    if (method === "DELETE" && pathname.match(/^\/api\/admin\/content\/questions\/[^/]+$/)) {
      const questionId = decodeURIComponent(pathname.split("/")[5] || "");
      if (!customQuestionMap[questionId]) {
        sendJson(res, 404, {
          ok: false,
          message: "Авторский вопрос не найден."
        });
        return;
      }
      await deleteContentCustomQuestion(questionId);
      sendJson(res, 200, {
        ok: true,
        data: { questionId }
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/content/drafts") {
      const drafts = await loadContentDrafts();
      delete drafts[PM01_CONTROLS_DRAFT_KEY];
      sendJson(res, 200, {
        ok: true,
        data: drafts
      });
      return;
    }

    if (method === "PUT" && pathname.match(/^\/api\/admin\/content\/drafts\/[^/]+$/)) {
      const questionId = decodeURIComponent(pathname.split("/")[5] || "");
      const body = await parseBody(req);
      const draft = normalizeContentDraftPayload(body);
      await upsertContentDraft(questionId, draft);
      sendJson(res, 200, {
        ok: true,
        data: {
          questionId,
          draft
        }
      });
      return;
    }

    if (method === "DELETE" && pathname.match(/^\/api\/admin\/content\/drafts\/[^/]+$/)) {
      const questionId = decodeURIComponent(pathname.split("/")[5] || "");
      await deleteContentDraft(questionId);
      sendJson(res, 200, {
        ok: true,
        data: { questionId }
      });
      return;
    }

    if (method === "GET" && pathname === "/api/admin/attempts") {
      const olympiadData = await ensureOlympiad();
      const { ranked } = await getCachedAdminAnalytics(olympiadData, settings);
      const attempts = ranked.map((attempt) => ({
        rank: attempt.rank,
        id: attempt.id,
        fullName: attempt.participant.fullName,
        conditionVersion: attempt.conditionVersion,
        storyRunId: attempt.storyRunId,
        institution: attempt.participant.institution,
        groupName: attempt.participant.groupName,
        mentorName: attempt.participant.mentorName || "",
        status: attempt.status,
        startedAt: attempt.startedAt,
        finishedAt: attempt.finishedAt,
        totalFinalScore: attempt.summary.totalFinalScore,
        diploma: attempt.diploma
      }));

      sendJson(res, 200, { ok: true, data: attempts });
      return;
    }

    if(pathname==='/api/admin/participants'&&method==='GET'){
      const runId=url.searchParams.get('runId')||(await storyRuns.currentRun())?.id||'legacy';
      if(runId!=='legacy'&&!await storyRuns.getRun(runId)){sendJson(res,404,{ok:false,message:'Проведение не найдено.'});return;}
      const people=await organizerParticipants(await ensureOlympiad(),runId);
      sendJson(res,200,{ok:true,data:{runId,participants:people.map(({signature,...person})=>person)}});return;
    }
    if(pathname==='/api/admin/participants/import'&&method==='POST'){
      const body=await parseBody(req,{maxBytes:256*1024}),runId=body.runId||(await storyRuns.currentRun())?.id;
      const run=runId?await storyRuns.getRun(runId):null;
      if(!run||run.publishedAt){sendJson(res,409,{ok:false,message:'Выберите проведение без опубликованных итогов.'});return;}
      try{
        const raw=Array.isArray(body.participants)?body.participants:participantRegistry.parseImport(body.text,body.defaults||{});
        if(!raw.length||raw.length>500)throw Error('Нужен список от1до500 участников.');
        const people=raw.map((row,i)=>{const v=validateOlympiadParticipantProfile(row);if(!v.valid)throw Error(`Строка ${i+1}: ${v.message}`);return v.profile;});
        const unique=new Map(people.map(p=>[makeParticipantSignature(p),p]));
        if(body.preview===true){sendJson(res,200,{ok:true,data:{participants:[...unique.values()],count:unique.size,duplicates:people.length-unique.size}});return;}
        const existing=new Set((await participantRegistry.list(runId)).map(r=>r.participant_signature));
        // Sequential bounded writes stay below D1's per-request query budget.
        if(unique.size>80){sendJson(res,400,{ok:false,message:'Сохраните список порциями до80 участников. Предпросмотр поддерживает500.'});return;}
        for(const [signature,person]of unique)await participantRegistry.register(runId,signature,person,{expected:true});
        invalidateAttemptCaches();sendJson(res,200,{ok:true,data:{added:[...unique.keys()].filter(k=>!existing.has(k)).length,alreadyPresent:[...unique.keys()].filter(k=>existing.has(k)).length}});
      }catch(error){sendJson(res,400,{ok:false,message:error.message});}return;
    }
    if(pathname.match(/^\/api\/admin\/participants\/[a-f0-9]{64}$/)&&method==='PATCH'){
      const body=await parseBody(req,{maxBytes:4096}),runId=body.runId||(await storyRuns.currentRun())?.id||'legacy';
      if(Object.keys(body).some(k=>!['runId','mentorName'].includes(k))){sendJson(res,400,{ok:false,message:'Можно изменить только наставника.'});return;}
      const person=(await organizerParticipants(await ensureOlympiad(),runId)).find(p=>p.id===pathname.split('/')[4]);
      if(!person){sendJson(res,404,{ok:false,message:'Участник не найден в выбранном проведении.'});return;}
      try{const result=await participantRegistry.mentor(runId,makeParticipantSignature(person.participant),person.participant,body.mentorName);invalidateAttemptCaches();sendJson(res,200,{ok:true,data:result});}
      catch(error){sendJson(res,400,{ok:false,message:error.message});}return;
    }

    if (method === "GET" && pathname.match(/^\/api\/admin\/attempts\/[^/]+\/certificate$/)) {
      const olympiad = await ensureOlympiad(), attempt = await loadAttemptById(pathname.split("/")[4]);
      if (!attempt || attempt.olympiadId !== olympiad.id) {
        sendJson(res, 404, { ok: false, message: "Попытка не найдена." }); return;
      }
      const certificate = buildParticipantCertificate(olympiad, attempt, { ...settings, showParticipantScore: true }, url.searchParams.get('document'));
      sendJson(res, certificate ? 200 : 409, certificate ? { ok: true, data: certificate }
        : { ok: false, message: "Сертификат доступен после завершения попытки участником." }, { "Cache-Control": "private, no-store" });
      return;
    }

    if (method === 'PATCH' && /^\/api\/admin\/attempts\/[^/]+\/protocol$/.test(pathname)) {
      const attempt = await loadAttemptById(pathname.split('/')[4]);
      if (!attempt || attempt.olympiadId !== (await ensureOlympiad()).id) {
        sendJson(res, 404, {ok:false,message:'Попытка не найдена.'}); return;
      }
      const body = await parseBody(req, {maxBytes:4096});
      if (body.reason !== null && (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.trim().length > 300)) {
        sendJson(res, 400, {ok:false,message:'Укажите основание решения жюри, до 300 символов.'}); return;
      }
      try {
        const reason = body.reason?.trim() || null;
        await storyRuns.setProtocolExclusion(attempt, reason);
        invalidateAttemptCaches();
        sendJson(res, 200, {ok:true,data:{reason}});
      } catch (error) {
        sendJson(res, 409, {ok:false,message:error.message});
      }
      return;
    }

    if (method === "GET" && pathname.match(/^\/api\/admin\/attempts\/[^/]+$/)) {
      const olympiadData = await ensureOlympiad();
      const attemptId = pathname.split("/")[4];
      const attempt = await loadAttemptById(attemptId);

      if (!attempt || attempt.olympiadId !== olympiadData.id) {
        sendJson(res, 404, { ok: false, message: "Попытка не найдена." });
        return;
      }

      const summary = summarizeAttempt(olympiadData, attempt);
      const integrityEvents = await loadAttemptEvents(attempt.id);
      const detailTours = (attempt.variant.tours || []).map((tour) => ({
        id: tour.id,
        code: tour.code,
        title: tour.title,
        timeLimitMinutes: tour.timeLimitMinutes,
        maxScore: tour.maxScore,
        questionCount: tour.questionCount,
        score:
          summary.tourScores.find((item) => item.tourId === tour.id) || null,
        questions: (attempt.variant.questions || [])
          .filter((question) => question.tourId === tour.id)
          .map((question) => ({
            id: question.id,
            sourceId: question.sourceId,
            type: question.type,
            prompt: question.prompt,
            scenario: question.scenario || "",
            caseTitle: question.caseTitle || null,
            dishLabel: question.dishLabel || "",
            correctAnswer: formatCorrectAnswer(question),
            participantAnswer: formatParticipantAnswer(question, attempt.answers[question.id]),
            answerReview: reviewParticipantAnswer(question, attempt.answers[question.id]),
            options: (question.options || []).map((option) => ({
              id: option.id,
              text: option.text,
              isCorrect: option.isCorrect
            })),
            items: question.items || [],
            slots: question.slots || [],
            buckets: question.buckets || [],
            answer: attempt.answers[question.id] || null,
            log: attempt.questionLog ? attempt.questionLog[question.id] || null : null,
            maxScore: question.maxScore
          }))
      }));

      sendJson(res, 200, {
        ok: true,
        data: {
          attempt: {
            id: attempt.id,
            participant: attempt.participant,
            status: attempt.status,
            startedAt: attempt.startedAt,
            finishedAt: attempt.finishedAt,
            certificateAvailable: certificateAvailable(attempt, { ...settings, showParticipantScore: true }),
            ...(clusterEdition.appliesTo(attempt.variant) ? {
              diplomaDegree: availableDiploma(attempt, summary),
              protocolExclusion: attempt._storyRun?.protocolExclusions?.[attempt.id] || null,
              canSetProtocol: Boolean(attempt._storyRun && !attempt._storyRun.publishedAt && attempt.status !== 'in_progress')
            } : {}),
            variantMeta: {
              issuedQuestionIds: attempt.variant.issuedQuestionIds,
              optionOrderLog: attempt.variant.optionOrderLog,
              usedDishIds: attempt.variant.usedDishIds,
              seed: attempt.variant.seed || attempt.routeSeed || "",
              blueprintVersion: attempt.variant.blueprintVersion || null,
              conditionVersion: require('./src/story-dialogue').conditionVersion(attempt),
              dialogueVersion: attempt.variant.dialogueVersion || 0,
              storyRunId: attempt.storyRunId || null
            },
            integritySummary: summarizeIntegrityEvents(integrityEvents)
          },
          summary,
          tours: detailTours,
          integrityEvents
        }
      });
      return;
    }

    if(method==='GET'&&/^\/api\/admin\/exports\/(csv|json)\/download$/.test(pathname)){
      const kind=pathname.split('/')[4],olympiad=await ensureOlympiad(),runId=url.searchParams.get('runId');
      const selected=a=>!runId||(a.storyRunId||'legacy')===runId;
      let protocol = null;
      if (kind === 'csv' && url.searchParams.get('protocol') === '1') {
        const run = runId ? await storyRuns.getRun(runId) : null;
        if (!clusterEdition.appliesTo(run) || !storyRuns.publicationClosed(run)) {
          sendJson(res, 409, {ok:false,message:'Данные для протокола доступны после закрытия входа 10 декабря.'}); return;
        }
        const attempts = currentOlympiadAttempts(await loadAttempts(), olympiad.id).filter(selected);
        const normalized = [];
        for (const attempt of attempts) {
          const current = await normalizeAndPersistIfChanged(olympiad, attempt);
          if (current.status === 'in_progress') {
            sendJson(res, 409, {ok:false,message:'Дождитесь завершения всех активных попыток.'}); return;
          }
          Object.defineProperty(current, '_storyRun', {value:run, configurable:true});
          if (!clusterEdition.eligible(current)) continue;
          const summary = summarizeAttempt(olympiad, current);
          normalized.push({participant:current.participant, summary, diploma:diplomaByScore(summary.totalFinalScore)});
        }
        normalized.sort((left, right) => right.summary.totalFinalScore - left.summary.totalFinalScore || left.participant.fullName.localeCompare(right.participant.fullName, 'ru'));
        protocol = createProtocolCsv(normalized);
      }
      const text=protocol ?? (kind==='csv'?createAttemptsCsv((await buildExportRows(olympiad)).filter(selected)):
        JSON.stringify(currentOlympiadAttempts(await loadAttempts(),olympiad.id).filter(selected).map(sanitizeAttemptForExport),null,2));
      res.writeHead(200,{'Content-Type':kind==='csv'?'text/csv; charset=utf-8':'application/json; charset=utf-8','Cache-Control':'private, no-store','Content-Disposition':`attachment; filename="results.${kind}"`,'X-Content-Type-Options':'nosniff'});res.end(text);return;
    }
    if (method === "POST" && pathname === "/api/admin/exports/csv") {
      const olympiadData = await ensureOlympiad();
      const fileName = `results_${Date.now()}.csv`;
      const filePath = saveExportFile(fileName, createAttemptsCsv(await buildExportRows(olympiadData)));
      sendJson(res, 200, { ok: true, data: { fileName, filePath } });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/exports/json") {
      const olympiadData = await ensureOlympiad();
      const fileName = `results_${Date.now()}.json`;
      const filePath = saveExportFile(
        fileName,
        JSON.stringify(
          currentOlympiadAttempts(await loadAttempts(), olympiadData.id).map(sanitizeAttemptForExport),
          null,
          2
        )
      );
      sendJson(res, 200, { ok: true, data: { fileName, filePath } });
      return;
    }

    if (method === "POST" && pathname === "/api/admin/disk/upload") {
      const olympiadData = await ensureOlympiad();
      const result = await uploadExportsToYandexDisk(olympiadData, settings);
      sendJson(res, 200, { ok: true, data: result });
      return;
    }
  }

  sendJson(res, 404, { ok: false, message: "Маршрут не найден." });
}

function createNodeServer() {
  return getHttp().createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    try {
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }

      serveStatic(req, res, url.pathname);
    } catch (error) {
      noteApiError(url.pathname, error);
      if (res.headersSent || res.destroyed) {
        return;
      }
      const statusCode = Number(error.statusCode || error.status || 500);
      sendJson(res, statusCode >= 400 && statusCode < 600 ? statusCode : 500, {
        ok: false,
        message: error.message || "Internal server error."
      });
    }
  });
}

if (require.main === module) {
  const server = createNodeServer();
  server.listen(PORT, HOST, () => {
    console.log(`Olympiad server started on http://${HOST}:${PORT}`);
  });
}

module.exports = {
  createNodeServer,
  handleApi,
  serveStatic,
  runtimeDiagnostics
};
