const state = {
  olympiad: null,
  participant: null,
  activeAttemptId: "",
  retakeOf: "",
  isStartingTour:false,
  draftSaving:false,
  draftSavePromise:null,
  draftSavedKey:"",
  draftTimer:null,
  attempt: null,
  localDrafts: {},
  questionController: null,
  timerInterval: null,
  syncInterval: null,
  timingSnapshot: null,
  syncingAfterTimeout: false,
  syncInFlight: false,
  pendingAnswerQueue: [],
  pendingFlushInFlight: false,
  pendingFlushPromise: null,
  pendingFlushRetryTimer: null,
  pendingQueueAttemptId: "",
  pendingIntegrityEvents: [],
  integrityFlushInFlight: false,
  integrityRetryTimer: null,
  integrityQueueAttemptId: "",
  integrityLimitReached: false,
  integrityDeliveryBlocked: false,
  attemptAccessTokens: {},
  pendingStartToken: null,
  isSubmittingAnswer: false,
  isSelectingDish: false,
  isFinishingAttempt: false,
  isStartingAttempt: false,
  deferredInstallPrompt: null,
  isOnline: navigator.onLine,
  transitionTimer: null,
  navDrawerOpen: false,
  examModeEnabled: false,
  examGuardActive: false,
  examGuardReason: "",
  examIncidents: 0,
  lastRestrictionNoticeAt: 0,
  blurGuardTimer: null
};

let dishSceneModulePromise = null;

function loadDishSceneModule() {
  if (!dishSceneModulePromise) {
    dishSceneModulePromise = import("/assets/runtime/dish-scene-3d.js?v=1.7.0-photo3");
  }
  return dishSceneModulePromise;
}

const elements = {
  navRibbon: document.getElementById("nav-ribbon"),
  navMenuToggle: document.getElementById("nav-menu-toggle"),
  navDrawer: document.getElementById("nav-drawer"),
  navBack: document.getElementById("nav-back"),
  navHome: document.getElementById("nav-home"),
  navRules: document.getElementById("nav-rules"),
  navRegister: document.getElementById("nav-register"),
  navAttempt: document.getElementById("nav-attempt"),
  navResult: document.getElementById("nav-result"),
  networkStatus: document.getElementById("network-status"),
  installApp: document.getElementById("install-app"),
  heroFormatBadge: document.getElementById("hero-format-badge"),
  heroSection: document.getElementById("hero-section"),
  heroActionRegister: document.getElementById("hero-action-register"),
  heroActionRules: document.getElementById("hero-action-rules"),
  heroLoadMessage: document.getElementById("hero-load-message"),
  heroRetry: document.getElementById("hero-retry"),
  rulesDetails: document.getElementById("rules-details"),
  heroTitle: document.getElementById("hero-title"),
  heroSubtitle: document.getElementById("hero-subtitle"),
  journeyMap: document.getElementById("journey-map"),
  journeyStatus: document.getElementById("journey-status"),
  journeyProgressLabel: document.getElementById("journey-progress-label"),
  journeyProgressHint: document.getElementById("journey-progress-hint"),
  journeyProgressFill: document.getElementById("journey-progress-fill"),
  installMessage: document.getElementById("install-message"),
  rulesList: document.getElementById("rules-list"),
  registrationForm: document.getElementById("registration-form"),
  registrationSubmit: document.getElementById("registration-submit"),
  fullName: document.getElementById("full-name"),
  institution: document.getElementById("institution"),
  specialty: document.getElementById("specialty"),
  groupName: document.getElementById("group-name"),
  mentorName: document.getElementById("mentor-name"),
  registrationMessage: document.getElementById("registration-message"),
  prestartMessage: document.getElementById("prestart-message"),
  startConsent: document.getElementById("start-consent"),
  startConsentHint: document.getElementById("start-consent-hint"),
  startAttempt: document.getElementById("start-attempt"),
  prestartSection: document.getElementById("prestart-section"),
  attemptSection: document.getElementById("attempt-section"),
  briefingSection:document.getElementById('tour-briefing-section'),
  briefingTitle:document.getElementById('tour-briefing-title'),
  briefingMessage:document.getElementById('tour-briefing-message'),
  tourStart:document.getElementById('tour-start'),
  repeatAttempt:document.getElementById('repeat-attempt'),
  resultSection: document.getElementById("result-section"),
  participantName: document.getElementById("participant-name"),
  participantMeta: document.getElementById("participant-meta"),
  cockpitPaceCard: document.getElementById("cockpit-pace-card"),
  cockpitRouteCard: document.getElementById("cockpit-route-card"),
  cockpitAnswerCard: document.getElementById("cockpit-answer-card"),
  timerTotalBox: document.getElementById("timer-total-box"),
  timerTourBox: document.getElementById("timer-tour-box"),
  timerTotal: document.getElementById("timer-total"),
  timerTour: document.getElementById("timer-tour"),
  paceValue: document.getElementById("pace-value"),
  paceHint: document.getElementById("pace-hint"),
  routeRemainingValue: document.getElementById("route-remaining-value"),
  routeRemainingHint: document.getElementById("route-remaining-hint"),
  answerReadinessValue: document.getElementById("answer-readiness-value"),
  answerReadinessHint: document.getElementById("answer-readiness-hint"),
  progressGlobal: document.getElementById("progress-global"),
  progressTour: document.getElementById("progress-tour"),
  progressGlobalFill: document.getElementById("progress-global-fill"),
  progressTourFill: document.getElementById("progress-tour-fill"),
  participantModeBadge: document.getElementById("participant-mode-badge"),
  participantStageBadge: document.getElementById("participant-stage-badge"),
  participantExamBadge: document.getElementById("participant-exam-badge"),
  participantStabilityBadge: document.getElementById("participant-stability-badge"),
  questionTransitionBanner: document.getElementById("question-transition-banner"),
  tourCode: document.getElementById("tour-code"),
  tourTitle: document.getElementById("tour-title"),
  tourDescription: document.getElementById("tour-description"),
  tourLimit: document.getElementById("tour-limit"),
  questionCard: document.getElementById("question-card"),
  questionCase: document.getElementById("question-case"),
  questionPoints: document.getElementById("question-points"),
  questionPrompt: document.getElementById("question-prompt"),
  questionNote: document.getElementById("question-note"),
  questionBody: document.getElementById("question-body"),
  submitAnswer: document.getElementById("submit-answer"),
  finishAttempt: document.getElementById("finish-attempt"),
  attemptSaveStatus: document.getElementById("attempt-save-status"),
  attemptSyncMeta: document.getElementById("attempt-sync-meta"),
  attemptMessage: document.getElementById("attempt-message"),
  resultEyebrow: document.getElementById("result-eyebrow"),
  resultTitle: document.getElementById("result-title"),
  resultSubtitle: document.getElementById("result-subtitle"),
  resultAward: document.getElementById("result-award"),
  resultOverview: document.getElementById("result-overview"),
  resultNext: document.getElementById("result-next"),
  resultTours: document.getElementById("result-tours"),
  certificateSection: document.getElementById("certificate-section"),
  certificateOpen: document.getElementById("certificate-open"),
  diplomaOpen: document.getElementById("diploma-open"),
  appVersionLabel: document.getElementById("app-version-label"),
  examGuardOverlay: document.getElementById("exam-guard-overlay"),
  examGuardTitle: document.getElementById("exam-guard-title"),
  examGuardMessage: document.getElementById("exam-guard-message"),
  examIncidentsBadge: document.getElementById("exam-incidents-badge"),
  examGuardReturn: document.getElementById("exam-guard-return")
};

function setButtonAvailability(button, enabled, hint = "") {
  if (!button) {
    return;
  }

  button.disabled = !enabled;
  if (!enabled && hint) {
    button.title = hint;
  } else {
    button.removeAttribute("title");
  }
}

const teacherDemoBase = window.location.pathname === "/demo-teacher/" ? "/demo-teacher" : "";
const teacherDemoLink = Boolean(teacherDemoBase) || new URLSearchParams(window.location.search).get("demo") === "teacher";
function updateHeroAction() {
  if (!elements.heroActionRegister) return;
  if (!state.olympiad) {
    elements.heroActionRegister.disabled = true;
    elements.heroActionRegister.textContent = "Загрузка олимпиады…";
    return;
  }

  elements.heroActionRegister.disabled = false;
  if (state.attempt?.status === "in_progress") {
    elements.heroActionRegister.textContent = "Продолжить олимпиаду";
  } else if (state.attempt) {
    elements.heroActionRegister.textContent = "Посмотреть результат";
  } else if (state.olympiad.teacherDemo) {
    elements.heroActionRegister.disabled = elements.startAttempt.disabled;
    elements.heroActionRegister.textContent = state.isStartingAttempt ? "Открываем маршрут…" :
      state.activeAttemptId ? "Продолжить" : state.retakeOf ? "Пройти ещё раз" : "Начать";
  } else if (state.participant) {
    elements.heroActionRegister.textContent = state.olympiad.demonstration ? "Пройти пример олимпиады" : "К правилам и старту";
  } else {
    elements.heroActionRegister.textContent = "Зарегистрироваться";
  }
}

function isClusterEdition(story) {
  return story?.edition === 'cluster-2026-12-10';
}

function updateAdmissionBanner() {
  const banner=document.getElementById('admission-banner'),run=state.olympiad?.story;
  if(!banner)return;
  banner.hidden=!run;
  if(!run)return;
  const date=value=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'numeric',month:'long'}).format(new Date(value));
  const hour=value=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
  const endDate=date(run.entryEndsAt),startDate=date(run.entryStartsAt);
  document.getElementById('admission-title').textContent=run.admissionMode==='open'||run.admissionMode==='closed'?'Входом управляет организатор':run.entryMode==='anytime'?'Свободный вход':startDate===endDate?`${startDate} · ${hour(run.entryStartsAt)}–${hour(run.entryEndsAt)}`:`${startDate}, ${hour(run.entryStartsAt)} — ${endDate}, ${hour(run.entryEndsAt)}`;
  banner.dataset.open=String(run.entryOpen);
  const before=(Date.parse(run.serverTime)||Date.now())<Date.parse(run.entryStartsAt);
  document.getElementById('admission-status').textContent=run.publishedAt?'Итоги опубликованы':run.stopped||run.admissionMode==='closed'?'Организатор закрыл вход':run.entryOpen?'Можно начинать':before?'Старт ещё не открыт':'Приём завершён';
  document.getElementById('admission-description').textContent=state.olympiad.teacherDemo && run.entryOpen ? 'Можно начать без регистрации и проходить в своём темпе.' : run.entryOpen?(run.admissionMode==='open'?'Организатор открыл олимпиаду. Каждому — минута на каждое задание, между турами — пауза.':'Начните в пределах времени входа. Каждому — минута на каждое задание, между турами — пауза.'):run.publishedAt?'Участники могут вернуться к своим результатам.':run.stopped||run.admissionMode==='closed'?'Начатые попытки продолжаются. Новые старты возобновляет организатор.':before?'Время московское. До открытия изучите рекомендации и правила.':'Приём новых участников завершён. Начатые попытки продолжаются в пределах своего личного времени.';
  if (isClusterEdition(run) && run.entryOpen) {
    document.getElementById('admission-description').textContent = 'Время московское. После старта у вас 18 минут 45 секунд. На каждое задание действует свой лимит.';
  }
}

function refreshNavigationState() {
  const attemptActive = Boolean(state.attempt && state.attempt.status === "in_progress");
  const resultVisible =
    Boolean(state.attempt) && !elements.resultSection.classList.contains("hidden");
  const prestartVisible = !elements.prestartSection.classList.contains("hidden");

  setButtonAvailability(elements.navRules, prestartVisible);

  setButtonAvailability(
    elements.navRegister,
    Boolean(state.olympiad) && !attemptActive && !resultVisible,
    "Регистрация доступна после загрузки олимпиады и до начала попытки."
  );
  setButtonAvailability(
    elements.navAttempt,
    attemptActive,
    "Текущий тур появится после запуска попытки."
  );
  setButtonAvailability(
    elements.navResult,
    Boolean(state.attempt && state.attempt.status !== "in_progress"),
    "Результат станет доступен после завершения попытки."
  );
  updateStartAvailability();
  updateHeroAction();
}

function refreshAttemptControls() {
  const attemptInProgress = Boolean(state.attempt && state.attempt.status === "in_progress");
  const hasActiveQuestion = Boolean(
    attemptInProgress && state.attempt.currentQuestion && state.questionController
  );
  const hasCurrentAnswer = hasActiveQuestion
    ? hasMeaningfulAnswer(state.questionController.getAnswer?.())
    : false;
  const isComplete = state.questionController?.isComplete?.() ?? hasCurrentAnswer;
  const hasQueuedAnswers = hasPendingAnswers();
  const isBusy = state.isSubmittingAnswer || state.isSelectingDish || state.isFinishingAttempt || state.pendingFlushInFlight;
  const isBlockedByGuard = attemptInProgress && state.examGuardActive;
  const interactionLocked = isBusy || isBlockedByGuard;
  const dishServiceOpen = window.T5DishService?.isBlocking() === true;
  window.RestaurantLayout?.setLocked(interactionLocked);
  window.OlympiadStory?.updateState({locked:interactionLocked,blocked:isBlockedByGuard,busy:isBusy,confirmedCount:state.attempt?.progress?.answeredCount});
  window.T5DishService?.setLocked(interactionLocked);

  if (elements.questionBody) {
    // T3 keeps the shared retry button inside its form, outside input-only locks.
    // A dialog remains in the shared form during dish confirmation; its own
    // controls are locked without making the modal subtree inert.
    elements.questionBody.inert = dishServiceOpen || (interactionLocked && !state.isSelectingDish) || (hasQueuedAnswers && !["dish_detective", "final_kitchen"].includes(state.attempt?.currentQuestion?.type) && state.attempt?.currentQuestion?.interactionMode !== "guest_order");
    elements.questionBody.setAttribute("aria-busy", isBusy ? "true" : "false");
  }
  state.questionController?.setLocked?.(dishServiceOpen || interactionLocked || hasQueuedAnswers);

  elements.submitAnswer.disabled =
    !hasActiveQuestion || !hasCurrentAnswer || !isComplete || interactionLocked || dishServiceOpen;
  elements.finishAttempt.disabled = !attemptInProgress || interactionLocked || dishServiceOpen;

  if (state.isSubmittingAnswer) {
    elements.submitAnswer.textContent = "Сохранение ответа...";
    elements.finishAttempt.textContent = "Завершить досрочно";
    return;
  }

  if (state.isFinishingAttempt) {
    elements.finishAttempt.textContent = "Завершаем попытку...";
    elements.submitAnswer.textContent = "Ответить и далее";
    return;
  }

  if (state.pendingFlushInFlight) {
    elements.submitAnswer.textContent = "Сохраняем очередь...";
    elements.finishAttempt.textContent = "Дождитесь сохранения";
    return;
  }

  if (isBlockedByGuard) {
    elements.submitAnswer.textContent = "Вернитесь в режим";
    elements.finishAttempt.textContent = "Вернитесь в режим";
    return;
  }

  if (hasQueuedAnswers) {
    elements.submitAnswer.textContent = "Повторить сохранение ответа";
    elements.finishAttempt.textContent = "Завершить досрочно";
    return;
  }

  elements.finishAttempt.textContent = "Завершить досрочно";

  if (!attemptInProgress) {
    elements.submitAnswer.textContent = "Ответить и далее";
    return;
  }

  elements.submitAnswer.textContent =
    state.attempt.currentQuestion?.type === "final_kitchen"
      ? "Подать"
      : state.attempt.currentQuestion?.interactionMode === "guest_order"
      ? "Подтвердить заказ"
      : state.attempt.currentQuestion?.type === "dish_detective"
      ? "Подтвердить ответ"
      : state.attempt.currentQuestion?.interactionMode === "country_match"
      ? "Подтвердить и далее"
      : state.attempt.progress.currentQuestionIndex >= state.attempt.progress.totalQuestions
      ? "Ответить и завершить"
      : "Ответить и далее";
}

function scrollToSection(section) {
  if (!section || section.classList.contains("hidden")) {
    return;
  }
  if (section === elements.heroSection) {
    window.scrollTo({ top: 0, behavior: "smooth" });
    closeNavDrawer();
    return;
  }
  section.scrollIntoView({ behavior: "smooth", block: "start" });
  closeNavDrawer();
}

function revealRules() {
  if (elements.rulesDetails) elements.rulesDetails.open = true;
  scrollToSection(elements.rulesDetails || elements.prestartSection);
}

function goBackOrHome() {
  if (state.attempt) {
    scrollToSection(elements.heroSection);
    return;
  }

  if (window.history.length > 1) {
    window.history.back();
    return;
  }
  window.location.href = "/";
}

function formatDateTime(value) {
  if (!value) {
    return "—";
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("ru-RU", {
    hour12: false,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function setAttemptSaveStatus(message, type = "idle") {
  if (!elements.attemptSaveStatus) {
    return;
  }

  // In T4 a success badge refers to earlier server records, not to the new
  // unconfirmed selection currently sitting on the tray.
  elements.attemptSaveStatus.textContent = (state.attempt?.currentQuestion?.interactionMode === "guest_order" || state.attempt?.currentQuestion?.type === "final_kitchen") && type === "success" && !message.startsWith('Выбор сохранён')
    ? "Предыдущие ответы сохранены" : message;
  elements.attemptSaveStatus.className = `sync-badge ${type}`;
  setParticipantShellState();
  updateExamCockpit();
}

function setAttemptSyncMeta(message, { routine = false } = {}) {
  if (!elements.attemptSyncMeta) {
    return;
  }

  elements.attemptSyncMeta.textContent = message;
  elements.attemptSyncMeta.dataset.routine = String(routine);
  updateExamCockpit();
}

function setShellBadge(element, text, tone = "neutral") {
  if (!element) {
    return;
  }

  element.textContent = text;
  element.className = `system-pill ${tone}`;
}

function isAttemptInProgress() {
  return Boolean(state.attempt && state.attempt.status === "in_progress");
}

function supportsOlympiadFullscreen() {
  return typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled !== false;
}

function isMobileExamBrowser() {
  return window.OlympiadDevice?.isMobile(navigator) === true;
}

function supportsOlympiadProtectedMode() {
  return Boolean(state.olympiad?.teacherDemo) || isMobileExamBrowser() || supportsOlympiadFullscreen();
}

function unsupportedOlympiadBrowserMessage() {
  return "В этом браузере недоступен полноэкранный режим, обязательный для олимпиады. Используйте Chrome или Edge на компьютере либо другое устройство с поддержкой полноэкранного режима.";
}

function updateExamGuardUi() {
  if (elements.examIncidentsBadge) {
    elements.examIncidentsBadge.textContent = `Зафиксировано событий: ${state.examIncidents}`;
  }

  if (elements.examGuardMessage) {
    elements.examGuardMessage.textContent =
      state.examGuardReason ||
      "Вернитесь в активное окно олимпиады и восстановите полноэкранный режим, чтобы продолжить.";
  }

  if (elements.examGuardOverlay) {
    elements.examGuardOverlay.classList.toggle("hidden", !state.examGuardActive);
  }

  if (elements.examGuardReturn) {
    const supported = supportsOlympiadProtectedMode();
    elements.examGuardReturn.disabled = !supported;
    elements.examGuardReturn.textContent = supported ? "Вернуться к олимпиаде" : "Полноэкранный режим недоступен";
  }

  document.body.classList.toggle("exam-mode-active", isAttemptInProgress());
}

function announceRestriction(message, tone = "warning") {
  const now = Date.now();
  if (now - state.lastRestrictionNoticeAt < 1400) {
    return;
  }
  state.lastRestrictionNoticeAt = now;
  setAttemptSaveStatus(message, tone);
  showMessage(elements.attemptMessage, message, tone);
}

function activateExamGuard(reason, eventType = "window_blur") {
  if (!isAttemptInProgress()) {
    return;
  }

  const nextReason = reason || "Олимпиада временно поставлена на контроль.";
  const isNewEvent = !state.examGuardActive || state.examGuardReason !== nextReason;
  const isIncident = ["tab_hidden", "window_blur", "fullscreen_exit", "page_hidden", "capture_shortcut", "clipboard_paste"].includes(
    eventType
  );
  if (isNewEvent && isIncident) {
    state.examIncidents += 1;
  }

  state.examGuardActive = true;
  state.examGuardReason = nextReason;
  updateExamGuardUi();
  refreshAttemptControls();
  setAttemptSaveStatus("Защищённый режим олимпиады приостановлен", "warning");
  setAttemptSyncMeta("Вернитесь в активное окно олимпиады и восстановите полноэкранный режим.");
  showMessage(elements.attemptMessage, nextReason, "warning");
  updateExamCockpit();
  if (isNewEvent) {
    queueIntegrityEvent(eventType, nextReason);
  }
}

function releaseExamGuard(message = "") {
  const wasActive = state.examGuardActive;
  const previousReason = state.examGuardReason;
  state.examGuardActive = false;
  state.examGuardReason = "";
  updateExamGuardUi();
  refreshAttemptControls();
  if (wasActive && (state.attempt?.currentQuestion?.type === "final_kitchen" || elements.attemptMessage.textContent === previousReason)) {
    hideMessage(elements.attemptMessage);
  }
  if (message) {
    setAttemptSaveStatus(message, "success");
    setAttemptSyncMeta(`Контроль восстановлен: ${formatDateTime(new Date())}`, { routine: true });
  }
  updateExamCockpit();
  if (wasActive) {
    queueIntegrityEvent("guard_restored", previousReason || message);
  }
}

async function tryLockExamKeyboard() {
  if (!navigator.keyboard || typeof navigator.keyboard.lock !== "function") {
    return;
  }

  try {
    await navigator.keyboard.lock();
  } catch (error) {
    // Browser may refuse keyboard lock outside a user gesture. This is best-effort only.
  }
}

function isCompactNavigation() {
  return window.matchMedia("(max-width: 760px)").matches;
}

function setNavDrawerOpen(open) {
  state.navDrawerOpen = Boolean(open && isCompactNavigation());
  if (elements.navRibbon) {
    elements.navRibbon.classList.toggle("is-open", state.navDrawerOpen);
  }
  if (elements.navMenuToggle) {
    elements.navMenuToggle.setAttribute("aria-expanded", state.navDrawerOpen ? "true" : "false");
    elements.navMenuToggle.textContent = state.navDrawerOpen ? "Закрыть меню" : "Меню";
  }
}

function closeNavDrawer() {
  setNavDrawerOpen(false);
}

function updateStartAvailability() {
  if (!elements.startAttempt) {
    return;
  }

  const blockedByCompletion = elements.startAttempt.dataset.lockReason === "completed";
  const hasParticipant = Boolean(state.participant);
  const consentGranted = state.olympiad?.teacherDemo || !elements.startConsent || elements.startConsent.checked;
  const browserSupported = supportsOlympiadProtectedMode();
  const entryBlocked = state.olympiad?.storyEnabled && !state.olympiad?.story?.entryOpen && !state.activeAttemptId;

  elements.startAttempt.disabled = blockedByCompletion || entryBlocked || !hasParticipant || !consentGranted || state.isStartingAttempt || !browserSupported;

  if (!elements.startConsentHint) {
    return;
  }

  if (blockedByCompletion) {
    elements.startConsentHint.textContent = "Повторный старт недоступен.";
  } else if (!browserSupported) {
    elements.startConsentHint.textContent = `${unsupportedOlympiadBrowserMessage()} ${state.activeAttemptId ? "Если попытка уже начата, обратитесь к организатору." : "Попытка не запущена."}`;
  } else if (!hasParticipant) {
    elements.startConsentHint.textContent = "Сначала сохраните данные участника.";
  } else if (!consentGranted) {
    elements.startConsentHint.textContent = "Подтвердите готовность к старту.";
  } else if (state.isStartingAttempt) {
    elements.startConsentHint.textContent = "Открываем вашу попытку…";
  } else if (entryBlocked) {
    elements.startConsentHint.textContent = "Новые старты сейчас закрыты организатором.";
  } else {
    elements.startConsentHint.textContent = "Можно начинать.";
  }
}

function unlockExamKeyboard() {
  if (!navigator.keyboard || typeof navigator.keyboard.unlock !== "function") {
    return;
  }

  try {
    navigator.keyboard.unlock();
  } catch (error) {
    // Ignore unlock failures; the browser will release the lock when fullscreen ends.
  }
}

async function requestExamFullscreen(options = {}) {
  if (state.olympiad?.teacherDemo) return true;
  if (isMobileExamBrowser()) return document.visibilityState === "visible";
  if (document.fullscreenElement) {
    await tryLockExamKeyboard();
    return true;
  }

  if (!supportsOlympiadFullscreen()) {
    return false;
  }

  try {
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await tryLockExamKeyboard();
    return true;
  } catch (error) {
    if (!options.silent) {
      activateExamGuard(
        "Включите полноэкранный режим, чтобы продолжить олимпиаду.",
        "fullscreen_required"
      );
    }
    return false;
  }
}

async function restoreExamMode() {
  if (!isAttemptInProgress()) {
    return true;
  }

  if (!supportsOlympiadProtectedMode()) {
    activateExamGuard(`${unsupportedOlympiadBrowserMessage()} Если попытка уже начата, обратитесь к организатору.`, "fullscreen_required");
    return false;
  }

  const fullscreenReady = await requestExamFullscreen({ silent: true });
  const focusReady = document.visibilityState === "visible" && (isMobileExamBrowser() || document.hasFocus());

  if (fullscreenReady && focusReady) {
    releaseExamGuard("Контроль восстановлен. Можно продолжать.");
    return true;
  }

  activateExamGuard(
    !focusReady
      ? "Вернитесь в активное окно олимпиады, чтобы продолжить."
      : "Восстановите полноэкранный режим, чтобы продолжить.",
    !focusReady ? "window_blur" : "fullscreen_exit"
  );
  return false;
}

function handleProtectedClipboard(event) {
  if (!isAttemptInProgress()) {
    return;
  }

  event.preventDefault();
  announceRestriction("Копирование и вырезание текста во время олимпиады отключены.");
}

function handleProtectedPaste(event) {
  if (!isAttemptInProgress()) return;
  event.preventDefault();
  state.examIncidents += 1;
  updateExamGuardUi();
  queueIntegrityEvent("clipboard_paste", "Попытка вставить содержимое буфера обмена.");
  announceRestriction("Вставка из буфера обмена во время олимпиады отключена.");
}

function handleProtectedSelection(event) {
  if (!isAttemptInProgress()) {
    return;
  }

  event.preventDefault();
}

function handleProtectedContextMenu(event) {
  if (!isAttemptInProgress()) {
    return;
  }

  event.preventDefault();
  announceRestriction("Контекстное меню во время олимпиады отключено.");
}

function handleProtectedDragStart(event) {
  if (!isAttemptInProgress()) {
    return;
  }

  const dragNode = event.target && event.target.closest && event.target.closest(".drag-chip");
  if (dragNode) {
    return;
  }

  const countryDish = event.target?.closest?.(".t2-match .t2-dish");
  if (countryDish && elements.questionBody.contains(countryDish)) return;
  const guestDish = event.target?.closest?.(".t4-order .t4-menu-select");
  if (guestDish && elements.questionBody.contains(guestDish) && state.attempt?.currentQuestion?.interactionMode === "guest_order") return;
  const kitchenComponent = event.target?.closest?.(".t5-kitchen .t5-component, .t5-photo-kitchen .t5-photo-card");
  if (kitchenComponent && elements.questionBody.contains(kitchenComponent) && state.attempt?.currentQuestion?.type === "final_kitchen") return;

  event.preventDefault();
}

function handleProtectedKeydown(event) {
  if (!isAttemptInProgress()) {
    return;
  }

  const key = String(event.key || "").toLowerCase();
  if (key === "printscreen") {
    event.preventDefault();
    state.examIncidents += 1;
    updateExamGuardUi();
    queueIntegrityEvent("capture_shortcut", "Нажата клавиша Print Screen; создание снимка браузером не подтверждается.");
    announceRestriction("Нажатие Print Screen записано в журнал контроля.");
    return;
  }
  const withCtrl = event.ctrlKey || event.metaKey;
  const blockedCtrlKeys = new Set(["a", "c", "f", "j", "l", "n", "p", "r", "s", "t", "u", "w", "x"]);
  const blockedFunctionKeys = new Set(["f5", "f6", "f11", "f12"]);

  if (
    blockedFunctionKeys.has(key) ||
    (withCtrl && blockedCtrlKeys.has(key)) ||
    (withCtrl && event.shiftKey && ["c", "i", "j", "n"].includes(key))
  ) {
    event.preventDefault();
    event.stopPropagation();
    announceRestriction("Часть браузерных горячих клавиш временно отключена.");
  }
}

function handleExamVisibilityChange() {
  if (!isAttemptInProgress()) {
    return;
  }

  if (document.visibilityState !== "visible") {
    activateExamGuard(
      "Окно олимпиады покинуло активную вкладку. Вернитесь в неё, чтобы продолжить.",
      "tab_hidden"
    );
    return;
  }

  if (state.examGuardActive && (isMobileExamBrowser() || document.fullscreenElement)) {
    restoreExamMode();
  }
}

function handleExamWindowBlur() {
  // Mobile keyboard/native controls can blur a still-visible page. Switching
  // apps or tabs is handled by visibilitychange and pagehide on these devices.
  if (isMobileExamBrowser()) return;
  if (!isAttemptInProgress()) {
    return;
  }

  clearTimeout(state.blurGuardTimer);
  state.blurGuardTimer = setTimeout(() => {
    if (isAttemptInProgress() && !document.hasFocus()) {
      activateExamGuard(
        "Окно олимпиады потеряло фокус. Вернитесь к прохождению, чтобы продолжить.",
        "window_blur"
      );
    }
  }, 160);
}

function handleExamWindowFocus() {
  clearTimeout(state.blurGuardTimer);
  if (isAttemptInProgress() && state.examGuardActive && (isMobileExamBrowser() || document.fullscreenElement)) {
    restoreExamMode();
  }
}

function handleExamFullscreenChange() {
  if (isMobileExamBrowser()) return;
  if (!isAttemptInProgress()) {
    return;
  }

  if (!document.fullscreenElement) {
    activateExamGuard(
      "Полноэкранный режим выключен. Включите его снова, чтобы продолжить.",
      "fullscreen_exit"
    );
    return;
  }

  if (state.examGuardActive) {
    restoreExamMode();
  }
}

function handleExamBeforeUnload(event) {
  if (!isAttemptInProgress()) {
    return;
  }

  event.preventDefault();
  event.returnValue = "";
}

function handleExamPageHide() {
  if (!isAttemptInProgress()) {
    return;
  }
  queueIntegrityEvent("page_hidden", "Страница олимпиады была скрыта или закрыта.");
  flushIntegrityEvents();
}

function enableExamMode() {
  if (state.attempt?.teacherDemo || state.attempt?.tourBriefing) return;
  if (state.examModeEnabled) {
    updateExamGuardUi();
    return;
  }

  state.examModeEnabled = true;
  updateExamGuardUi();
  document.addEventListener("copy", handleProtectedClipboard, true);
  document.addEventListener("cut", handleProtectedClipboard, true);
  document.addEventListener("paste", handleProtectedPaste, true);
  document.addEventListener("contextmenu", handleProtectedContextMenu, true);
  document.addEventListener("selectstart", handleProtectedSelection, true);
  document.addEventListener("dragstart", handleProtectedDragStart, true);
  document.addEventListener("keydown", handleProtectedKeydown, true);
  document.addEventListener("visibilitychange", handleExamVisibilityChange, true);
  document.addEventListener("fullscreenchange", handleExamFullscreenChange, true);
  window.addEventListener("blur", handleExamWindowBlur, true);
  window.addEventListener("focus", handleExamWindowFocus, true);
  window.addEventListener("beforeunload", handleExamBeforeUnload, true);
  window.addEventListener("pagehide", handleExamPageHide, true);
  requestExamFullscreen({ silent: true }).then((ok) => {
    if (!ok) {
      activateExamGuard(
        supportsOlympiadFullscreen()
          ? "Включите полноэкранный режим, чтобы продолжить олимпиаду."
          : `${unsupportedOlympiadBrowserMessage()} Если попытка уже начата, обратитесь к организатору.`,
        "fullscreen_required"
      );
    }
  });
}

function disableExamMode() {
  if (!state.examModeEnabled) {
    updateExamGuardUi();
    return;
  }

  state.examModeEnabled = false;
  state.examGuardActive = false;
  state.examGuardReason = "";
  clearTimeout(state.blurGuardTimer);
  document.removeEventListener("copy", handleProtectedClipboard, true);
  document.removeEventListener("cut", handleProtectedClipboard, true);
  document.removeEventListener("paste", handleProtectedPaste, true);
  document.removeEventListener("contextmenu", handleProtectedContextMenu, true);
  document.removeEventListener("selectstart", handleProtectedSelection, true);
  document.removeEventListener("dragstart", handleProtectedDragStart, true);
  document.removeEventListener("keydown", handleProtectedKeydown, true);
  document.removeEventListener("visibilitychange", handleExamVisibilityChange, true);
  document.removeEventListener("fullscreenchange", handleExamFullscreenChange, true);
  window.removeEventListener("blur", handleExamWindowBlur, true);
  window.removeEventListener("focus", handleExamWindowFocus, true);
  window.removeEventListener("beforeunload", handleExamBeforeUnload, true);
  window.removeEventListener("pagehide", handleExamPageHide, true);
  unlockExamKeyboard();
  if (document.fullscreenElement && typeof document.exitFullscreen === "function") {
    document.exitFullscreen().catch(() => {});
  }
  updateExamGuardUi();
}

function setParticipantShellState() {
  const attempt = state.attempt;
  const hasAttempt = Boolean(attempt);
  const attemptInProgress = Boolean(hasAttempt && attempt.status === "in_progress");
  const questionIndex = attempt && attempt.progress ? attempt.progress.currentQuestionIndex : 0;
  const totalQuestions = attempt && attempt.progress ? attempt.progress.totalQuestions : 0;

  if (!hasAttempt) {
    setShellBadge(elements.participantModeBadge, "Подготовка", "neutral");
    setShellBadge(elements.participantStageBadge, "Ожидание старта", "neutral");
    setShellBadge(elements.participantExamBadge, "Защищённый режим: ожидание", "neutral");
    setShellBadge(elements.participantStabilityBadge, "Сохранение готово", "neutral");
    updateExamGuardUi();
    return;
  }

  setShellBadge(
    elements.participantModeBadge,
    attemptInProgress ? "Прохождение" : "Результат",
    attemptInProgress ? "active" : "ready"
  );

  if (attemptInProgress && attempt.currentTour) {
    setShellBadge(
      elements.participantStageBadge,
      `Сейчас: ${attempt.currentTour.code} • ${attempt.progress.tourQuestionIndex}/${attempt.progress.tourQuestionCount}`,
      "active"
    );
  } else {
    setShellBadge(elements.participantStageBadge, "Сейчас: маршрут завершён", "ready");
  }

  if (!attemptInProgress) {
    setShellBadge(elements.participantExamBadge, "Защищённый режим завершён", "ready");
  } else if (state.examGuardActive) {
    setShellBadge(
      elements.participantExamBadge,
      `Защищённый режим: контроль (${state.examIncidents})`,
      "warning"
    );
  } else {
    setShellBadge(
      elements.participantExamBadge,
      `Защищённый режим: активен (${state.examIncidents})`,
      "ready"
    );
  }

  if (!state.isOnline) {
    setShellBadge(elements.participantStabilityBadge, "Связь нестабильна", "warning");
    updateExamGuardUi();
    return;
  }

  if (state.isSubmittingAnswer || state.isFinishingAttempt || state.syncInFlight) {
    setShellBadge(elements.participantStabilityBadge, "Идёт сохранение", "active");
    updateExamGuardUi();
    return;
  }

  if (attemptInProgress || totalQuestions > 0 || questionIndex > 0) {
    setShellBadge(elements.participantStabilityBadge, "Данные сохранены", "ready");
    updateExamGuardUi();
    return;
  }

  setShellBadge(elements.participantStabilityBadge, "Сохранение готово", "neutral");
  updateExamGuardUi();
}

function getJourneyProgressModel() {
  if (!state.participant) {
    return {
      percent: 0,
      label: "Готовность: 0%",
      hint: "Сохраните данные участника."
    };
  }

  if (!state.attempt) {
    return {
      percent: 12,
      label: "Готовность: 12%",
      hint: "Регистрация завершена."
    };
  }

  if (state.attempt.status !== "in_progress") {
    const answeredCount = Math.max(0, Number(state.attempt.progress?.answeredCount) || 0);
    const totalQuestions = Math.max(0, Number(state.attempt.progress?.totalQuestions) || 0);
    return {
      percent: totalQuestions ? Math.round((answeredCount / totalQuestions) * 100) : 0,
      label: `Выполнено: ${answeredCount} из ${totalQuestions}`,
      hint: "Попытка завершена, результат сохранён."
    };
  }

  const totalQuestions = Math.max(1, state.attempt.progress.totalQuestions || 1);
  const completedQuestions = Math.max(0, (state.attempt.progress.currentQuestionIndex || 1) - 1);
  const percent = Math.min(96, Math.round(12 + (completedQuestions / totalQuestions) * 84));

  return {
    percent,
    label: `Готовность: ${percent}%`,
    hint: `${state.attempt.currentTour.code} • ${state.attempt.progress.tourQuestionIndex}/${state.attempt.progress.tourQuestionCount}`
  };
}

function updateJourneyProgress() {
  if (!elements.journeyProgressLabel || !elements.journeyProgressHint || !elements.journeyProgressFill) {
    return;
  }

  const progress = getJourneyProgressModel();
  elements.journeyProgressLabel.textContent = progress.label;
  elements.journeyProgressHint.textContent = progress.hint;
  elements.journeyProgressFill.style.width = `${progress.percent}%`;
}

function hasMeaningfulAnswer(answer) {
  if (!answer) {
    return false;
  }

  if (typeof answer.text === "string" && answer.text.trim()) return true;

  if (typeof answer.selectedOptionId === "string" && answer.selectedOptionId.trim()) {
    return true;
  }

  if (Array.isArray(answer.sequence) && answer.sequence.some(Boolean)) {
    return true;
  }

  if (answer.buckets && typeof answer.buckets === "object") {
    return Object.keys(answer.buckets).length > 0;
  }

  if (
    Array.isArray(answer.selectedIngredientIds) &&
    answer.selectedIngredientIds.length > 0
  ) {
    return true;
  }

  return false;
}

function updateAnswerUi() {
  captureCurrentDraft();
  scheduleDraftSave();
  refreshAttemptControls();
  updateExamCockpit();
}

function toneTimerBox(node, remainingMs) {
  if (!node) {
    return;
  }

  node.classList.remove("warning", "critical");
  if (remainingMs <= 120000) {
    node.classList.add("critical");
    return;
  }
  if (remainingMs <= 300000) {
    node.classList.add("warning");
  }
}

function setCockpitTone(node, tone = "neutral") {
  if (!node) {
    return;
  }
  node.classList.remove("neutral", "active", "warning");
  node.classList.add(tone);
}

function updateExamCockpit() {
  if (!elements.paceValue || !elements.routeRemainingValue || !elements.answerReadinessValue) {
    return;
  }

  const attempt = state.attempt;
  if (!attempt) {
    setCockpitTone(elements.cockpitPaceCard, "neutral");
    setCockpitTone(elements.cockpitRouteCard, "neutral");
    setCockpitTone(elements.cockpitAnswerCard, "neutral");
    elements.paceValue.textContent = "—";
    elements.paceHint.textContent = "После старта появится рекомендуемый темп на вопрос.";
    elements.routeRemainingValue.textContent = "—";
    elements.routeRemainingHint.textContent = "Система покажет, сколько вопросов осталось до финиша.";
    elements.answerReadinessValue.textContent = "Ожидание";
    elements.answerReadinessHint.textContent = "После выбора ответа здесь появится подсказка.";
    toneTimerBox(elements.timerTotalBox, Number.MAX_SAFE_INTEGER);
    toneTimerBox(elements.timerTourBox, Number.MAX_SAFE_INTEGER);
    return;
  }

  const totalQuestions = Math.max(1, attempt.progress?.totalQuestions || 1);
  const answeredQuestions = Math.max(0, (attempt.progress?.currentQuestionIndex || 1) - 1);
  const remainingQuestions = Math.max(0, totalQuestions - answeredQuestions);
  const totalRemainingMs = Math.max(0, state.timingSnapshot?.totalRemainingMs || 0);
  const tourRemainingMs = Math.max(0, state.timingSnapshot?.tourRemainingMs || 0);
  const recommendedPerQuestion = remainingQuestions
    ? Math.max(15, Math.round(totalRemainingMs / remainingQuestions / 1000))
    : 0;

  elements.paceValue.textContent = recommendedPerQuestion ? `${recommendedPerQuestion} сек/вопрос` : "Финиш";
  setCockpitTone(
    elements.cockpitPaceCard,
    recommendedPerQuestion > 75 ? "warning" : recommendedPerQuestion ? "active" : "neutral"
  );
  elements.paceHint.textContent = recommendedPerQuestion
    ? `Чтобы уложиться в лимит, держите темп около ${recommendedPerQuestion} сек. на оставшийся вопрос.`
    : "Маршрут завершён, темп больше не рассчитывается.";

  elements.routeRemainingValue.textContent = remainingQuestions ? `${remainingQuestions} вопросов` : "Финиш";
  setCockpitTone(
    elements.cockpitRouteCard,
    remainingQuestions > 0 ? "active" : "neutral"
  );
  elements.routeRemainingHint.textContent = remainingQuestions
    ? `Сейчас активен ${attempt.currentTour?.code || "T?"}. До завершения маршрута осталось ${remainingQuestions} вопросов.`
    : "Все туры закрыты, результат сохранён.";

  const currentAnswer = state.questionController?.getAnswer?.() || null;
  const savedAnswer =
    attempt.currentQuestion?.savedAnswer ||
    queuedAnswerForQuestion(attempt.currentQuestion?.id) ||
    state.localDrafts[attempt.currentQuestion?.id] ||
    null;

  if (state.isSubmittingAnswer || state.isFinishingAttempt) {
    setCockpitTone(elements.cockpitAnswerCard, "active");
    elements.answerReadinessValue.textContent = "Отправляем";
    elements.answerReadinessHint.textContent = "Подождите, ответ уже уходит в облако.";
  } else if (hasMeaningfulAnswer(currentAnswer)) {
    setCockpitTone(elements.cockpitAnswerCard, "active");
    elements.answerReadinessValue.textContent = "Готов к отправке";
    elements.answerReadinessHint.textContent = "Ответ выбран. Можно нажимать «Ответить и далее».";
  } else if (hasMeaningfulAnswer(savedAnswer)) {
    setCockpitTone(elements.cockpitAnswerCard, "warning");
    elements.answerReadinessValue.textContent = "Черновик найден";
    elements.answerReadinessHint.textContent = "По этому вопросу уже есть сохранённый черновой ответ.";
  } else {
    setCockpitTone(elements.cockpitAnswerCard, "neutral");
    elements.answerReadinessValue.textContent = "Ожидание";
    elements.answerReadinessHint.textContent = "Выберите вариант или заполните интерактивный блок.";
  }

  toneTimerBox(elements.timerTotalBox, totalRemainingMs || Number.MAX_SAFE_INTEGER);
  toneTimerBox(elements.timerTourBox, tourRemainingMs || Number.MAX_SAFE_INTEGER);
}

function formatDurationLabel(durationMs) {
  const totalMinutes = Math.max(0, Math.round((Number(durationMs) || 0) / 60000));
  if (!totalMinutes) {
    return "менее 1 минуты";
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours && minutes) {
    return `${hours} ч ${minutes} мин`;
  }

  if (hours) {
    return `${hours} ч`;
  }

  return `${minutes} мин`;
}

function renderResultOverview(summary, attempt, scoresVisible) {
  if (!elements.resultOverview) {
    return;
  }

  const answeredCount = Math.max(0, Number(attempt.progress?.answeredCount) || 0);
  const totalQuestions = Math.max(0, Number(attempt.progress?.totalQuestions) || 0);
  const metrics = [
    {
      label: "Баллы",
      value: scoresVisible ? `${summary.totalFinalScore} / ${summary.totalMaxScore}` : "скрыто",
      hint: scoresVisible
        ? "Баллы рассчитаны автоматически с учётом заданий без ответа."
        : "До публикации итогов организатор скрывает баллы от участника."
    },
    {
      label: "Статус",
      value: "Участие подтверждено",
      hint: scoresVisible
        ? "Сертификат участника доступен ниже. Дипломы победителей оформляются отдельно."
        : "Статус участия уже зафиксирован в облаке."
    },
    {
      label: "Время",
      value: formatDurationLabel(summary.totalDurationMs),
      hint: "Показано время этой попытки."
    },
    {
      label: "Задания",
      value: `${answeredCount} из ${totalQuestions}`,
      hint: answeredCount === totalQuestions
        ? "Ответы на все задания зафиксированы."
        : attempt.status === "expired"
          ? "Время истекло; оставшиеся задания без ответа."
          : "Работа завершена досрочно; оставшиеся задания без ответа."
    },
    {
      label: "Квитанция",
      value: attempt.id || "—",
      hint: "Сохраните этот номер: по нему организатор сможет найти попытку."
    }
  ];

  elements.resultOverview.innerHTML = "";
  metrics.forEach((metric) => {
    const card = document.createElement("article");
    card.className = "result-stat";
    const label = document.createElement("span");
    label.textContent = metric.label;
    const value = document.createElement("strong");
    value.textContent = metric.value;
    const hint = document.createElement("small");
    hint.textContent = metric.hint;
    card.append(label, value, hint);
    elements.resultOverview.appendChild(card);
  });
}

function renderResultNextSteps(scoresVisible) {
  if (!elements.resultNext) {
    return;
  }

  const nextSteps = scoresVisible
    ? [
        "Результат сохранён и доступен организатору.",
        "Сертификат участника можно распечатать или сохранить в PDF ниже.",
        "Дипломы победителей оформляются отдельно после решения организатора."
      ]
    : [
        "Попытка завершена, результат сохранён в облаке.",
        "Организатор увидит итоговый балл и статус в панели управления.",
        "Можно закрыть окно или дождаться объявления итогов."
      ];

  elements.resultNext.innerHTML = "";
  const heading = document.createElement("h3");
  heading.textContent = "Что дальше";
  const list = document.createElement("ul");
  nextSteps.forEach((step) => {
    const item = document.createElement("li");
    item.textContent = step;
    list.appendChild(item);
  });
  elements.resultNext.append(heading, list);
}

function showQuestionTransition(message) {
  if (!elements.questionTransitionBanner || !message) {
    return;
  }

  clearTimeout(state.transitionTimer);
  elements.questionTransitionBanner.textContent = message;
  elements.questionTransitionBanner.classList.remove("hidden", "show");
  void elements.questionTransitionBanner.offsetWidth;
  elements.questionTransitionBanner.classList.add("show");

  state.transitionTimer = setTimeout(() => {
    elements.questionTransitionBanner.classList.remove("show");
    elements.questionTransitionBanner.classList.add("hidden");
  }, 1700);
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function loadAppVersion() {
  if (!elements.appVersionLabel) {
    return;
  }

  try {
    const response = await fetch("/api/health");
    if (!response.ok) {
      return;
    }
    const payload = await response.json();
    if (payload?.appVersion) {
      elements.appVersionLabel.textContent = payload.appVersion;
    }
  } catch (error) {
    // Footer keeps the bundled fallback version if health is temporarily unavailable.
  }
}

function setInstallAvailability(visible, label = "Установить приложение") {
  if (!elements.installApp) {
    return;
  }

  elements.installApp.textContent = label;
  elements.installApp.classList.toggle("hidden", !visible);
}

function setNetworkStatus(isOnline = navigator.onLine) {
  if (!elements.networkStatus) {
    return;
  }

  state.isOnline = isOnline;
  elements.networkStatus.textContent = isOnline ? "Онлайн" : "Офлайн";
  elements.networkStatus.className = `network-badge ${isOnline ? "online" : "offline"}`;
  setParticipantShellState();
}

async function registerServiceWorker() {
  if (teacherDemoBase || !("serviceWorker" in navigator)) {
    return;
  }

  try {
    await navigator.serviceWorker.register("/sw.js?v=1.7.0");
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) {
      registration.update().catch(() => {});
    }
  } catch (error) {
    // PWA layer is optional; the olympiad keeps working without service worker support.
  }
}

function setupInstallPrompt() {
  if (!elements.installApp) {
    return;
  }

  setInstallAvailability(false);

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    setInstallAvailability(true);
    showMessage(
      elements.installMessage,
      "Олимпиаду можно установить как приложение на ноутбук или планшет.",
      "success"
    );
  });

  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    setInstallAvailability(false);
    showMessage(elements.installMessage, "Приложение установлено на устройство.", "success");
  });

  elements.installApp.addEventListener("click", async () => {
    if (!state.deferredInstallPrompt) {
      showMessage(
        elements.installMessage,
        "Если кнопка установки неактивна, используйте установку приложения через меню браузера.",
        "warning"
      );
      return;
    }

    state.deferredInstallPrompt.prompt();
    const choice = await state.deferredInstallPrompt.userChoice.catch(() => null);
    state.deferredInstallPrompt = null;
    setInstallAvailability(false);

    if (choice && choice.outcome === "accepted") {
      showMessage(elements.installMessage, "Приложение готово к использованию.", "success");
      return;
    }

    showMessage(elements.installMessage, "Установку можно повторить позже.", "warning");
  });
}

function formatApiError(error, fallback = "Ошибка запроса") {
  if (!error) {
    return fallback;
  }

  if (typeof error.message === "string" && error.message.trim()) {
    return error.message.trim();
  }

  return fallback;
}

function isRetriableError(error) {
  if (!error) {
    return false;
  }

  if (error.status === 0 || error.status === 408 || error.status === 429) {
    return true;
  }

  if (typeof error.status === "number" && error.status >= 500) {
    return true;
  }

  const message = formatApiError(error, "").toLowerCase();
  return (
    message.includes("network") ||
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("сервером") ||
    message.includes("временно") ||
    message.includes("подождите")
  );
}

async function requestWithRetry(task, options = {}) {
  const attempts = Math.max(1, Number(options.attempts) || 1);
  const pauseMs = Math.max(0, Number(options.pauseMs) || 1200);
  let lastError = null;

  for (let attemptIndex = 1; attemptIndex <= attempts; attemptIndex += 1) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      const shouldRetry = attemptIndex < attempts && isRetriableError(error);
      if (!shouldRetry) {
        break;
      }

      if (typeof options.onRetry === "function") {
        options.onRetry(error, attemptIndex + 1, attempts);
      }

      await delay(pauseMs);
    }
  }

  throw lastError || new Error("Не удалось выполнить запрос.");
}

async function api(path, options = {}) {
  if (teacherDemoLink && ["/api/public/olympiad", "/api/public/register", "/api/public/attempts/start"].includes(path)) {
    path += "?demo=teacher";
  }
  let response;
  const { attemptToken: explicitAttemptToken, ...fetchOptions } = options;
  const attemptIdMatch = String(path).match(/^\/api\/public\/attempts\/([^/]+)/);
  const attemptToken =
    explicitAttemptToken ||
    (attemptIdMatch ? loadAttemptAccessToken(decodeURIComponent(attemptIdMatch[1])) : "");
  const headers = {
    "Content-Type": "application/json",
    ...(fetchOptions.headers || {})
  };
  if (teacherDemoLink || state.olympiad?.demonstration) headers['X-Demo-Session'] = demoSessionId();
  if (attemptToken) {
    headers["X-Attempt-Token"] = attemptToken;
  }

  try {
    response = await fetch(path, {
      ...fetchOptions,
      headers
    });
  } catch (error) {
    const wrapped = new Error("Не удалось связаться с сервером.");
    wrapped.status = 0;
    throw wrapped;
  }

  let data = {};
  try {
    data = await response.json();
  } catch (error) {
    data = {};
  }

  if (!response.ok || data.ok === false) {
    const wrapped = new Error(
      data.message || data.errorMessage || `Ошибка запроса (${response.status})`
    );
    wrapped.status = response.status;
    throw wrapped;
  }

  return data.data;
}

function showMessage(element, message, type = "success") {
  element.textContent = message;
  element.className = `message ${type}`;
  if(element===elements.attemptMessage&&type==='error')window.OlympiadStory?.action(state.attempt?.currentQuestion?.id,'Подтверждение не получено. Проверьте сообщение и повторите сохранение.');
  if(element===elements.registrationMessage&&type==='success'&&state.participant)window.OlympiadStory?.phase('registered');
}

function hideMessage(element) {
  element.textContent = "";
  element.className = "message hidden";
}

function rememberDraft(questionId, answerPayload) {
  if (!questionId) {
    return;
  }
  state.localDrafts[questionId] = answerPayload;
  window.OlympiadStory?.draft(questionId,answerPayload);
  if (state.attempt?.story) {
    try { localStorage.setItem(`nko_story_draft_v2_${state.attempt.id}_${questionId}`, JSON.stringify(answerPayload)); } catch { /* The current page retains its draft. */ }
  }
}

function clearDraft(questionId) {
  if (!questionId) {
    return;
  }
  delete state.localDrafts[questionId];
  if (state.attempt?.story) { try { localStorage.removeItem(`nko_story_draft_v2_${state.attempt.id}_${questionId}`); } catch {} }
}

function cloneClientValue(value) {
  return globalThis.structuredClone
    ? globalThis.structuredClone(value)
    : JSON.parse(JSON.stringify(value));
}

function formatAnswerActionMessage(error) {
  if (error?.status === 401) {
    return "Доступ к попытке не подтверждён. Не закрывайте страницу и обратитесь к организатору для восстановления.";
  }
  if (error?.status === 409) {
    return "Состояние попытки изменилось. Проверьте текущий вопрос и нажмите «Ответить» ещё раз.";
  }
  if (error?.status === 400 || error?.status === 422) {
    return "Сохранённый черновик несовместим с текущим заданием. Выберите ответ заново.";
  }
  return formatApiError(error);
}

function attemptAccessTokenStorageKey(attemptId) {
  return attemptId ? `nko_attempt_access_${attemptId}` : "";
}

function createAttemptAccessToken() {
  if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  }
  throw new Error(
    "Браузер не поддерживает безопасное создание сессии. Откройте олимпиаду в актуальной версии Chrome или Edge по HTTPS."
  );
}

async function makePendingStartKey(participant) {
  const identity = [
    state.olympiad?.id || "olympiad",
    participant?.fullName,
    participant?.institution,
    participant?.groupName
  ]
    .map((value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " "))
    .join("|");

  if (globalThis.crypto?.subtle && globalThis.TextEncoder) {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(identity)
    );
    return Array.from(new Uint8Array(digest), (value) =>
      value.toString(16).padStart(2, "0")
    ).join("");
  }

  let first = 2166136261;
  let second = 2246822519;
  for (let index = 0; index < identity.length; index += 1) {
    const code = identity.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489917);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

function loadPendingStartToken(pendingKey) {
  if (!pendingKey) return "";
  if (state.pendingStartToken?.key === pendingKey) {
    return state.pendingStartToken.token || "";
  }
  try {
    const stored = JSON.parse(localStorage.getItem("nko_pending_attempt_start_v1") || "null");
    if (stored?.key === pendingKey && stored?.token) {
      state.pendingStartToken = stored;
      return stored.token;
    }
  } catch (error) {
    // Storage is unavailable or corrupt; a fresh in-memory token will be used.
  }
  return "";
}

function rememberPendingStartToken(pendingKey, token) {
  if (!pendingKey || !token) return;
  const pending = { key: pendingKey, token };
  state.pendingStartToken = pending;
  try {
    localStorage.setItem("nko_pending_attempt_start_v1", JSON.stringify(pending));
  } catch (error) {
    // The active start request can still retry with the in-memory token.
  }
}

function clearPendingStartToken(pendingKey) {
  if (pendingKey && state.pendingStartToken?.key !== pendingKey) return;
  state.pendingStartToken = null;
  try {
    const stored = JSON.parse(localStorage.getItem("nko_pending_attempt_start_v1") || "null");
    if (!pendingKey || stored?.key === pendingKey) {
      localStorage.removeItem("nko_pending_attempt_start_v1");
    }
  } catch (error) {
    // The in-memory copy is already cleared.
  }
}

function rememberAttemptAccessToken(attemptId, token) {
  const storageKey = attemptAccessTokenStorageKey(attemptId);
  if (!storageKey || !token) return;
  state.attemptAccessTokens[attemptId] = token;
  try {
    localStorage.setItem(storageKey, token);
    localStorage.setItem(`${storageKey}_environment`, JSON.stringify({ demonstration: Boolean(state.olympiad?.demonstration), demoSession: state.olympiad?.demonstration ? demoSessionId() : "" }));
  } catch (error) {
    // The active page keeps the token in memory; reload recovery may require the organizer.
  }
  try {
    sessionStorage.setItem(sessionAttemptStorageKey(), attemptId);
  } catch (error) {
    // Session restoration is optional when browser storage is unavailable.
  }
}

function sessionAttemptStorageKey() {
  if (state.olympiad?.teacherDemo) return 'nko_teacher_demo_session_attempt_v1';
  return state.olympiad?.demonstration ? 'nko_demo_session_attempt_v1' : 'nko_session_attempt_v1';
}

function loadAttemptAccessToken(attemptId) {
  const storageKey = attemptAccessTokenStorageKey(attemptId);
  if (!storageKey) return "";
  if (state.attemptAccessTokens[attemptId]) {
    return state.attemptAccessTokens[attemptId];
  }
  try {
    const token = localStorage.getItem(storageKey) || "";
    if (token) state.attemptAccessTokens[attemptId] = token;
    return token;
  } catch (error) {
    return "";
  }
}

async function restoreSessionAttempt() {
  let attemptId = "";
  try {
    attemptId = sessionStorage.getItem(sessionAttemptStorageKey()) || "";
  } catch (error) {
    return;
  }
  if (!attemptId) return;

  if (!loadAttemptAccessToken(attemptId)) {
    sessionStorage.removeItem(sessionAttemptStorageKey());
    return;
  }

  try {
    const attempt = await api(`/api/public/attempts/${encodeURIComponent(attemptId)}`);
    state.participant = attempt.participant;
    renderParticipant();
    applyAttemptState(attempt);
    if (attempt.status === "in_progress") {
      startTimers();
      setAttemptSaveStatus("Попытка восстановлена", "success");
      setAttemptSyncMeta("После обновления страницы загружено сохранённое состояние.");
    }
  } catch (error) {
    if (error.status === 401 || error.status === 404) {
      sessionStorage.removeItem(sessionAttemptStorageKey());
    }
    showMessage(
      elements.heroLoadMessage,
      `Не удалось восстановить предыдущую попытку. ${formatApiError(error)} Повторите загрузку страницы или регистрацию.`,
      "warning"
    );
  }
}

let pendingReserveTransfer=null;
function receiveReserveTransfer(){
  if(!window.AttemptReserve||!location.hash.startsWith('#resume='))return;
  const hash=location.hash;
  history.replaceState(null,'',location.pathname+location.search);
  pendingReserveTransfer=window.AttemptReserve.decode(hash,location.origin);
}
async function restoreReserveTransfer(){
  if(!pendingReserveTransfer)return false;
  if(!state.olympiad?.story)throw new Error('Этот адрес пока не подключён к олимпиаде. Вернитесь на исходную страницу.');
  const t=pendingReserveTransfer;
  // Verify ownership before persisting a credential or replacing a saved draft.
  const attempt=await api(`/api/public/attempts/${encodeURIComponent(t.attemptId)}`,{attemptToken:t.token});
  rememberAttemptAccessToken(attempt.id,t.token);
  if(t.queue?.length){try{localStorage.setItem(pendingQueueStorageKey(attempt.id),JSON.stringify(t.queue));}catch{state.pendingQueueAttemptId=attempt.id;state.pendingAnswerQueue=t.queue;}}
  if(t.draft?.questionId===attempt.currentQuestion?.id){state.localDrafts[t.draft.questionId]=t.draft.answer;try{localStorage.setItem(`nko_story_draft_v2_${attempt.id}_${t.draft.questionId}`,JSON.stringify(t.draft.answer));}catch{}}
  state.participant=attempt.participant;renderParticipant();applyAttemptState(attempt);
  if(attempt.status==='in_progress'){startTimers();setAttemptSaveStatus('Продолжение восстановлено','success');flushPendingAnswers();}
  pendingReserveTransfer=null;return true;
}
function savedRecoveryReference(){
  try{return JSON.parse(localStorage.getItem('nko_shared_recovery_v1')||'null');}catch{return null;}
}
function rememberRecoveryReference(){
  const recovery=state.olympiad?.recovery;
  if(!state.attempt?.id||recovery?.backend!=='shared-d1')return;
  try{localStorage.setItem('nko_shared_recovery_v1',JSON.stringify({recovery,attemptId:state.attempt.id,questionId:state.attempt.currentQuestion?.id}));}catch{}
}
function setupOrganizerAddress() {
  const link = document.querySelector(".landing-organizer");
  if (!link) return;
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const localDatabase = state.olympiad && state.olympiad.recovery?.backend !== "shared-d1";
  link.href = localDatabase ? (isLoopback ? "/admin.html" : "https://xn--80aaloaqinm.xn--b1amqadnhd.xn--p1ai/organizer") : "https://olympiad-gkts.pages.dev/admin.html";
  if (localDatabase) link.title = "Защищённый кабинет организатора. Войдите с паролем.";
}

function setupReserveAddress(){
  const stored=savedRecoveryReference();
  for(const id of ['reserve-address','attempt-reserve-address']){
  const link=document.getElementById(id);
  if (link) link.classList.add('hidden');
  if (state.olympiad && state.olympiad.recovery?.backend !== 'shared-d1') continue;
  const origins=(state.olympiad?.recovery||stored?.recovery)?.origins;
  if(!link||!window.AttemptReserve||!Array.isArray(origins)||!origins.includes(location.origin))return;
  const target=origins.find(origin=>origin!==location.origin);
  if(!window.AttemptReserve.origins.includes(target))return;
  link.href=target+'/';link.classList.remove('hidden');
  link.textContent=target.includes('pages.dev')?'Резервный адрес':'Основной адрес';
  link.onclick=event=>{
    const attemptId=state.attempt?.id||stored?.attemptId;
    if(!attemptId)return;
    event.preventDefault();
    try{
      const token=loadAttemptAccessToken(attemptId);if(!token)throw new Error('Не найден доступ к попытке. Обратитесь к организатору.');
      const q=state.attempt?.currentQuestion;
      let draft=q&&state.questionController?{questionId:q.id,answer:state.questionController.getAnswer()}:null,queue=state.pendingAnswerQueue||[];
      if(!state.attempt){try{queue=JSON.parse(localStorage.getItem(pendingQueueStorageKey(attemptId))||'[]');const answer=stored?.questionId&&JSON.parse(localStorage.getItem(`nko_story_draft_v2_${attemptId}_${stored.questionId}`)||'null');if(answer)draft={questionId:stored.questionId,answer};}catch{}}
      const href=window.AttemptReserve.link(target,{version:1,from:location.origin,createdAt:Date.now(),attemptId,token,
        ...(draft?{draft}:{}),queue});
      location.assign(href);
    }catch(error){showMessage(elements.attemptMessage,error.message,'warning');}
  };
  }
}

function pendingQueueStorageKey(attemptId) {
  return attemptId ? `nko_pending_answers_${attemptId}` : "";
}

function persistPendingAnswerQueue() {
  const storageKey = pendingQueueStorageKey(state.pendingQueueAttemptId);
  if (!storageKey) {
    return;
  }

  try {
    if (!state.pendingAnswerQueue.length) {
      localStorage.removeItem(storageKey);
      return;
    }
    localStorage.setItem(storageKey, JSON.stringify(state.pendingAnswerQueue));
  } catch (error) {
    // The active page continues with the in-memory queue.
  }
}

function loadPendingAnswerQueue(attemptId) {
  const storageKey = pendingQueueStorageKey(attemptId);
  if (!storageKey) {
    return [];
  }

  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    try {
      localStorage.removeItem(storageKey);
    } catch (storageError) {
      // Storage is unavailable; use the in-memory queue only.
    }
    return [];
  }
}

function setPendingQueueForAttempt(attemptId, queue) {
  state.pendingQueueAttemptId = attemptId || "";
  state.pendingAnswerQueue = Array.isArray(queue) ? queue : [];
  persistPendingAnswerQueue();
}

function clearPendingAnswerQueue(attemptId = state.pendingQueueAttemptId) {
  const storageKey = pendingQueueStorageKey(attemptId);
  if (storageKey) {
    try {
      localStorage.removeItem(storageKey);
    } catch (error) {
      // Storage is unavailable; clearing the in-memory queue is sufficient for this page.
    }
  }
  if (!attemptId || attemptId === state.pendingQueueAttemptId) {
    state.pendingQueueAttemptId = attemptId ? "" : state.pendingQueueAttemptId;
    state.pendingAnswerQueue = [];
  }
}

function hasPendingAnswers() {
  return state.pendingAnswerQueue.length > 0;
}

function queuedAnswerForQuestion(questionId) {
  const queuedItem = state.pendingAnswerQueue.find(
    (item) => item && item.questionId === questionId
  );
  const answerPayload = queuedItem && queuedItem.answerPayload;
  if (!answerPayload || typeof answerPayload !== "object" || Array.isArray(answerPayload)) {
    return null;
  }
  return answerPayload;
}

function cancelPendingFlushRetry() {
  if (!state.pendingFlushRetryTimer) {
    return;
  }
  clearTimeout(state.pendingFlushRetryTimer);
  state.pendingFlushRetryTimer = null;
}

function schedulePendingFlushRetry() {
  cancelPendingFlushRetry();
  state.pendingFlushRetryTimer = setTimeout(() => {
    state.pendingFlushRetryTimer = null;
    flushPendingAnswers();
  }, 2500);
}

function attachPendingQueue(attempt) {
  if (!attempt || !attempt.id) {
    setPendingQueueForAttempt("", []);
    return;
  }

  const shouldReloadQueue = state.pendingQueueAttemptId !== attempt.id;
  if (shouldReloadQueue) {
    setPendingQueueForAttempt(attempt.id, loadPendingAnswerQueue(attempt.id));
  }

  if (attempt.status !== "in_progress") {
    clearPendingAnswerQueue(attempt.id);
  }
}

function integrityQueueStorageKey(attemptId) {
  return attemptId ? `nko_integrity_events_${attemptId}` : "";
}

function makeClientEventId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `event-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function persistIntegrityQueue() {
  const storageKey = integrityQueueStorageKey(state.integrityQueueAttemptId);
  if (!storageKey) return;
  try {
    if (!state.pendingIntegrityEvents.length) {
      localStorage.removeItem(storageKey);
      return;
    }
    localStorage.setItem(storageKey, JSON.stringify(state.pendingIntegrityEvents));
  } catch (error) {
    // The active page continues with the in-memory queue.
  }
}

function loadIntegrityQueue(attemptId) {
  const storageKey = integrityQueueStorageKey(attemptId);
  if (!storageKey) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    try {
      localStorage.removeItem(storageKey);
    } catch (storageError) {
      // Storage is unavailable; use the in-memory queue only.
    }
    return [];
  }
}

function applyIntegritySummary(summary) {
  if (!summary) return;
  state.integrityDeliveryBlocked = false;
  state.integrityLimitReached = Math.max(0, Number(summary.eventCount) || 0) >= 250;
  state.examIncidents = Math.max(
    state.examIncidents,
    Math.max(0, Number(summary.incidentCount) || 0)
  );
  updateExamGuardUi();
}

function scheduleIntegrityRetry() {
  clearTimeout(state.integrityRetryTimer);
  state.integrityRetryTimer = setTimeout(() => {
    state.integrityRetryTimer = null;
    flushIntegrityEvents();
  }, 3500);
}

async function loadIntegritySummary(attemptId) {
  try {
    const data = await api(`/api/public/attempts/${attemptId}/integrity`);
    applyIntegritySummary(data.summary);
  } catch (error) {
    // The local queue remains authoritative until the server is reachable again.
  }
}

function attachIntegrityQueue(attempt) {
  if (!attempt || !attempt.id) return;
  if (state.integrityQueueAttemptId !== attempt.id) {
    state.integrityQueueAttemptId = attempt.id;
    state.integrityLimitReached = false;
    state.integrityDeliveryBlocked = false;
    state.pendingIntegrityEvents = loadIntegrityQueue(attempt.id);
    loadIntegritySummary(attempt.id);
  }
  if (state.pendingIntegrityEvents.length) flushIntegrityEvents();
}

function queueIntegrityEvent(eventType, reason) {
  if (
    !state.attempt ||
    !state.attempt.id ||
    state.integrityLimitReached ||
    state.integrityDeliveryBlocked
  ) return;
  if (state.integrityQueueAttemptId !== state.attempt.id) {
    attachIntegrityQueue(state.attempt);
  }
  state.pendingIntegrityEvents.push({
    eventId: makeClientEventId(),
    eventType,
    reason: String(reason || ""),
    occurredAt: new Date().toISOString(),
    questionId: state.attempt.currentQuestion?.id || "",
    visibilityState: document.visibilityState || "",
    fullscreen: Boolean(document.fullscreenElement),
    clientIncidentCount: state.examIncidents
  });
  persistIntegrityQueue();
  flushIntegrityEvents();
}

async function flushIntegrityEvents() {
  if (
    !state.integrityQueueAttemptId ||
    state.integrityFlushInFlight ||
    state.integrityDeliveryBlocked ||
    !state.pendingIntegrityEvents.length
  ) {
    return;
  }

  state.integrityFlushInFlight = true;
  clearTimeout(state.integrityRetryTimer);
  try {
    while (state.pendingIntegrityEvents.length) {
      const event = state.pendingIntegrityEvents[0];
      const data = await api(
        `/api/public/attempts/${state.integrityQueueAttemptId}/integrity`,
        {
          method: "POST",
          keepalive: true,
          body: JSON.stringify(event)
        }
      );
      state.pendingIntegrityEvents.shift();
      persistIntegrityQueue();
      applyIntegritySummary(data.summary);
    }
  } catch (error) {
    if (error.status === 429) {
      state.integrityLimitReached = true;
      state.pendingIntegrityEvents = [];
      persistIntegrityQueue();
    } else if (error.status === 400 || error.status === 409) {
      state.integrityDeliveryBlocked = true;
      state.pendingIntegrityEvents = [];
      persistIntegrityQueue();
    } else if (isRetriableError(error)) {
      scheduleIntegrityRetry();
    } else {
      state.integrityDeliveryBlocked = true;
    }
  } finally {
    state.integrityFlushInFlight = false;
  }
}

function captureCurrentDraft() {
  const question = state.attempt && state.attempt.currentQuestion;
  if (!question || !state.questionController || !state.questionController.getAnswer) {
    return;
  }
  rememberDraft(question.id, state.questionController.getAnswer());
}

function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function formatPoints(value) {
  const points = Number(value) || 0;
  const units = Math.abs(points) % 10;
  const teens = Math.abs(points) % 100;
  const label = teens >= 11 && teens <= 14
    ? "баллов"
    : units === 1
      ? "балл"
      : units >= 2 && units <= 4
        ? "балла"
        : "баллов";
  return `${points} ${label}`;
}

function participantFromForm() {
  if (state.olympiad?.demonstration) return {};
  return {
    fullName: elements.fullName.value.trim(),
    institution: elements.institution.value.trim(),
    groupName: elements.groupName.value.trim(),
    ...(isClusterEdition(state.olympiad?.story) ? { specialty: elements.specialty.value.trim() } : {}),
    mentorName: elements.mentorName.value.trim()
  };
}

let anonymousDemoSession = '';
function demoSessionId() {
  if (anonymousDemoSession) return anonymousDemoSession;
  try { anonymousDemoSession = localStorage.getItem('nko_anonymous_demo_session_v1') || ''; } catch {}
  if (!/^[a-f0-9]{32}$/.test(anonymousDemoSession)) {
    anonymousDemoSession = Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
    try { localStorage.setItem('nko_anonymous_demo_session_v1',anonymousDemoSession); } catch {}
  }
  return anonymousDemoSession;
}

function renderDemoNotice() {
  if (!state.olympiad?.demonstration) return;
  const banner = document.createElement('aside');
  banner.className = 'public-demo-banner'; banner.setAttribute('role','note');
  const title=document.createElement('strong');title.textContent='Демонстрационная версия · без ввода ФИО';
  const detail=document.createElement('span');detail.textContent='Все пять туров работают независимо от сервера колледжа. Результаты пробные и не относятся к олимпиаде 16 октября.';
  banner.append(title,detail);document.querySelector('.shell').prepend(banner);
  elements.registrationForm.closest('.card').classList.add('hidden');
  elements.navRegister.textContent='Демопрохождение';
  if (state.olympiad.teacherDemo) {
    title.textContent = "Демо для преподавателя";
    detail.textContent = "Нажмите «Начать», чтобы пройти все пять туров без ограничения времени.";
    document.querySelector("#prestart-section .start-disclaimer").classList.add("hidden");
    document.querySelector("#prestart-section .card:not(.hidden) .section-intro").textContent = "Начните пробное прохождение в своём темпе.";
    document.querySelector(".preparation-note").textContent = "Вы можете прерваться и продолжить позже в том же браузере. Чтобы засчитать ответ, нажмите кнопку подтверждения.";
    document.body.classList.add("teacher-demo");
  } else {
    document.getElementById("teacher-demo-link").classList.remove("hidden");
  }
  document.querySelector('.completion-feedback')?.classList.add('hidden');
  document.querySelectorAll('a').forEach(link=>{if(link.textContent.trim()==='Организатор')link.classList.add('hidden');});
}

function renderHero() {
  if(!state.olympiad.storyEnabled)document.querySelector('.landing-hero-media').style.backgroundImage='url("/assets/olympiad/landing/hero-national-cuisines.webp")';
  elements.heroTitle.textContent = state.olympiad.title;
  elements.heroSubtitle.textContent = state.olympiad.subtitle;
  if (elements.heroFormatBadge) {
    const totalTours = Array.isArray(state.olympiad.tours) ? state.olympiad.tours.length : 0;
    elements.heroFormatBadge.textContent = `${state.olympiad.teacherDemo ? "Без таймера" : formatLimitMinutes(state.olympiad.durationMinutes)} · ${totalTours} туров · ${state.olympiad.questionCount ?? 36} заданий`;
  }
}

function formatLimitMinutes(value) {
  const seconds=Math.max(0,Math.round(Number(value)*60)),minutes=Math.floor(seconds/60),rest=seconds%60;
  const word=(n,forms)=>forms[n%100>=11&&n%100<=14?2:n%10===1?0:n%10>=2&&n%10<=4?1:2];
  return [minutes?`${minutes} ${word(minutes,['минута','минуты','минут'])}`:'',rest?`${rest} ${word(rest,['секунда','секунды','секунд'])}`:''].filter(Boolean).join(' ')||'0 минут';
}

function renderRules() {
  const cluster = isClusterEdition(state.olympiad?.story);
  document.getElementById('specialty-field').classList.toggle('hidden', !cluster);
  elements.specialty.required = cluster;
  document.getElementById('group-name-label').textContent = cluster ? 'Учебная группа' : 'Группа и специальность';
  elements.groupName.placeholder = cluster ? 'Например, №4/П-24' : '№4/П-24, 43.01.09 Повар, кондитер';
  const rules = [
    `Общий лимит: ${formatLimitMinutes(state.olympiad.durationMinutes)}.`,
    "На компьютере прохождение работает в полноэкранном режиме, на телефоне — в активной вкладке. Таймер идёт непрерывно.",
    "Уход из вкладки блокирует интерфейс и записывается в серверный журнал. На компьютере также контролируются потеря фокуса и выход из полноэкранного режима.",
    "Запись в журнале рассматривает организатор; отдельное срабатывание само по себе не уменьшает балл.",
    "Задания и правила оценивания одинаковы для участников одной редакции. Перемешиваются варианты ответов, карточки сопоставлений и компоненты пятого тура.",
    "Один вопрос на экране без возврата назад.",
    "Ответы проверяются автоматически.",
    "Итог фиксируется после завершения."
  ];

  if (cluster) {
    rules.splice(1, 0, 'У каждого участника одна попытка. На задание в турах 1–4 даётся 30 секунд, на блюдо в финальной кухне — 45 секунд.', 'Ответ принят после подтверждения сохранения. Когда время задания истекает, открывается следующее. Черновик при этом не засчитывается.');
    document.querySelector('.preparation-note').textContent = 'До старта проверьте связь и прочитайте правила всех пяти туров. В первых четырёх турах у вас 30 секунд на задание, в пятом — 45 секунд на блюдо. Подтверждайте ответы, пока на таймере есть время.';
  }
  if (state.olympiad.teacherDemo) rules.splice(0, 4, "Демонстрация без регистрации и ограничения времени.");
  elements.rulesList.innerHTML = "";
  rules.forEach((rule) => {
    const item = document.createElement("li");
    item.textContent = rule;
    elements.rulesList.appendChild(item);
  });
  if (state.olympiad.stationPausesSupported) {
    const stationRule = document.createElement("li"); stationRule.textContent = state.olympiad.teacherDemo ? "В пятом туре следующая станция открывается по кнопке «Продолжить»." : "В новом прохождении после сохранения подачи пятого тура можно рассмотреть результат без расхода времени следующей станции. Её таймер начинается по кнопке «Продолжить»."; elements.rulesList.append(stationRule);
  }
}

function renderParticipant() {
  if (!state.participant) {
    renderJourneyMap();
    return;
  }

  elements.participantName.textContent = state.participant.fullName;
  const meta = [state.participant.institution, state.participant.groupName];
  if (state.participant.specialty) meta.push(state.participant.specialty);
  if (state.participant.mentorName) {
    meta.push(`Наставник: ${state.participant.mentorName}`);
  }
  elements.participantMeta.textContent = meta.join(" • ");
  renderJourneyMap();
}

function buildJourneySteps() {
  const tours = (state.olympiad && state.olympiad.tours) || [];
  return [
    {
      id: "register",
      label: "Регистрация",
      description: "Данные участника"
    },
    ...tours.map((tour) => ({
      id: tour.id,
      label: tour.code,
      description: tour.title
    })),
    {
      id: "result",
      label: "Финиш",
      description: "Итог"
    }
  ];
}

function renderJourneyMap() {
  if (!elements.journeyMap || !elements.journeyStatus || !state.olympiad) {
    return;
  }

  const steps = buildJourneySteps();
  const completed = new Set();
  let currentId = "register";
  let statusText = "Ожидается регистрация.";
  const terminal = Boolean(state.attempt && state.attempt.status !== "in_progress");

  if (state.participant) {
    completed.add("register");
    statusText = "Регистрация завершена.";
  }

  if (state.attempt) {
    if (state.attempt.status === "in_progress" && state.attempt.currentTour) {
      currentId = state.attempt.currentTour.id;
      const currentOrder = Number(state.attempt.currentTour.order) || 0;
      ((state.olympiad && state.olympiad.tours) || []).forEach((tour) => {
        if ((Number(tour.order) || 0) < currentOrder) {
          completed.add(tour.id);
        }
      });
      statusText = `${state.attempt.currentTour.code} • ${state.attempt.progress.tourQuestionIndex}/${state.attempt.progress.tourQuestionCount}`;
    } else if (terminal) {
      currentId = "result";
      const answeredCount = Number(state.attempt.progress?.answeredCount) || 0;
      (state.attempt.route?.tours || []).forEach((tour) => {
        if (answeredCount > Number(tour.stepEnd)) completed.add(tour.id);
      });
      completed.add("result");
      statusText = answeredCount >= (Number(state.attempt.progress?.totalQuestions) || 0)
        ? "Олимпиада завершена."
        : state.attempt.status === "expired"
          ? "Время истекло."
          : "Работа завершена досрочно.";
    }
  }

  elements.journeyStatus.textContent = statusText;
  elements.journeyMap.innerHTML = "";

  steps.forEach((step) => {
    const isCurrent = step.id === currentId;
    const isComplete = completed.has(step.id);
    const isLocked = !isCurrent && !isComplete && !(step.id === "register" && !state.participant);
    const card = document.createElement("article");
    card.className = `journey-node${isCurrent ? " current" : ""}${isComplete ? " complete" : ""}${isLocked ? " locked" : ""}${step.id === "result" ? " journey-node-result" : ""}`;
    const stateLabel = document.createElement("span");
    stateLabel.className = "journey-node-state";
    stateLabel.textContent = isCurrent
      ? terminal ? "Итог" : "Сейчас"
      : isComplete ? "Готово" : terminal ? "Без ответа" : isLocked ? "Впереди" : "Старт";
    const title = document.createElement("b");
    title.textContent = step.label;
    const description = document.createElement("small");
    description.textContent = step.description;
    card.append(stateLabel, title, description);
    elements.journeyMap.appendChild(card);
  });

  updateJourneyProgress();
}

function saveTimingSnapshot(attempt) {
  state.timingSnapshot = {
    syncedAt: Date.now(),
    totalRemainingMs: attempt.timing ? attempt.timing.totalRemainingMs : 0,
    tourRemainingMs: attempt.timing ? attempt.timing.tourRemainingMs : 0,
    questionRemainingMs: attempt.timing?.questionRemainingMs ?? null,
    questionLimitSeconds: attempt.timing?.questionLimitSeconds ?? null
  };
}

function readDragPayload(event) {
  try {
    return JSON.parse(event.dataTransfer.getData("text/plain"));
  } catch (error) {
    return null;
  }
}

function bindDragSource(node, questionId, itemId) {
  node.draggable = true;
  node.addEventListener("dragstart", (event) => {
    node.classList.add("is-dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(
      "text/plain",
      JSON.stringify({ questionId, itemId })
    );
  });
  node.addEventListener("dragend", () => {
    node.classList.remove("is-dragging");
  });
}

function bindDropZone(node, questionId, onDrop) {
  node.addEventListener("dragover", (event) => {
    const payload = readDragPayload(event);
    if (!payload || payload.questionId !== questionId) {
      return;
    }
    event.preventDefault();
    node.classList.add("is-over");
  });

  node.addEventListener("dragleave", () => {
    node.classList.remove("is-over");
  });

  node.addEventListener("drop", (event) => {
    const payload = readDragPayload(event);
    node.classList.remove("is-over");
    if (!payload || payload.questionId !== questionId) {
      return;
    }
    event.preventDefault();
    onDrop(payload.itemId);
  });
}

function createChip(item, questionId, handlers = {}) {
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "drag-chip";
  chip.dataset.itemId = item.id;
  if (item.imageUrl) {
    chip.classList.add("has-image");
    const image = document.createElement("img");
    image.src = item.imageUrl;
    image.alt = item.imageAlt || "";
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.hidden = true;
      chip.classList.add("image-unavailable");
    });
    chip.appendChild(image);
  }
  const label = document.createElement("span");
  label.textContent = item.text;
  chip.appendChild(label);
  bindDragSource(chip, questionId, item.id);
  if (handlers.onClick) {
    chip.addEventListener("click", (event) => {
      event.stopPropagation();
      handlers.onClick(item.id);
    });
  }
  if (handlers.isPlaced) {
    chip.classList.add("placed");
  }
  return chip;
}

function renderSingleChoice(question) {
  const wrapper = document.createElement("div");
  wrapper.className = question.imageUrl ? "options photo-options" : "options";
  let photoLoaded = !question.imageUrl;
  if (question.imageUrl) {
    const figure = document.createElement("figure");
    figure.className = "question-photo";
    const image = document.createElement("img");
    if(window.RestaurantLayout?.enabled(state.attempt)&&window.RestaurantMedia)window.RestaurantMedia.setImage(image,question.imageUrl);else image.src = question.imageUrl;
    image.fetchPriority='high';
    image.alt = question.imageAlt;
    image.width = 1200;
    image.height = 800;
    image.decoding = "async";
    const failure = document.createElement("p");
    failure.className = "message error hidden";
    failure.textContent = "Фотография не загрузилась. Проверьте соединение и перезагрузите страницу до отправки ответа.";
    image.addEventListener("error", () => {
      photoLoaded = false;
      failure.classList.remove("hidden");
      wrapper.querySelectorAll("input").forEach((input) => { input.disabled = true; });
      updateAnswerUi();
    });
    image.addEventListener("load", () => {
      photoLoaded = true;
      failure.classList.add("hidden");
      wrapper.querySelectorAll("input").forEach((input) => { input.disabled = false; });
      updateAnswerUi();
    });
    figure.append(image, failure);
    if (window.RestaurantLayout?.enabled(state.attempt)) {
      failure.textContent = 'Фотография не загрузилась. Повторите загрузку перед ответом.';
      const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'button secondary restaurant-retry'; retry.textContent = 'Загрузить фото ещё раз'; retry.hidden = true;
      image.addEventListener('error', () => { retry.hidden = false; });
      image.addEventListener('load', () => { retry.hidden = true; });
      retry.addEventListener('click', () => { photoLoaded = false; const src = image.src; image.removeAttribute('src'); image.src = src; updateAnswerUi(); });
      figure.append(retry);
    }
    elements.questionBody.appendChild(figure);
  }
  const savedAnswer = question.savedAnswer ? question.savedAnswer.selectedOptionId : null;

  (question.options || []).forEach((option) => {
    const label = document.createElement("label");
    label.className = "option";

    const input = document.createElement("input");
    input.type = "radio";
    input.name = question.id;
    input.value = option.id;
    input.disabled = !photoLoaded;
    input.checked = savedAnswer === option.id;

    const text = document.createElement("span");
    text.textContent = option.text;

    label.append(input, text);
    wrapper.appendChild(label);
  });

  wrapper.addEventListener("change", () => {
    const selected = wrapper.querySelector(`input[name="${question.id}"]:checked`);
    rememberDraft(question.id, {
      selectedOptionId: selected ? selected.value : null
    });
  });

  elements.questionBody.appendChild(wrapper);
  return {
    getAnswer() {
      const selected = wrapper.querySelector(`input[name="${question.id}"]:checked`);
      return {
        selectedOptionId: photoLoaded && selected ? selected.value : null
      };
    }
  };
}

function renderSequenceDrag(question) {
  const itemMap = new Map((question.items || []).map((item) => [item.id, item]));
  const sequence = (question.slots || []).map(() => null);
  let activeSlotIndex = 0;

  if (question.savedAnswer && Array.isArray(question.savedAnswer.sequence)) {
    question.savedAnswer.sequence.forEach((itemId, index) => {
      if (index < sequence.length && itemMap.has(itemId)) {
        sequence[index] = itemId;
      }
    });
  }

  const firstEmptySlotIndex = () => {
    const index = sequence.findIndex((value) => value === null);
    return index >= 0 ? index : 0;
  };

  activeSlotIndex = firstEmptySlotIndex();

  function returnToBank(itemId) {
    const index = sequence.findIndex((value) => value === itemId);
    if (index >= 0) {
      sequence[index] = null;
      activeSlotIndex = index;
      rememberDraft(question.id, { sequence: [...sequence] });
      render();
      updateAnswerUi();
    }
  }

  function placeIntoSlot(itemId, slotIndex) {
    if (slotIndex < 0 || slotIndex >= sequence.length) {
      return;
    }
    const previousIndex = sequence.findIndex((value) => value === itemId);
    if (previousIndex >= 0) {
      sequence[previousIndex] = null;
    }
    sequence[slotIndex] = itemId;
    activeSlotIndex = firstEmptySlotIndex();
    rememberDraft(question.id, { sequence: [...sequence] });
    render();
    updateAnswerUi();
  }

  function setActiveSlot(slotIndex) {
    activeSlotIndex = slotIndex;
    render();
  }

  function render() {
    elements.questionBody.innerHTML = "";
    const layout = document.createElement("div");
    layout.className = "drag-layout";

    const bank = document.createElement("section");
    bank.className = "drag-bank";
    const bankHeader = document.createElement("div");
    bankHeader.className = "drag-bank-header";
    bankHeader.textContent = "Карточки";
    bank.appendChild(bankHeader);
    const bankItems = document.createElement("div");
    bankItems.className = "drag-bank-items";
    const freeItems = (question.items || []).filter((item) => !sequence.includes(item.id));

    if (!freeItems.length) {
      const empty = document.createElement("div");
      empty.className = "drop-slot-empty";
      empty.textContent = "Все шаги заполнены.";
      bankItems.appendChild(empty);
    } else {
      freeItems.forEach((item) =>
        bankItems.appendChild(
          createChip(item, question.id, {
            onClick: () => placeIntoSlot(item.id, activeSlotIndex)
          })
        )
      );
    }

    bindDropZone(bankItems, question.id, returnToBank);
    bank.appendChild(bankItems);

    const slots = document.createElement("div");
    slots.className = "drop-grid";
    const progress = document.createElement("div");
    progress.className = "interaction-summary";
    progress.textContent = `Заполнено шагов: ${sequence.filter(Boolean).length} из ${
      (question.slots || []).length
    }`;
    layout.append(bank, progress, slots);
    (question.slots || []).forEach((slot, index) => {
      const slotNode = document.createElement("div");
      slotNode.className = `drop-slot${index === activeSlotIndex ? " is-active" : ""}`;
      const slotLabel = document.createElement("div");
      slotLabel.className = "drop-slot-label";
      slotLabel.textContent = slot.label;
      slotNode.appendChild(slotLabel);
      const body = document.createElement("div");
      body.className = "drop-slot-body";
      body.addEventListener("click", () => setActiveSlot(index));

      const itemId = sequence[index];
      if (itemId && itemMap.has(itemId)) {
        body.appendChild(
          createChip(itemMap.get(itemId), question.id, {
            onClick: returnToBank,
            isPlaced: true
          })
        );
      } else {
        const placeholder = document.createElement("div");
        placeholder.className = "drop-slot-empty";
        placeholder.textContent = "Перетащите карточку или выберите слот и нажмите на карточку";
        body.appendChild(placeholder);
      }

      bindDropZone(body, question.id, (draggedId) => placeIntoSlot(draggedId, index));
      slotNode.appendChild(body);
      slots.appendChild(slotNode);
    });

    elements.questionBody.appendChild(layout);
  }

  render();

  return {
    getAnswer() {
      return { sequence: [...sequence] };
    }
  };
}

function renderBucketController(question) {
  const itemMap = new Map((question.items || []).map((item) => [item.id, item]));
  const placements = {};
  let activeBucketId = question.buckets && question.buckets[0] ? question.buckets[0].id : null;
  (question.items || []).forEach((item) => {
    placements[item.id] = null;
  });

  if (question.savedAnswer && question.savedAnswer.buckets) {
    Object.entries(question.savedAnswer.buckets).forEach(([itemId, bucketId]) => {
      if (itemMap.has(itemId)) {
        placements[itemId] = bucketId;
      }
    });
  }

  function returnToBank(itemId) {
    placements[itemId] = null;
    rememberDraft(question.id, {
      buckets: Object.fromEntries(
        Object.entries(placements).filter(([, bucketId]) => Boolean(bucketId))
      )
    });
    render();
    updateAnswerUi();
  }

  function moveToBucket(itemId, bucketId) {
    if (!bucketId) {
      return;
    }
    placements[itemId] = bucketId;
    activeBucketId = bucketId;
    rememberDraft(question.id, {
      buckets: Object.fromEntries(
        Object.entries(placements).filter(([, currentBucketId]) => Boolean(currentBucketId))
      )
    });
    render();
    updateAnswerUi();
  }

  function setActiveBucket(bucketId) {
    activeBucketId = bucketId;
    render();
  }

  function render() {
    elements.questionBody.innerHTML = "";
    const layout = document.createElement("div");
    layout.className = "drag-layout";

    const bank = document.createElement("section");
    bank.className = "drag-bank";
    const bankHeader = document.createElement("div");
    bankHeader.className = "drag-bank-header";
    bankHeader.textContent = "Банк карточек";
    bank.appendChild(bankHeader);
    const bankItems = document.createElement("div");
    bankItems.className = "drag-bank-items";

    const freeItems = (question.items || []).filter((item) => !placements[item.id]);
    if (!freeItems.length) {
      const empty = document.createElement("div");
      empty.className = "drop-slot-empty";
      empty.textContent = "Все карточки распределены.";
      bankItems.appendChild(empty);
    } else {
      freeItems.forEach((item) =>
        bankItems.appendChild(
          createChip(item, question.id, {
            onClick: () => moveToBucket(item.id, activeBucketId)
          })
        )
      );
    }

    bindDropZone(bankItems, question.id, returnToBank);
    bank.appendChild(bankItems);

    const bucketGrid = document.createElement("div");
    bucketGrid.className = "bucket-grid";
    const progress = document.createElement("div");
    progress.className = "interaction-summary";
    progress.textContent = `Распределено карточек: ${
      Object.values(placements).filter(Boolean).length
    } из ${(question.items || []).length}`;
    layout.append(bank, progress, bucketGrid);

    (question.buckets || []).forEach((bucket) => {
      const bucketNode = document.createElement("div");
      bucketNode.className = `bucket-column${bucket.id === activeBucketId ? " is-active" : ""}`;
      const bucketCount = (question.items || []).filter(
        (item) => placements[item.id] === bucket.id
      ).length;
      const bucketLabel = document.createElement("div");
      bucketLabel.className = "drop-slot-label";
      bucketLabel.append(document.createTextNode(`${bucket.label} `));
      const countLabel = document.createElement("span");
      countLabel.className = "bucket-count";
      countLabel.textContent = String(bucketCount);
      bucketLabel.appendChild(countLabel);
      bucketNode.appendChild(bucketLabel);
      const body = document.createElement("div");
      body.className = "bucket-items";
      body.addEventListener("click", () => setActiveBucket(bucket.id));

      const bucketItems = (question.items || []).filter(
        (item) => placements[item.id] === bucket.id
      );
      if (!bucketItems.length) {
        const placeholder = document.createElement("div");
        placeholder.className = "drop-slot-empty";
        placeholder.textContent = "Перетащите карточки или выберите зону и нажмите на карточку";
        body.appendChild(placeholder);
      } else {
        bucketItems.forEach((item) =>
          body.appendChild(
            createChip(item, question.id, {
              onClick: returnToBank,
              isPlaced: true
            })
          )
        );
      }

      bindDropZone(body, question.id, (itemId) => moveToBucket(itemId, bucket.id));
      bucketNode.appendChild(body);
      bucketGrid.appendChild(bucketNode);
    });

    elements.questionBody.appendChild(layout);
  }

  render();

  return {
    getAnswer() {
      return {
        buckets: Object.fromEntries(
          Object.entries(placements).filter(([, bucketId]) => Boolean(bucketId))
        )
      };
    }
  };
}

function renderDishAssembly(question) {
  const itemMap = new Map((question.items || []).map((item) => [item.id, item]));
  const placements = Object.fromEntries((question.items || []).map((item) => [item.id, null]));
  const isMatrix = question.type === "ingredient_matrix";
  const selectedZoneId = isMatrix && question.selectedBucketId
    ? question.selectedBucketId
    : "selected";
  const ignoredMatrixBucket = isMatrix
    ? question.buckets?.find((bucket) => bucket.id !== selectedZoneId)
    : null;
  const ignoredZoneId = ignoredMatrixBucket?.id
    ? ignoredMatrixBucket.id
    : "ignored";
  const selectedMatrixBucket = isMatrix
    ? question.buckets?.find((bucket) => bucket.id === selectedZoneId)
    : null;
  const selectedZoneLabel = selectedMatrixBucket?.label
    ? selectedMatrixBucket.label
    : "Собираем блюдо";
  const ignoredZoneLabel = ignoredMatrixBucket?.label
    ? ignoredMatrixBucket.label
    : "Не использовать";
  const allowedZoneIds = new Set([selectedZoneId, ignoredZoneId]);
  let activeZone = selectedZoneId;
  const dishVisual = question.dishVisual || {};
  const wants3d =
    question.type === "dish_assembly" &&
    dishVisual.renderMode === "procedural_3d_v1" &&
    ["pizza", "salad"].includes(dishVisual.modelPreset);
  let sceneController = null;
  let sceneMounting = false;
  let disposed = false;
  let viewerShell = null;
  let sceneHost = null;
  let fallbackPlate = null;
  let viewerStatus = null;

  function selectedItems() {
    return (question.items || []).filter((item) => placements[item.id] === selectedZoneId);
  }

  function updateFallbackPlate() {
    if (!fallbackPlate) return;
    fallbackPlate.innerHTML = "";
    const items = selectedItems();
    if (!items.length) {
      const empty = document.createElement("span");
      empty.className = "dish-plate-label";
      empty.textContent = dishVisual.modelPreset === "pizza"
        ? "Основа пиццы ждёт ингредиенты"
        : "Салатник ждёт ингредиенты";
      fallbackPlate.appendChild(empty);
      return;
    }
    items.forEach((item, index) => {
      const image = document.createElement("img");
      image.className = "dish-fallback-ingredient";
      image.src = item.layerImageUrl || item.imageUrl;
      image.alt = "";
      image.style.setProperty("--dish-layer-index", String(index));
      fallbackPlate.appendChild(image);
    });
  }

  function updateDishViewer() {
    updateFallbackPlate();
    sceneController?.setSelection(selectedItems());
  }

  function createViewerShell() {
    const shell = document.createElement("div");
    shell.className = `dish-viewer dish-viewer-${dishVisual.modelPreset || "plate"}`;

    const stage = document.createElement("div");
    stage.className = "dish-viewer-stage";
    sceneHost = document.createElement("div");
    sceneHost.className = "dish-3d-host";
    sceneHost.setAttribute("aria-label", `Интерактивная 3D-сборка блюда «${question.dishLabel || "Блюдо"}»`);
    fallbackPlate = document.createElement("div");
    fallbackPlate.className = "dish-plate dish-fallback-plate";
    stage.append(fallbackPlate, sceneHost);

    const toolbar = document.createElement("div");
    toolbar.className = "dish-viewer-toolbar";
    viewerStatus = document.createElement("span");
    viewerStatus.className = "dish-viewer-status";
    viewerStatus.textContent = wants3d ? "3D загружается…" : "Визуальная сборка";

    const controls = document.createElement("div");
    controls.className = "dish-viewer-controls";
    [
      ["↶", "Повернуть блюдо влево", -0.32],
      ["↷", "Повернуть блюдо вправо", 0.32]
    ].forEach(([label, ariaLabel, delta]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "dish-viewer-button";
      button.textContent = label;
      button.setAttribute("aria-label", ariaLabel);
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        sceneController?.rotateBy(delta);
      });
      controls.appendChild(button);
    });
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "dish-viewer-button dish-viewer-reset";
    reset.textContent = "Сбросить вид";
    reset.addEventListener("click", (event) => {
      event.stopPropagation();
      sceneController?.resetView();
    });
    controls.appendChild(reset);
    toolbar.append(viewerStatus, controls);
    shell.append(stage, toolbar);
    return shell;
  }

  async function mountScene() {
    if (!wants3d || disposed || !sceneHost || sceneController || sceneMounting) return;
    if (navigator.connection?.saveData) {
      viewerStatus.textContent = "Облегчённый 2D-режим";
      viewerShell?.classList.add("is-fallback-only");
      return;
    }
    sceneMounting = true;
    try {
      const { mountDishScene } = await loadDishSceneModule();
      if (disposed || !sceneHost?.isConnected || sceneController) return;
      sceneController = mountDishScene(sceneHost, { preset: dishVisual.modelPreset });
      sceneController.setSelection(selectedItems());
      viewerShell.classList.add("is-3d-ready");
      viewerStatus.textContent = "Интерактивное 3D • потяните блюдо мышью";
    } catch (error) {
      console.warn("3D-сцена недоступна, используется визуальный 2D-режим.", error);
      viewerShell?.classList.add("is-fallback-only");
      if (viewerStatus) viewerStatus.textContent = "Визуальный 2D-режим";
    } finally {
      sceneMounting = false;
    }
  }

  if (wants3d) viewerShell = createViewerShell();

  if (question.savedAnswer) {
    if (Array.isArray(question.savedAnswer.selectedIngredientIds)) {
      question.savedAnswer.selectedIngredientIds.forEach((itemId) => {
        if (itemMap.has(itemId)) placements[itemId] = selectedZoneId;
      });
    }
    Object.entries(question.savedAnswer.buckets || {}).forEach(([itemId, bucketId]) => {
      if (itemMap.has(itemId) && allowedZoneIds.has(bucketId)) {
        placements[itemId] = bucketId;
      }
    });
  }

  function answerPayload() {
    const selectedIngredientIds = Object.entries(placements)
      .filter(([, zoneId]) => zoneId === selectedZoneId)
      .map(([itemId]) => itemId);
    if (isMatrix) {
      return {
        buckets: Object.fromEntries(
          Object.entries(placements).filter(([, zoneId]) => Boolean(zoneId))
        )
      };
    }
    return { selectedIngredientIds };
  }

  function remember() {
    rememberDraft(question.id, answerPayload());
  }

  function moveItem(itemId, zoneId) {
    if (!itemMap.has(itemId) || (zoneId !== null && !allowedZoneIds.has(zoneId))) return;
    placements[itemId] = zoneId;
    if (zoneId) activeZone = zoneId;
    remember();
    render();
    updateAnswerUi();
    requestAnimationFrame(() => {
      const movedCard = Array.from(
        elements.questionBody.querySelectorAll(".drag-chip[data-item-id]")
      ).find((node) => node.dataset.itemId === itemId);
      const targetZone = zoneId
        ? elements.questionBody.querySelector(`[data-zone-id="${zoneId}"]`)
        : null;
      (movedCard || targetZone)?.focus();
    });
  }

  function createAssemblyZone(zoneId, title, description) {
    const zone = document.createElement("section");
    zone.className = `dish-zone ${zoneId === selectedZoneId ? "dish-plate-zone" : "dish-unused-zone"}${
      activeZone === zoneId ? " is-active" : ""
    }`;
    zone.tabIndex = 0;
    zone.dataset.zoneId = zoneId;
    zone.setAttribute("role", "button");
    zone.setAttribute("aria-pressed", activeZone === zoneId ? "true" : "false");
    zone.setAttribute("aria-label", `${title}. ${description}`);
    zone.addEventListener("click", (event) => {
      if (!event.target.closest(".drag-chip")) {
        activeZone = zoneId;
        render();
      }
    });
    zone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activeZone = zoneId;
        render();
      }
    });
    bindDropZone(zone, question.id, (itemId) => moveItem(itemId, zoneId));

    const heading = document.createElement("div");
    heading.className = "dish-zone-heading";
    const count = Object.values(placements).filter((value) => value === zoneId).length;
    const copy = document.createElement("div");
    const titleNode = document.createElement("strong");
    titleNode.textContent = title;
    const descriptionNode = document.createElement("small");
    descriptionNode.textContent = description;
    copy.append(titleNode, descriptionNode);
    const countNode = document.createElement("span");
    countNode.textContent = String(count);
    heading.append(copy, countNode);
    zone.appendChild(heading);

    if (zoneId === selectedZoneId) {
      const plate = wants3d ? viewerShell : document.createElement("div");
      if (!wants3d) plate.className = "dish-plate";
      const visual = dishVisual;
      if (!wants3d && visual.baseImageUrl) {
        const baseImage = document.createElement("img");
        baseImage.className = "dish-base-image";
        baseImage.src = visual.baseImageUrl;
        baseImage.alt = visual.baseImageAlt || "";
        plate.appendChild(baseImage);
      } else if (!wants3d) {
        const plateLabel = document.createElement("span");
        plateLabel.className = "dish-plate-label";
        plateLabel.textContent = question.dishLabel || "Блюдо";
        plate.appendChild(plateLabel);
      }
      if (!wants3d) Object.entries(placements)
        .filter(([, value]) => value === selectedZoneId)
        .forEach(([itemId], index) => {
          const item = itemMap.get(itemId);
          if (!item || !item.layerImageUrl) return;
          const layer = document.createElement("img");
          layer.className = "dish-layer-image";
          layer.src = item.layerImageUrl;
          layer.alt = "";
          layer.style.zIndex = String(index + 2);
          plate.appendChild(layer);
        });
      zone.appendChild(plate);
    }

    const items = document.createElement("div");
    items.className = "dish-zone-items";
    const placedItems = (question.items || []).filter((item) => placements[item.id] === zoneId);
    if (!placedItems.length) {
      const empty = document.createElement("p");
      empty.className = "drop-slot-empty";
      empty.textContent = zoneId === selectedZoneId
        ? "Перетащите сюда продукт или выберите эту зону и нажмите на карточку."
        : "Сюда можно перенести продукты, которые не используются.";
      items.appendChild(empty);
    } else {
      placedItems.forEach((item) =>
        items.appendChild(
          createChip(item, question.id, {
            onClick: () => moveItem(item.id, null),
            isPlaced: true
          })
        )
      );
    }
    bindDropZone(items, question.id, (itemId) => moveItem(itemId, zoneId));
    zone.appendChild(items);
    return zone;
  }

  function render() {
    elements.questionBody.innerHTML = "";
    const layout = document.createElement("div");
    layout.className = "dish-assembly-layout";

    const visual = question.dishVisual || {};
    if (visual.variantLabel || visual.sourceNote) {
      const context = document.createElement("div");
      context.className = "dish-context-note";
      if (visual.variantLabel) {
        const label = document.createElement("strong");
        label.textContent = visual.variantLabel;
        context.appendChild(label);
      }
      if (visual.sourceNote) {
        const note = document.createElement("span");
        note.textContent = visual.sourceNote;
        context.appendChild(note);
      }
      layout.appendChild(context);
    }

    const bank = document.createElement("section");
    bank.className = "dish-bank";
    const freeItems = (question.items || []).filter((item) => !placements[item.id]);
    const bankHeading = document.createElement("div");
    bankHeading.className = "dish-zone-heading";
    const bankHeadingCopy = document.createElement("div");
    const bankTitle = document.createElement("strong");
    bankTitle.textContent = "Карточки продуктов";
    const bankHint = document.createElement("small");
    bankHint.textContent = "Перетащите или нажмите на карточку";
    bankHeadingCopy.append(bankTitle, bankHint);
    const bankCount = document.createElement("span");
    bankCount.textContent = String(freeItems.length);
    bankHeading.append(bankHeadingCopy, bankCount);
    bank.appendChild(bankHeading);
    const bankItems = document.createElement("div");
    bankItems.className = "dish-bank-items";
    if (!freeItems.length) {
      const empty = document.createElement("p");
      empty.className = "drop-slot-empty";
      empty.textContent = "Все карточки распределены.";
      bankItems.appendChild(empty);
    } else {
      freeItems.forEach((item) =>
        bankItems.appendChild(
          createChip(item, question.id, {
            onClick: () => moveItem(item.id, activeZone)
          })
        )
      );
    }
    bindDropZone(bankItems, question.id, (itemId) => moveItem(itemId, null));
    bank.appendChild(bankItems);

    const zones = document.createElement("div");
    zones.className = "dish-zones";
    zones.appendChild(createAssemblyZone(selectedZoneId, selectedZoneLabel, "Компоненты, которые входят в состав"));
    if (isMatrix) {
      zones.appendChild(createAssemblyZone(ignoredZoneId, ignoredZoneLabel, "Лишние компоненты"));
    }
    layout.append(bank, zones);
    elements.questionBody.appendChild(layout);
    updateDishViewer();
    if (wants3d && !sceneController) requestAnimationFrame(mountScene);
  }

  render();
  return {
    getAnswer: answerPayload,
    dispose() {
      disposed = true;
      sceneController?.dispose();
      sceneController = null;
    }
  };
}

function readStoryDraft(questionId) {
  if (!state.attempt?.story) return null;
  try { return JSON.parse(localStorage.getItem(`nko_story_draft_v2_${state.attempt.id}_${questionId}`) || 'null'); } catch { return null; }
}

function renderQuestion(question) {
  window.RestaurantLayout?.beforeQuestion();
  state.questionController?.dispose?.();
  elements.questionBody.innerHTML = "";
  state.questionController = null;

  if (!question) {
    elements.questionPrompt.textContent = "Вопрос не загружен";
    elements.questionPoints.textContent = formatPoints(0);
    hideMessage(elements.questionCase);
    elements.questionNote.classList.add("hidden");
    return;
  }

  const hydratedQuestion = {
    ...question,
    savedAnswer:
      question.savedAnswer ||
      queuedAnswerForQuestion(question.id) ||
      state.localDrafts[question.id] ||
      readStoryDraft(question.id) ||
      state.attempt.currentDraft ||
      null
  };

  elements.questionPrompt.textContent = hydratedQuestion.prompt;
  elements.questionPoints.textContent = formatPoints(hydratedQuestion.maxScore);

  if (hydratedQuestion.caseTitle) {
    showMessage(
      elements.questionCase,
      `${hydratedQuestion.caseTitle} • вопрос ${hydratedQuestion.caseOrder} из ${hydratedQuestion.caseTotal}`,
      "success"
    );
  } else if (hydratedQuestion.scenario) {
    showMessage(elements.questionCase, hydratedQuestion.scenario, "success");
  } else {
    hideMessage(elements.questionCase);
  }

  const isInteractive = ["sequence_drag", "bucket_sort", "ingredient_matrix", "dish_assembly"].includes(
    hydratedQuestion.type
  );
  const interactionHint =
    hydratedQuestion.interactionMode === "country_match" ? "" : hydratedQuestion.type === "sequence_drag"
      ? "Можно не только перетаскивать мышью, но и выбрать шаг кликом, а затем нажать на карточку."
      : isInteractive
        ? "Можно не только перетаскивать мышью, но и выбрать нужную зону кликом, а затем нажать на карточку."
        : "";
  const noteText = [hydratedQuestion.note, interactionHint].filter(Boolean).join(" ");

  if (noteText) {
    elements.questionNote.textContent = noteText;
    elements.questionNote.classList.remove("hidden");
  } else {
    elements.questionNote.classList.add("hidden");
  }

  elements.questionCard.classList.remove("question-enter");
  void elements.questionCard.offsetWidth;
  elements.questionCard.classList.add("question-enter");

  if (hydratedQuestion.type === "final_kitchen") {
    state.questionController = window.T5FinalKitchen.create({
      mount: elements.questionBody, question: hydratedQuestion, attemptId: state.attempt.id,
      inlineIntro: Boolean(state.attempt.story),
      presentationMode: window.RestaurantLayout?.enabled(state.attempt) ? 'restaurant' : 'standard',
      submitButton: elements.submitAnswer,
      onPhase: (phase) => {
        elements.attemptSection.classList.toggle("is-t5-intro", phase === "intro");
        elements.attemptSection.classList.toggle("is-t5-choice", phase === "choice");
      },
      onChange: (answer) => {
        rememberDraft(hydratedQuestion.id, answer);scheduleDraftSave();
        if (!hasPendingAnswers() && !state.isSubmittingAnswer && !state.isFinishingAttempt) {
          setAttemptSaveStatus(answer.selectedIngredientIds?.length ? "Состав ещё не отправлен" : hydratedQuestion.selectedDish ? "Выберите компоненты" : "Выберите блюдо", "idle");
          setAttemptSyncMeta(isClusterEdition(state.attempt.story) || hydratedQuestion.teacherDemo ? "Завершите сборку и нажмите «Подать»." : hydratedQuestion.presentationVersion === 4 ? "Завершите сборку и нажмите «Подать». Сохранённый выбор учтётся и по окончании минуты." : "Черновик не является ответом. Запись подтверждает сервер.", { routine: hydratedQuestion.presentationVersion === 4 });
        }
        refreshAttemptControls(); updateExamCockpit();
      },
      lockDish: async (dishId) => {
        if (state.isSelectingDish || state.examGuardActive) throw new Error("Вернитесь в защищённый режим и повторите подтверждение.");
        const attemptId = state.attempt.id, questionId = hydratedQuestion.id;
        state.isSelectingDish = true; refreshAttemptControls();
        setAttemptSaveStatus("Подтверждаем выбор блюда…", "pending");
        try {
          const data = await requestWithRetry(() => api(`/api/public/attempts/${attemptId}/dish-selection`, {
            method: "POST", body: JSON.stringify({ questionId, dishId })
          }), { attempts: 2, pauseMs: 1000 });
          if (state.attempt?.id === attemptId) {
            applyAttemptState(data);
            setAttemptSaveStatus("Выбор блюда закреплён. Соберите четыре компонента.", "idle");
            setAttemptSyncMeta("Состав станет ответом только после подтверждения.");
            elements.questionBody.querySelector(".t5-component")?.focus({ preventScroll: true });
          }
        } catch (error) {
          // A response can be lost after the server has already fixed the dish.
          // Resynchronize before inviting a retry or a second-tab replacement.
          try {
            const current = await api(`/api/public/attempts/${attemptId}/current`);
            if (state.attempt?.id === attemptId && (current.currentQuestion?.id !== questionId || current.currentQuestion?.selectedDish)) {
              applyAttemptState(current); return;
            }
          } catch { /* Preserve the choice dialog; no optimistic selection. */ }
          setAttemptSaveStatus("Выбор не подтверждён. Повторите отправку.", "warning");
          throw new Error(formatApiError(error));
        } finally {
          state.isSelectingDish = false; refreshAttemptControls();
        }
      }
    });
  } else if (hydratedQuestion.type === "dish_detective") {
    state.questionController = window.T3Detective.create({
      mount: elements.questionBody, question: hydratedQuestion, attemptId: state.attempt.id,
      inlineIntro: Boolean(state.attempt.story),
      presentationMode: window.RestaurantLayout?.enabled(state.attempt) ? 'restaurant' : 'standard',
      submitButton: elements.submitAnswer,
      onPhase: (intro) => elements.attemptSection.classList.toggle("is-t3-intro", intro),
      onChange: (answer) => {
        rememberDraft(hydratedQuestion.id, answer);scheduleDraftSave();
        refreshAttemptControls(); updateExamCockpit();
      }
    });
  } else if (hydratedQuestion.interactionMode === "guest_order") {
    state.questionController = window.T4GuestOrder.create({
      mount: elements.questionBody, question: hydratedQuestion, attemptId: state.attempt.id,
      inlineIntro: Boolean(state.attempt.story),
      presentationMode: window.RestaurantLayout?.enabled(state.attempt) ? 'restaurant' : 'standard',
      submitButton: elements.submitAnswer,
      onPhase: (intro) => elements.attemptSection.classList.toggle("is-t4-intro", intro),
      onChange: (answer) => {
        rememberDraft(hydratedQuestion.id, answer);scheduleDraftSave();
        if (!hasPendingAnswers() && !state.isSubmittingAnswer && !state.isFinishingAttempt) {
          setAttemptSaveStatus(answer.selectedOptionId ? "Заказ ещё не отправлен" : "Выберите блюдо", "idle");
          setAttemptSyncMeta(isClusterEdition(state.attempt.story) ? "Нажмите «Подтвердить заказ» до окончания времени." : state.attempt.teacherDemo ? "Выбор сохраняется автоматически до подтверждения." : "Выбор сохраняется автоматически; его можно изменить до конца минуты или подтвердить сейчас.");
        }
        refreshAttemptControls(); updateExamCockpit();
      }
    });
  } else if (hydratedQuestion.type === "single_choice") {
    state.questionController = renderSingleChoice(hydratedQuestion);
  } else if (hydratedQuestion.type === "sequence_drag") {
    state.questionController = renderSequenceDrag(hydratedQuestion);
  } else if (hydratedQuestion.type === "bucket_sort") {
    if (hydratedQuestion.interactionMode === "country_match") {
      state.questionController = window.T2CountryMatch.create({
        mount: elements.questionBody, question: hydratedQuestion, attemptId: state.attempt.id,
      inlineIntro: Boolean(state.attempt.story),
        presentationMode: window.RestaurantLayout?.enabled(state.attempt) ? 'restaurant' : 'standard',
        onChange: (answer) => {
          rememberDraft(hydratedQuestion.id, answer);scheduleDraftSave();
          refreshAttemptControls(); updateExamCockpit();
        }
      });
    } else state.questionController = renderBucketController(hydratedQuestion);
  } else if (
    hydratedQuestion.type === "ingredient_matrix" ||
    hydratedQuestion.type === "dish_assembly"
  ) {
    state.questionController = renderDishAssembly(hydratedQuestion);
  } else {
    const unsupported = document.createElement("div");
    unsupported.className = "message error";
    unsupported.textContent = "Этот тип вопроса не поддерживается интерфейсом.";
    elements.questionBody.appendChild(unsupported);
  }

  updateExamCockpit();
}

function renderTourBriefing() {
  window.RestaurantLayout?.result();
  state.questionController?.dispose?.();state.questionController=null;
  disableExamMode();
  const info=state.attempt.tourBriefing;
  elements.prestartSection.classList.add('hidden');elements.resultSection.classList.add('hidden');elements.attemptSection.classList.add('hidden');
  elements.briefingSection.classList.remove('hidden');
  document.getElementById('tour-briefing-code').textContent=`Перед туром ${state.attempt.currentTour.order} из 5`;
  elements.briefingTitle.textContent=info.title;
  document.getElementById('tour-briefing-description').textContent=info.description;
  const list=document.getElementById('tour-briefing-steps');list.replaceChildren();
  for(const text of info.instructions){const item=document.createElement('li');item.textContent=text;list.append(item);}
  document.getElementById('tour-briefing-meta').textContent=`Заданий: ${info.questionCount} · На каждое — ${state.attempt.teacherDemo ? "без таймера" : info.questionTimeLimitSeconds ? info.questionTimeLimitSeconds + " с" : "по таймеру"} · Максимум: ${info.maxScore} баллов`;
  elements.tourStart.disabled=false;hideMessage(elements.briefingMessage);
  let receiptNode=document.getElementById('station-saved-receipt');
  if(receiptNode)receiptNode.remove();
  document.querySelector(".tour-pause-note").textContent = state.attempt.teacherDemo ? (info.stationTransition ? "Следующая станция откроется по кнопке «Продолжить»." : "Прочитайте инструкцию и начните тур.") : info.stationTransition ? "Отсчёт следующей станции начнётся после кнопки «Продолжить». Можно спокойно посмотреть сохранённый состав." : "Таймеры на паузе. Прочитайте инструкцию без спешки. Отсчёт начнётся после кнопки «Начать тур».";
  elements.tourStart.textContent=info.stationTransition?'Продолжить':'Начать тур';
  if(info.stationTransition){
    document.getElementById('tour-briefing-code').textContent='Между подачами';
    elements.briefingTitle.textContent=info.previousQuestionTimedOut?'Время станции истекло':'Подача сохранена';
    document.getElementById('tour-briefing-description').textContent='Посмотрите сохранённый состав. Следующая станция начнётся после нажатия «Продолжить».';
    list.replaceChildren();
    document.getElementById('tour-briefing-meta').textContent='Следующая станция пока не началась.';
    const receipt=state.attempt.dishService;
    if(receipt){receiptNode=document.createElement('section');receiptNode.id='station-saved-receipt';
      const title=document.createElement('h3');title.textContent=receipt.dishTitle;receiptNode.append(title);
      const composition=document.createElement('p');composition.textContent=(receipt.composition||[]).join(' · ');receiptNode.append(composition);
      const picture=receipt.serving?.imageUrl||receipt.photos?.[0]?.imageUrl;
      if(picture){const image=document.createElement('img');image.src=picture;image.alt='Сохранённая подача участника';image.style.cssText='display:block;max-width:100%;max-height:280px;object-fit:contain;margin:16px auto';receiptNode.append(image);}
      elements.tourStart.before(receiptNode);
    }
  }
  window.OlympiadStory?.chapter(state.attempt);
  saveTimingSnapshot(state.attempt);refreshNavigationState();
  requestAnimationFrame(()=>{elements.briefingSection.scrollIntoView({block:'start',behavior:'instant'});elements.briefingTitle.focus({preventScroll:true});});
}

async function startTour() {
  if(state.isStartingTour||!state.attempt?.tourBriefing)return;
  const id=state.attempt.id,tourId=state.attempt.tourBriefing.tourId;
  state.isStartingTour=true;elements.tourStart.disabled=true;hideMessage(elements.briefingMessage);
  try{
    if(!await requestExamFullscreen({silent:true}))throw new Error('Разрешите полноэкранный режим и нажмите «'+(state.attempt?.tourBriefing?.stationTransition?'Продолжить':'Начать тур')+'». Таймеры пока на паузе.');
    const attempt=await requestWithRetry(()=>api(`/api/public/attempts/${id}/tour/start`,{method:'POST',body:JSON.stringify({tourId,fromQuestionId:state.attempt.tourBriefing.fromQuestionId})}),{attempts:2,pauseMs:500});
    applyAttemptState(attempt);startTimers();
  }catch(error){showMessage(elements.briefingMessage,formatApiError(error),'error');}
  finally{state.isStartingTour=false;elements.tourStart.disabled=false;}
}

function prepareRepeat() {
  if(!state.attempt?.story?.repeatAllowed)return;
  state.retakeOf=state.attempt.id;state.participant=state.attempt.participant;
  state.activeAttemptId='';state.attempt=null;state.draftSavedKey='';stopTimers();disableExamMode();
  elements.briefingSection.classList.add('hidden');elements.resultSection.classList.add('hidden');elements.attemptSection.classList.add('hidden');
  elements.prestartSection.classList.remove('hidden');
  elements.startAttempt.dataset.lockReason='';elements.startAttempt.textContent='Пройти ещё раз';
  elements.startConsent.checked=false;renderParticipant();refreshNavigationState();
  showMessage(elements.prestartMessage,'Новая попытка получит отдельный результат. Прежние ответы и свидетельство сохранены.','success');
  scrollToSection(elements.prestartSection);
}

function scheduleDraftSave() {
  clearTimeout(state.draftTimer);
  if (isClusterEdition(state.attempt?.story) && state.attempt?.status === 'in_progress') {
    const payload = state.questionController?.getAnswer?.();
    if (payload && !state.isSubmittingAnswer && !state.isFinishingAttempt && !hasPendingAnswers()) {
      setAttemptSaveStatus(hasMeaningfulAnswer(payload) ? 'Черновик · ждёт подтверждения' : 'Ответ ещё не выбран', 'idle');
    }
    return;
  }
  if(!state.attempt?.autoSaveDrafts||state.attempt?.tourBriefing||state.attempt.status!=='in_progress')return;
  const payload=state.questionController?.getAnswer?.();
  if(payload&&state.draftSavedKey!==state.attempt.id+state.attempt.currentQuestion?.id+JSON.stringify(payload))setAttemptSaveStatus(hasMeaningfulAnswer(payload)?'Сохраняем выбор…':'Ответ ещё не выбран',hasMeaningfulAnswer(payload)?'pending':'idle');
  state.draftTimer=setTimeout(()=>saveServerDraft(),250);
}

async function saveServerDraft() {
  if(state.draftSaving||state.pendingFlushInFlight||state.isSubmittingAnswer||!state.attempt?.autoSaveDrafts||state.attempt.tourBriefing||state.attempt.status!=='in_progress')return;
  const question=state.attempt.currentQuestion,payload=state.questionController?.getAnswer?.();
  if(!question||!payload)return;
  const key=state.attempt.id+question.id+JSON.stringify(payload);
  if(key===state.draftSavedKey)return;
  captureCurrentDraft();state.draftSaving=true;
  try{
    state.draftSavePromise=api(`/api/public/attempts/${state.attempt.id}/draft`,{method:'POST',body:JSON.stringify({questionId:question.id,answerPayload:payload})});
    await state.draftSavePromise;
    state.draftSavedKey=key;
    if(state.attempt?.currentQuestion?.id===question.id&&JSON.stringify(state.questionController?.getAnswer?.())===JSON.stringify(payload))setAttemptSaveStatus(hasMeaningfulAnswer(payload)?state.attempt.teacherDemo?'Выбор сохранён на сервере. Подтвердите ответ, чтобы продолжить.':'Выбор сохранён на сервере. Можно изменить до конца минуты.':'Ответ ещё не выбран',hasMeaningfulAnswer(payload)?'success':'idle');
  }catch(error){
    if(![409,422].includes(error.status))setAttemptSaveStatus('Выбор остаётся в открытой странице. Ожидаем связь с сервером.','warning');
  }finally{state.draftSaving=false;state.draftSavePromise=null;}
}

function renderAttempt() {
  if(state.attempt?.tourBriefing){renderTourBriefing();return;}
  elements.briefingSection.classList.add('hidden');
  window.RestaurantLayout?.beforeQuestion();
  const attempt = state.attempt;
  const currentTour = attempt.currentTour;
  const currentQuestion = attempt.currentQuestion;
  elements.attemptSection.classList.toggle("is-t2", currentQuestion?.interactionMode === "country_match");
  elements.attemptSection.classList.toggle("is-t3", currentQuestion?.type === "dish_detective");
  elements.attemptSection.classList.toggle("is-t4", currentQuestion?.interactionMode === "guest_order");
  elements.attemptSection.classList.toggle("is-t5", currentQuestion?.type === "final_kitchen");

  renderParticipant();
  saveTimingSnapshot(attempt);
  enableExamMode();

  elements.prestartSection.classList.add("hidden");
  elements.resultSection.classList.add("hidden");
  elements.attemptSection.classList.remove("hidden");
  refreshNavigationState();

  elements.progressGlobal.textContent = `Вопрос ${attempt.progress.currentQuestionIndex} из ${attempt.progress.totalQuestions}`;
  elements.progressGlobalFill.style.width = `${
    (attempt.progress.currentQuestionIndex / Math.max(1, attempt.progress.totalQuestions)) * 100
  }%`;
  if (currentTour) {
    elements.progressTour.textContent = currentQuestion?.type === "final_kitchen"
      ? `Станция ${attempt.progress.tourQuestionIndex} из ${attempt.progress.tourQuestionCount}`
      : currentQuestion?.interactionMode === "guest_order"
      ? `Заказ ${attempt.progress.tourQuestionIndex} из ${attempt.progress.tourQuestionCount}`
      : currentQuestion?.type === "dish_detective" || currentQuestion?.interactionMode === "country_match"
      ? `Задание ${attempt.progress.tourQuestionIndex} из ${attempt.progress.tourQuestionCount}`
      : currentQuestion?.imageUrl && currentTour.code === "T1"
      ? `Вопрос ${attempt.progress.tourQuestionIndex} из ${attempt.progress.tourQuestionCount}`
      : `${currentTour.code} • вопрос ${attempt.progress.tourQuestionIndex} из ${attempt.progress.tourQuestionCount}`;
    elements.progressTourFill.style.width = `${
      (attempt.progress.tourQuestionIndex / Math.max(1, attempt.progress.tourQuestionCount)) * 100
    }%`;
    elements.tourCode.textContent = currentQuestion?.interactionMode === "country_match"
      ? "Тур 2 · Кухни мира"
      : currentQuestion?.imageUrl && currentTour.code === "T1"
      ? "Тур 1 · Узнай блюдо" : currentTour.code;
    elements.tourTitle.textContent = currentQuestion?.type === "final_kitchen"
      ? "Тур 5 · Финальная кухня"
      : currentQuestion?.interactionMode === "guest_order"
      ? "Тур 4 · Собери заказ гостя"
      : currentQuestion?.type === "dish_detective"
      ? "Тур 3 · Кулинарный детектив"
      : currentQuestion?.interactionMode === "country_match"
      ? "Сопоставьте блюда со странами" : currentTour.title;
    elements.tourDescription.textContent = currentQuestion?.type === "final_kitchen"
      ? ""
      : currentQuestion?.type === "dish_detective"
      ? "Определите блюдо по подсказкам"
      : currentQuestion?.interactionMode === "country_match"
      ? "" : currentTour.description || "";
    elements.tourLimit.textContent = formatLimitMinutes(currentTour.timeLimitMinutes);
  } else {
    elements.progressTour.textContent = "Тур завершён";
    elements.tourCode.textContent = "FIN";
    elements.tourTitle.textContent = "Олимпиада завершена";
    elements.tourDescription.textContent = "";
    elements.tourLimit.textContent = "0 минут";
    elements.progressTourFill.style.width = "100%";
  }

  window.OlympiadStory?.chapter(attempt);
  renderQuestion(currentQuestion);
  window.RestaurantLayout?.mount(attempt);
  renderJourneyMap();
  refreshAttemptControls();
  updateExamCockpit();
}

function renderCertificate(attempt, scoresVisible) {
  const score = attempt?.summary?.totalFinalScore;
  const maxScore = attempt?.summary?.totalMaxScore;
  const participant = attempt?.participant;
  const available = typeof attempt?.certificateAvailable === "boolean" ? attempt.certificateAvailable : Boolean(
    attempt?.status !== "in_progress" &&
    scoresVisible &&
    Number.isFinite(score) &&
    Number.isFinite(maxScore) &&
    participant?.fullName &&
    attempt?.finishedAt
  );

  elements.certificateSection.classList.toggle("hidden", !available);
  elements.certificateOpen.disabled = !available;
  const degree = attempt?.diplomaDegree;
  elements.diplomaOpen.classList.toggle('hidden', !available || !degree);
  if (degree) elements.diplomaOpen.textContent = `Диплом ${degree} степени`;

  const heading = document.getElementById("certificate-heading");
  const description = elements.certificateSection.querySelector(".certificate-actions p");
  if (attempt?.demonstration && attempt.teacherDemo) {
    heading.textContent = "Ваш демосертификат";
    elements.certificateOpen.textContent = "Конструктор сертификата";
    description.textContent = "Впишите своё ФИО и ФИО наставника. Сертификат можно сохранить как PDF.";
    elements.resultTitle.closest(".result-head").after(elements.certificateSection);
  } else if (attempt?.story) {
    heading.textContent = attempt.demonstration ? "Демонстрационный образец сертификата" : "Ваше свидетельство об участии";
    elements.certificateOpen.textContent = attempt.demonstration ? "Открыть образец" : "Открыть свидетельство";
    description.textContent = attempt.demonstration
      ? "Пробное прохождение завершено. Образец с демонстрационными баллами можно сохранить как PDF. Он не подтверждает участие в официальной олимпиаде."
      : "В свидетельстве указаны ваши баллы из 150. Документ можно сохранить как PDF.";
  }
  elements.certificateSection.querySelector('.completion-feedback')?.classList.toggle('hidden', Boolean(attempt?.demonstration || isClusterEdition(attempt?.story)));
}

function renderResult() {
  elements.briefingSection.classList.add('hidden');
  const repeatAllowed=Boolean(state.attempt?.story?.repeatAllowed);
  elements.repeatAttempt.classList.toggle('hidden',!repeatAllowed);
  document.getElementById('repeat-note').classList.toggle('hidden',!repeatAllowed);
  window.RestaurantLayout?.result();
  if (state.attempt?.status !== "in_progress" && state.questionController?.isFinalKitchen) {
    state.questionController.dispose(); state.questionController = null;
  }
  const summary = state.attempt.summary;
  const scoresVisible = Number.isFinite(summary.totalFinalScore);
  disableExamMode();
  elements.prestartSection.classList.add("hidden");
  elements.attemptSection.classList.add("hidden");
  elements.resultSection.classList.remove("hidden");
  refreshNavigationState();
  updateExamCockpit();
  elements.resultTours.innerHTML = "";

  if (elements.resultEyebrow) {
    elements.resultEyebrow.textContent = "Маршрут завершён";
  }

  if (elements.resultAward) {
    elements.resultAward.textContent = scoresVisible ? "Сертификат участника" : "Итог сохранён";
    elements.resultAward.className = "result-award neutral";
  }

  if (!scoresVisible) {
    elements.resultTitle.textContent = "Попытка завершена";
    elements.resultSubtitle.textContent =
      "Попытка завершена, результат сохранён в облаке. Организатор увидит итоговый балл и статус в панели управления.";
  } else {
    elements.resultTitle.textContent = `Ваш результат: ${summary.totalFinalScore} из ${summary.totalMaxScore}`;
    elements.resultSubtitle.textContent = state.attempt.teacherDemo
      ? "Ответы сохранены."
      : "Ответы сохранены. Это тестовый результат; сертификат участника доступен ниже.";
  }

  renderResultOverview(summary, state.attempt, scoresVisible);
  renderResultNextSteps(scoresVisible);
  renderCertificate(state.attempt, scoresVisible);

  (summary.tourScores || []).forEach((tour) => {
    const card = document.createElement("div");
    card.className = "result-card";
    const code = document.createElement("strong");
    code.textContent = tour.code;
    const title = document.createElement("span");
    title.textContent = tour.title;
    const score = document.createElement("b");
    score.textContent = tour.finalScore === null ? "результат скрыт" : `${tour.finalScore} / ${tour.maxScore}`;
    const note = document.createElement("small");
    note.textContent = tour.finalScore === null
      ? "Баллы по туру увидит организатор."
      : "Баллы рассчитаны автоматически.";
    card.append(code, title, score, note);
    elements.resultTours.appendChild(card);
  });

  window.OlympiadStory?.result(state.attempt,api,()=>syncAttempt(true));
  refreshAttemptControls();
  renderJourneyMap();
  setAttemptSaveStatus("Финиш принят. Результат сохранён в облаке.", "success");
  setAttemptSyncMeta(
    `Итог записан: ${formatDateTime(state.attempt.finishedAt || new Date())}`
  );
  updateExamCockpit();
  requestAnimationFrame(() => scrollToSection(elements.resultSection));
}

function canSoftSyncAttempt(nextAttempt) {
  if (!state.attempt || !nextAttempt) {
    return false;
  }

  if (state.attempt.status !== "in_progress" || nextAttempt.status !== "in_progress") {
    return false;
  }
  if (Boolean(state.attempt.story?.decorationsDisabled) !== Boolean(nextAttempt.story?.decorationsDisabled)) return false;

  const currentQuestionId =
    state.attempt.currentQuestion && state.attempt.currentQuestion.id;
  const nextQuestionId = nextAttempt.currentQuestion && nextAttempt.currentQuestion.id;

  if (!currentQuestionId || currentQuestionId !== nextQuestionId) {
    return false;
  }
  if (state.attempt.currentQuestion?.type === "final_kitchen" &&
      state.attempt.currentQuestion.selectedDish?.id !== nextAttempt.currentQuestion?.selectedDish?.id) return false;

  if (
    state.attempt.progress.currentQuestionIndex !== nextAttempt.progress.currentQuestionIndex ||
    state.attempt.progress.tourQuestionIndex !== nextAttempt.progress.tourQuestionIndex
  ) {
    return false;
  }

  return true;
}

function describeAttemptTransition(previousAttempt, nextAttempt) {
  if(nextAttempt?.tourBriefing)return 'Ответы предыдущего тура сохранены. Прочитайте пояснение и начните следующий тур, когда будете готовы.';
  if (!nextAttempt) {
    return "";
  }
  if(previousAttempt?.timing?.questionLimitSeconds&&previousAttempt.currentStepIndex!==nextAttempt.currentStepIndex&&nextAttempt.progress.answeredCount===previousAttempt.progress.answeredCount){
    if (isClusterEdition(previousAttempt.story)) return nextAttempt.status === 'in_progress'
      ? 'Время вышло. Черновик не засчитан. Открыто следующее задание.'
      : 'Время вышло. В итог вошли подтверждённые ответы.';
    return nextAttempt.status==='in_progress'?'Время на задание истекло. Сохранённый на сервере выбор учтён; открыто следующее задание.':'Время завершилось. Неподтверждённые ответы не записаны; ранее сохранённые ответы учтены.';
  }

  if (!previousAttempt && nextAttempt.status === "in_progress" && nextAttempt.currentTour) {
    return `Старт ${nextAttempt.currentTour.code}: маршрут открыт, можно отвечать.`;
  }

  if (
    previousAttempt &&
    previousAttempt.status === "in_progress" &&
    nextAttempt.status !== "in_progress"
  ) {
    if (previousAttempt.currentQuestion?.type === "final_kitchen" &&
        (nextAttempt.answerReceipt?.saved === false || nextAttempt.progress.answeredCount === previousAttempt.progress.answeredCount)) {
      return "Маршрут завершён. Сохранённый выбор компонентов учтён; прежние ответы сохранены.";
    }
    return "Маршрут завершен. Итог сохранен в облаке.";
  }

  if (nextAttempt.status !== "in_progress" || !nextAttempt.currentTour) {
    return "";
  }

  const previousTourId = previousAttempt && previousAttempt.currentTour ? previousAttempt.currentTour.id : "";
  const nextTourId = nextAttempt.currentTour.id;

  if (previousTourId && previousTourId !== nextTourId) {
    if (previousAttempt.currentQuestion?.interactionMode === "country_match") {
      return "Тур 2 завершён · Ответы сохранены";
    }
    if (previousAttempt.currentQuestion?.interactionMode === "guest_order") {
      if (nextAttempt.answerReceipt?.saved === false || nextAttempt.progress.answeredCount === previousAttempt.progress.answeredCount) {
        return "Время тура 4 истекло. Переходим к туру 5.";
      }
      return "Тур 4 завершён. Ответы сохранены";
    }
    return `Старт ${nextAttempt.currentTour.code}: ${nextAttempt.currentTour.title}.`;
  }

  const previousQuestionIndex =
    previousAttempt && previousAttempt.progress ? previousAttempt.progress.currentQuestionIndex : 0;
  const nextQuestionIndex = nextAttempt.progress ? nextAttempt.progress.currentQuestionIndex : 0;

  if (previousQuestionIndex && previousQuestionIndex !== nextQuestionIndex) {
    if (nextAttempt.currentQuestion?.type === "final_kitchen") return `Станция ${nextAttempt.progress.tourQuestionIndex} из 3.`;
    return `${nextAttempt.currentTour.code}: вопрос ${nextAttempt.progress.tourQuestionIndex} из ${nextAttempt.progress.tourQuestionCount}.`;
  }

  return "";
}

function applyAttemptState(attempt, options = {}) {
  const previousAttempt = state.attempt;
  const preserveQuestionRender =
    options.preserveQuestionRender && canSoftSyncAttempt(attempt);
  const transitionMessage = preserveQuestionRender
    ? ""
    : describeAttemptTransition(previousAttempt, attempt);
  state.attempt = attempt;
  rememberRecoveryReference();
  if (attempt?.id) state.activeAttemptId = attempt.id;
  const syncService = () => {
    if(isClusterEdition(attempt?.story)||attempt?.tourBriefing||(attempt?.story&&attempt.status!=='in_progress')){window.T5DishService?.hideInline();return;}
    window.T5DishService?.sync(attempt, () => {
      refreshAttemptControls();
      if (state.attempt?.status === 'in_progress') elements.questionBody.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
      else elements.certificateOpen?.focus({ preventScroll: true });
    });
  };
  attachPendingQueue(attempt);
  attachIntegrityQueue(attempt);
  if (!attempt) {
    disableExamMode();
    setParticipantShellState();
    return;
  }

  if (attempt.status === "in_progress") {
    enableExamMode();
    if (preserveQuestionRender) {
      saveTimingSnapshot(attempt);
      setParticipantShellState();
      updateJourneyProgress();
      syncService();
      refreshAttemptControls();
      return;
    }
    renderAttempt();
  } else {
    stopTimers();
    disableExamMode();
    renderResult();
  }
  syncService();
  refreshAttemptControls();

  if (transitionMessage && attempt.status === "in_progress") {
    showQuestionTransition(transitionMessage);
  }

  setParticipantShellState();

  if(!preserveQuestionRender&&isMobileExamBrowser()&&attempt.status==='in_progress'&&attempt.currentQuestion?.type!=='dish_detective'){
    const questionId=attempt.currentQuestion?.id;
    requestAnimationFrame(()=>{if(state.attempt?.currentQuestion?.id===questionId)elements.attemptSection.scrollIntoView({block:'start',behavior:'instant'});});
  }

  if (attempt.status === "in_progress" && hasPendingAnswers() && !state.pendingFlushInFlight) {
    setAttemptSyncMeta("Найдены локально сохранённые ответы. Догружаем их в облако.");
    flushPendingAnswers();
  }
}

function updateTimers() {
  if(state.attempt?.tourBriefing)return;
  if(state.attempt?.autoSaveDrafts)saveServerDraft();
  if (state.attempt?.teacherDemo || !state.timingSnapshot) {
    return;
  }

  const elapsed = Date.now() - state.timingSnapshot.syncedAt;
  const totalRemaining = Math.max(0, state.timingSnapshot.totalRemainingMs - elapsed);
  const tourRemaining = Math.max(0, state.timingSnapshot.tourRemainingMs - elapsed);

  elements.timerTotal.textContent = formatTime(totalRemaining);
  const hasQuestionClock=state.timingSnapshot.questionRemainingMs!==null;
  const questionRemaining=hasQuestionClock?Math.max(0,state.timingSnapshot.questionRemainingMs-elapsed):null;
  elements.timerTourBox.querySelector('span').textContent=hasQuestionClock?'На это задание':'Лимит текущего тура';
  elements.timerTour.textContent = formatTime(hasQuestionClock?questionRemaining:tourRemaining);
  toneTimerBox(elements.timerTotalBox, totalRemaining);
  toneTimerBox(elements.timerTourBox, tourRemaining);
  if(hasQuestionClock){elements.timerTourBox.classList.toggle('critical',questionRemaining<=5000);elements.timerTourBox.classList.toggle('warning',questionRemaining>5000&&questionRemaining<=15000);}
  updateExamCockpit();

  if ((totalRemaining === 0 || tourRemaining === 0 || questionRemaining === 0) && !state.syncingAfterTimeout) {
    state.syncingAfterTimeout = true;
    const selectedGuestDraft = state.attempt?.currentQuestion?.interactionMode === "guest_order" &&
      hasMeaningfulAnswer(state.questionController?.getAnswer?.()) && !state.isSubmittingAnswer && !state.isFinishingAttempt;
    const completeKitchenDraft = state.attempt?.currentQuestion?.type === "final_kitchen" &&
      state.questionController?.isComplete?.() && !state.isSubmittingAnswer && !state.isFinishingAttempt && !state.isSelectingDish;
    // Flush this exact scoped choice through the existing queue. Server deadlines
    // still decide acceptance; a rejected late choice must never be called saved.
    (!hasQuestionClock&&(selectedGuestDraft || completeKitchenDraft) ? submitAnswer() : syncAttempt(true)).finally(() => {
      state.syncingAfterTimeout = false;
    });
  }
}

function stopTimers() {
  clearInterval(state.timerInterval);
  clearInterval(state.syncInterval);
  state.timerInterval = null;
  state.syncInterval = null;
}

function startTimers() {
  stopTimers();
  updateTimers();
  state.timerInterval = setInterval(updateTimers, 1000);
  state.syncInterval = setInterval(() => syncAttempt(true), 30000);
}

async function syncAttempt(silent = false) {
  if (
    !state.attempt ||
    state.isSubmittingAnswer ||
    state.isSelectingDish ||
    state.isFinishingAttempt ||
    state.syncInFlight ||
    state.pendingFlushInFlight ||
    hasPendingAnswers()
  ) {
    return;
  }

  state.syncInFlight = true;
  try {
    captureCurrentDraft();
    const data = await api(`/api/public/attempts/${state.attempt.id}/current`);
    applyAttemptState(data, { preserveQuestionRender: true });
    if (data.status === "in_progress") {
      updateTimers();
    }
    setAttemptSyncMeta(`Обновлено: ${formatDateTime(new Date())}`, { routine: true });
    if (!silent && !state.isSubmittingAnswer && !state.isFinishingAttempt) {
      setAttemptSaveStatus("Данные обновлены", "success");
    }
  } catch (error) {
    const message = formatApiError(error);
    setAttemptSyncMeta(`Проверка связи: ${message}`);
      setAttemptSaveStatus(silent ? "Связь нестабильна" : "Не удалось обновить данные", silent ? "warning" : "error");
    if (!silent) {
      showMessage(elements.attemptMessage, message, "error");
    }
  } finally {
    state.syncInFlight = false;
  }
}

async function performPendingAnswerFlush(options = {}) {
  if (
    !state.attempt ||
    (state.isFinishingAttempt && !options.allowWhileFinishing) ||
    !hasPendingAnswers()
  ) {
    return;
  }

  cancelPendingFlushRetry();
  state.pendingFlushInFlight = true;
  refreshAttemptControls();
  let lastSyncedAttempt = null;
  const wasKitchen = state.attempt.currentQuestion?.type === "final_kitchen";

  try {
    while (state.pendingAnswerQueue.length) {
      await state.draftSavePromise?.catch(()=>{});
      const pendingItem = state.pendingAnswerQueue[0];
      const data = await requestWithRetry(
        () =>
          api(`/api/public/attempts/${state.attempt.id}/answer`, {
            method: "POST",
            body: JSON.stringify({
              questionId: pendingItem.questionId,
              answerPayload: pendingItem.answerPayload
            })
          }),
        {
          attempts: options.blocking ? 3 : 2,
          pauseMs: 1200,
          onRetry(error, nextAttempt, maxAttempts) {
            setAttemptSaveStatus(
              `Синхронизация ответа: повтор ${nextAttempt} из ${maxAttempts}.`,
              "warning"
            );
            setAttemptSyncMeta(`Фоновая синхронизация: ${formatApiError(error)}`);
          }
        }
      );

      state.pendingAnswerQueue.shift();
      persistPendingAnswerQueue();
      lastSyncedAttempt = data;

      if (data.status !== "in_progress" || !state.attempt || data.currentStepIndex >= state.attempt.currentStepIndex) {
        applyAttemptState(data, { preserveQuestionRender: true });
      }
    }

    setAttemptSaveStatus(lastSyncedAttempt?.answerReceipt?.saved === false
      ? wasKitchen ? "Лимит времени истёк. Блюдо не записано." : "Лимит времени истёк. Заказ не записан." : "Ответы сохранены в облаке",
      lastSyncedAttempt?.answerReceipt?.saved === false ? "warning" : "success");
    setAttemptSyncMeta(`Синхронизация завершена: ${formatDateTime(new Date())}`, { routine: true });
    return lastSyncedAttempt;
  } catch (caughtError) {
    let error = caughtError;
    const pendingItem = state.pendingAnswerQueue[0] || null;

    if (error.status === 409 && pendingItem) {
      try {
        const receiptQuery = wasKitchen ? `?receiptQuestionId=${encodeURIComponent(pendingItem.questionId)}` : "";
        const current = await api(`/api/public/attempts/${state.attempt.id}/current${receiptQuery}`);
        const pendingIsAlreadyPast =
          current.status !== "in_progress" ||
          current.currentQuestion?.id !== pendingItem.questionId;
        if (pendingIsAlreadyPast) {
          const kitchenSaved = current.answerReceipt?.questionId === pendingItem.questionId && current.answerReceipt.saved === true;
          state.pendingAnswerQueue.shift();
          persistPendingAnswerQueue();
          applyAttemptState(current, { preserveQuestionRender: false });
          setAttemptSaveStatus(wasKitchen && !kitchenSaved ? "Блюдо не записано. Сервер завершил станцию." : "Состояние синхронизировано", wasKitchen && !kitchenSaved ? "warning" : "success");
          setAttemptSyncMeta("Сервер уже перешёл дальше; устаревший запрос удалён из очереди.");
          return current;
        }
      } catch (syncError) {
        error = syncError;
      }
    }

    if ((error.status === 400 || error.status === 422) && state.pendingAnswerQueue.length) {
      state.pendingAnswerQueue.shift();
      persistPendingAnswerQueue();
    }

    const message = formatApiError(error);
    const retriable = isRetriableError(error);
    setAttemptSaveStatus(
      options.blocking
        ? "Не удалось сохранить ответы перед завершением"
        : retriable
          ? state.attempt?.currentQuestion?.interactionMode === "guest_order" || wasKitchen
            ? "Ответ ещё не сохранён. Проверьте связь и повторите отправку."
            : "Ответ принят, но облачная синхронизация временно задержалась"
          : "Ответ не сохранён: требуется действие участника",
      options.blocking || !retriable ? "error" : "warning"
    );
    setAttemptSyncMeta(`Синхронизация: ${message}`);
    if (!retriable) {
      showMessage(elements.attemptMessage, formatAnswerActionMessage(error), "error");
    }
    if (options.blocking) {
      throw error;
    }
    if (retriable) schedulePendingFlushRetry();
  } finally {
    state.pendingFlushInFlight = false;
    refreshAttemptControls();
  }
}

async function flushPendingAnswers(options = {}) {
  const activeFlush = state.pendingFlushPromise;
  if (activeFlush) {
    let result;
    try {
      result = await activeFlush;
    } finally {
      if (state.pendingFlushPromise === activeFlush) {
        state.pendingFlushPromise = null;
      }
    }
    if (options.blocking && hasPendingAnswers()) {
      return flushPendingAnswers(options);
    }
    if (options.blocking && !result) {
      const error = new Error(
        "Сервер не подтвердил сохранение отложенного ответа. Проверьте текущий вопрос и повторите действие."
      );
      error.status = 422;
      throw error;
    }
    return result;
  }

  if (
    !state.attempt ||
    (state.isFinishingAttempt && !options.allowWhileFinishing) ||
    !hasPendingAnswers()
  ) {
    return null;
  }

  const operation = performPendingAnswerFlush(options);
  state.pendingFlushPromise = operation;
  try {
    return await operation;
  } finally {
    if (state.pendingFlushPromise === operation) {
      state.pendingFlushPromise = null;
    }
  }
}

async function handleRegistration(event) {
  event.preventDefault();
  hideMessage(elements.registrationMessage);
  hideMessage(elements.prestartMessage);
  elements.registrationSubmit.disabled = true;
  elements.registrationSubmit.textContent = "Сохраняем данные…";
  elements.registrationForm.setAttribute("aria-busy", "true");

  try {
    const data = await api("/api/public/register", {
      method: "POST",
      body: JSON.stringify(participantFromForm())
    });

    state.participant = data.participant;
    state.activeAttemptId = data.activeAttemptId || "";
    state.retakeOf=data.alreadyCompleted&&data.repeatAllowed?data.completedAttemptId:"";
    renderParticipant();
    elements.startAttempt.dataset.lockReason = data.alreadyCompleted&&!data.repeatAllowed ? "completed" : "";
    elements.startAttempt.textContent = data.activeAttemptId
      ? "Продолжить олимпиаду"
      : state.olympiad.teacherDemo ? "Начать" : "Начать олимпиаду";

    if(state.retakeOf){
      elements.startAttempt.textContent='Пройти ещё раз';refreshNavigationState();
      showMessage(elements.registrationMessage,'Можно пройти олимпиаду повторно. Прежний результат сохранён отдельно.','success');return;
    }
    if (data.alreadyCompleted) {
      elements.startAttempt.textContent = "Попытка завершена";
      refreshNavigationState();
      showMessage(
        elements.prestartMessage,
        "Для этого участника попытка уже завершена. Повторный старт недоступен.",
        "error"
      );
      return;
    }

    showMessage(
      elements.registrationMessage,
      data.activeAttemptId
        ? "Найдена незавершённая попытка. Можно продолжить."
        : "Данные участника сохранены. Можно начинать олимпиаду.",
      "success"
    );
    refreshNavigationState();
  } catch (error) {
    showMessage(elements.registrationMessage, formatApiError(error), "error");
  } finally {
    elements.registrationSubmit.disabled = false;
    elements.registrationSubmit.textContent = "Сохранить данные";
    elements.registrationForm.removeAttribute("aria-busy");
  }
}

async function startAttempt() {
  if (state.isStartingAttempt || !state.participant) return;
  if (!supportsOlympiadProtectedMode()) {
    showMessage(elements.prestartMessage, `${unsupportedOlympiadBrowserMessage()} ${state.activeAttemptId ? "Если попытка уже начата, обратитесь к организатору." : "Попытка не запущена."}`, "warning");
    updateStartAvailability();
    return;
  }
  if (!state.olympiad.teacherDemo && elements.startConsent && !elements.startConsent.checked) {
    showMessage(
      elements.prestartMessage,
      `Подтвердите готовность работать ${formatLimitMinutes(state.olympiad.durationMinutes)} без отвлечений.`,
      "warning"
    );
    updateStartAvailability();
    return;
  }

  hideMessage(elements.prestartMessage);
  if (state.olympiad.teacherDemo) hideMessage(elements.heroLoadMessage);
  hideMessage(elements.attemptMessage);
  state.isStartingAttempt = true;
  updateStartAvailability();
  if (state.olympiad.teacherDemo) updateHeroAction();
  setAttemptSaveStatus("Открываем маршрут...", "pending");
  setAttemptSyncMeta("Подбираем вариант и подключаемся к облаку...");

  try {
    if (!await requestExamFullscreen({ silent: true })) {
      setAttemptSaveStatus(state.activeAttemptId ? "Продолжение не подтверждено" : "Попытка не запущена", "warning");
      showMessage(elements.prestartMessage, `Разрешите полноэкранный режим и повторите старт. ${state.activeAttemptId ? "Если попытка уже начата, её таймер продолжает идти." : "Таймер ещё не запущен."}`, "warning");
      return;
    }
    const pendingStartKey = await makePendingStartKey(state.participant);
    const attemptToken =
      loadAttemptAccessToken(state.activeAttemptId) ||
      loadPendingStartToken(pendingStartKey) ||
      createAttemptAccessToken();
    rememberPendingStartToken(pendingStartKey, attemptToken);
    const attempt = await requestWithRetry(
      () =>
        api("/api/public/attempts/start", {
          method: "POST",
          attemptToken,
          body: JSON.stringify({ participant: state.participant, acceptedRules: elements.startConsent?.checked === true, tourBriefings:true, stationPauses:Boolean(state.olympiad.stationPausesSupported), ...(state.retakeOf?{retakeOf:state.retakeOf}:{}) })
        }),
      {
        attempts: 2,
        pauseMs: 1000,
        onRetry() {
          setAttemptSaveStatus("Небольшой сбой. Повторяем запуск...", "warning");
        }
      }
    );
    state.retakeOf="";
    rememberAttemptAccessToken(attempt.id, attemptToken);
    clearPendingStartToken(pendingStartKey);
    state.activeAttemptId = attempt.id;
    state.participant = attempt.participant;
    elements.startAttempt.textContent = "Продолжить олимпиаду";
    applyAttemptState(attempt);
    startTimers();
    refreshAttemptControls();
    setAttemptSaveStatus("Маршрут открыт", "success");
    setAttemptSyncMeta(`Подключение подтверждено: ${formatDateTime(new Date())}`, { routine: true });
    showMessage(
      elements.attemptMessage,
      attempt.teacherDemo || attempt.story?.edition === 'cluster-2026-12-10' ? "Маршрут открыт. Подтверждайте ответы, чтобы переходить к следующим заданиям." : "Маршрут открыт. Ответы будут автоматически сохраняться в облаке, а защищённый режим олимпиады включён.",
      "success"
    );
    if (hasPendingAnswers()) {
      flushPendingAnswers();
    }
  } catch (error) {
    const message = formatApiError(error);
    setAttemptSaveStatus("Не удалось открыть маршрут", "error");
    setAttemptSyncMeta(`Запуск: ${message}`);
    showMessage(state.olympiad.teacherDemo ? elements.heroLoadMessage : elements.prestartMessage, message, "error");
  } finally {
    state.isStartingAttempt = false;
    if (!isAttemptInProgress() && document.fullscreenElement && typeof document.exitFullscreen === "function") {
      try {
        await document.exitFullscreen();
      } catch (error) {
        // The participant can also leave fullscreen with the browser controls.
      }
    }
    updateStartAvailability();
    if (state.olympiad.teacherDemo) updateHeroAction();
  }
}

async function submitAnswer() {
  if (!state.attempt || !state.questionController || state.isSelectingDish || state.isSubmittingAnswer || state.isFinishingAttempt) {
    return;
  }

  const previousQuestionId = state.attempt.currentQuestion && state.attempt.currentQuestion.id;
  const answerPayload = state.questionController.getAnswer();
  if (state.questionController.isComplete && !state.questionController.isComplete()) {
    showMessage(elements.attemptMessage, state.attempt.currentQuestion?.type === "final_kitchen"
      ? "Выберите ровно четыре компонента, завершите сборку и нажмите «Подать»."
      : state.attempt.currentQuestion?.type === "dish_detective"
      ? "Введите название блюда: не менее двух символов."
      : state.attempt.currentQuestion?.interactionMode === "guest_order"
      ? "Выберите одно блюдо из меню, затем подтвердите заказ."
      : "Сопоставьте все четыре блюда, затем подтвердите ответ.", "warning");
    refreshAttemptControls();
    return;
  }
  if (!hasMeaningfulAnswer(answerPayload)) {
    showMessage(
      elements.attemptMessage,
      "Сначала выберите или разместите хотя бы один вариант ответа.",
      "warning"
    );
    refreshAttemptControls();
    updateExamCockpit();
    return;
  }
  hideMessage(elements.attemptMessage);
  rememberDraft(previousQuestionId, answerPayload);
  const queuedAnswer = state.pendingAnswerQueue.find(
    (item) => item.questionId === previousQuestionId
  );
  if (queuedAnswer) {
    queuedAnswer.answerPayload = answerPayload;
  } else {
    state.pendingAnswerQueue.push({
      questionId: previousQuestionId,
      answerPayload
    });
  }
  persistPendingAnswerQueue();
  clearDraft(previousQuestionId);

  state.isSubmittingAnswer = true;
  setAttemptSaveStatus("Сохраняем ответ на сервере...", "pending");
  setAttemptSyncMeta("Следующее задание откроется после подтверждения записи.");
  refreshAttemptControls();

  try {
    const data = await flushPendingAnswers({ blocking: true });
    if (!data || hasPendingAnswers()) {
      throw new Error("Сервер не подтвердил сохранение ответа. Повторите отправку.");
    }
    if (data.answerReceipt?.saved === false) {
      setAttemptSaveStatus(answerPayload.dishId ? "Лимит времени истёк. Блюдо не записано." : "Лимит времени истёк. Ответ не записан.", "warning");
      setAttemptSyncMeta("Сервер подтвердил переход, но не сохранение этого ответа.");
      return;
    }

    if (data && data.status === "in_progress") {
      startTimers();
      setAttemptSaveStatus("Предыдущий ответ подтверждён. Выполните новое задание.", "idle");
    } else {
      setAttemptSaveStatus("Финальный ответ принят. Маршрут завершён.", "success");
      showMessage(elements.attemptMessage, "Маршрут завершён.", "success");
    }
    setAttemptSyncMeta(`Ответ записан: ${formatDateTime(new Date())}`, { routine: true });
  } catch (error) {
    const message = formatAnswerActionMessage(error);
    setAttemptSaveStatus("Не удалось отправить ответ", "error");
    setAttemptSyncMeta(`Ошибка отправки: ${message}`);
    showMessage(elements.attemptMessage, message, "error");
  } finally {
    state.isSubmittingAnswer = false;
    refreshAttemptControls();
  }
}

async function finishAttempt() {
  if (!state.attempt || state.isSelectingDish || state.isSubmittingAnswer || state.isFinishingAttempt) {
    return;
  }

  const incompleteKitchen = state.attempt.currentQuestion?.type === "final_kitchen" && !state.questionController?.isComplete?.();
  const cluster = isClusterEdition(state.attempt.story);
  const confirmed = window.confirm(cluster
    ? 'Завершить олимпиаду досрочно? В итог войдут подтверждённые ответы. После завершения вернуться к заданиям нельзя.'
    : incompleteKitchen
    ? "Завершить олимпиаду досрочно? Незавершённая сборка не будет засчитана. Прежние ответы сохранены; вернуться к заданиям нельзя."
    : "Завершить олимпиаду досрочно? Текущий ответ будет отправлен на сервер, после завершения вернуться к заданиям нельзя.");
  if (!confirmed) {
    return;
  }

  state.isFinishingAttempt = true;
  hideMessage(elements.attemptMessage);
  setAttemptSaveStatus("Завершаем маршрут...", "pending");
  setAttemptSyncMeta("Проверяем очередь ответов и фиксируем итог...");
  refreshAttemptControls();
  try {
    if (state.pendingFlushPromise) {
      await flushPendingAnswers({ allowWhileFinishing: true });
    }
    const currentQuestion = state.attempt.currentQuestion;
    if (!cluster && currentQuestion && state.questionController?.getAnswer) {
      const answerPayload = state.questionController.getAnswer();
      const answerIsMeaningful = hasMeaningfulAnswer(answerPayload) &&
        (currentQuestion.type !== "final_kitchen" || state.questionController.isComplete());
      const queuedAnswer = state.pendingAnswerQueue.find(
        (item) => item.questionId === currentQuestion.id
      );
      if (queuedAnswer && answerIsMeaningful) {
        queuedAnswer.answerPayload = answerPayload;
      } else if (!queuedAnswer && answerIsMeaningful) {
        state.pendingAnswerQueue.push({
          questionId: currentQuestion.id,
          answerPayload
        });
      }
      if (answerIsMeaningful) {
        persistPendingAnswerQueue();
      }
    }
    const hadAnswerToFlush = hasPendingAnswers();
    const flushedAttempt = await flushPendingAnswers({
      blocking: true,
      allowWhileFinishing: true
    });
    if (hadAnswerToFlush && (!flushedAttempt || hasPendingAnswers())) {
      throw new Error("Сервер не подтвердил сохранение ответа перед завершением.");
    }
    const data = await requestWithRetry(
      () =>
        api(`/api/public/attempts/${state.attempt.id}/finish`, {
          method: "POST"
        }),
      {
        attempts: 2,
        pauseMs: 1000,
        onRetry(error) {
          setAttemptSaveStatus("Подтверждаем завершение ещё раз...", "warning");
          setAttemptSyncMeta(`Завершение: ${formatApiError(error)}`);
        }
      }
    );
    state.localDrafts = {};
    applyAttemptState(data);
    setAttemptSaveStatus("Маршрут завершён и сохранён", "success");
    setAttemptSyncMeta(`Итог записан: ${formatDateTime(new Date())}`);
  } catch (error) {
    const message = formatApiError(error);
    setAttemptSaveStatus("Не удалось завершить маршрут", "error");
    setAttemptSyncMeta(`Завершение: ${message}`);
    showMessage(elements.attemptMessage, message, "error");
  } finally {
    state.isFinishingAttempt = false;
    refreshAttemptControls();
  }
}

async function init() {
  receiveReserveTransfer();
  await loadAppVersion();
  if (teacherDemoLink) elements.prestartSection.classList.add("hidden");
  state.olympiad = await api("/api/public/olympiad");
  if (teacherDemoLink && !state.olympiad.teacherDemo) throw new Error("Демо для преподавателя по этому адресу недоступно.");
  elements.prestartSection.classList.remove("hidden");
  setupOrganizerAddress();
  setupReserveAddress();
  renderDemoNotice();
  hideMessage(elements.heroLoadMessage);
  elements.heroRetry?.classList.add("hidden");
  elements.registrationSubmit.disabled = false;
  await registerServiceWorker();
  renderHero();
  renderRules();
  updateAdmissionBanner();
  document.getElementById('hero-action-preparation')?.addEventListener('click',()=>{
    closeNavDrawer();document.getElementById('preparation-section')?.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'});
  });
  window.OlympiadStory?.intro(state.olympiad);
  if (state.olympiad.demonstration && !state.olympiad.teacherDemo) window.DemoAnalytics?.mount(demoSessionId());
  if (state.olympiad.demonstration) await handleRegistration({preventDefault(){}});
  const refreshStoryAdmission = async () => {
    if (!state.olympiad?.storyEnabled || state.attempt || document.hidden) return;
    try {
      const previousEdition = state.olympiad.story?.edition;
      state.olympiad = await api("/api/public/olympiad");
      if (previousEdition !== state.olympiad.story?.edition) {
        renderHero();
        renderRules();
      }
      window.OlympiadStory?.intro(state.olympiad);
      updateAdmissionBanner();
      updateHeroAction();
      updateStartAvailability();
    } catch { /* Admission is always checked again by the server on start. */ }
  };
  window.setInterval(refreshStoryAdmission, 15000);
  document.addEventListener("visibilitychange", refreshStoryAdmission);
  setupInstallPrompt();
  setInstallAvailability(false);
  setNetworkStatus(navigator.onLine);
  setAttemptSaveStatus("Система готова", "idle");
  setAttemptSyncMeta("Обновление: —");
  refreshNavigationState();

  const updateMobileKeyboard=()=>{
    const active=document.activeElement,editable=active?.matches('input:not([type=checkbox]):not([type=radio]),textarea');
    document.documentElement.classList.toggle('phone-keyboard-open',Boolean(isMobileExamBrowser()&&editable&&window.visualViewport&&window.innerHeight-window.visualViewport.height>150));
  };
  window.visualViewport?.addEventListener('resize',updateMobileKeyboard);
  document.addEventListener('focusin',updateMobileKeyboard);document.addEventListener('focusout',updateMobileKeyboard);

  window.addEventListener("online", () => {
    setNetworkStatus(true);
      setAttemptSaveStatus("Связь восстановлена", "success");
    if (state.attempt) {
      flushPendingAnswers();
      flushIntegrityEvents();
      syncAttempt(true);
    }
  });
  window.addEventListener("offline", () => {
    setNetworkStatus(false);
      setAttemptSaveStatus("Связь нестабильна", "warning");
      setAttemptSyncMeta("Сервер временно недоступен");
  });
  if (elements.navMenuToggle) {
    elements.navMenuToggle.addEventListener("click", () => {
      setNavDrawerOpen(!state.navDrawerOpen);
    });
  }
  elements.navBack.addEventListener("click", goBackOrHome);
  elements.navHome.addEventListener("click", () => scrollToSection(elements.heroSection));
  elements.navRules.addEventListener("click", revealRules);
  elements.heroActionRegister.addEventListener("click", () => {
    if (state.attempt?.status === "in_progress") {
      scrollToSection(elements.attemptSection);
    } else if (state.attempt) {
      scrollToSection(elements.resultSection);
    } else if (state.olympiad?.teacherDemo) {
      startAttempt();
    } else {
      scrollToSection(elements.prestartSection);
      (state.participant ? elements.startConsent : elements.fullName).focus({ preventScroll: true });
    }
  });
  elements.heroActionRules.addEventListener("click", revealRules);
  elements.navRegister.addEventListener("click", () => {
    if (elements.prestartSection.classList.contains("hidden")) {
      scrollToSection(elements.heroSection);
      return;
    }
    scrollToSection(elements.prestartSection);
  });
  elements.navAttempt.addEventListener("click", () => {
    scrollToSection(
      state.attempt && state.attempt.status === "in_progress"
        ? elements.attemptSection
        : elements.heroSection
    );
  });
  elements.navResult.addEventListener("click", () => {
    scrollToSection(
      elements.resultSection.classList.contains("hidden")
        ? elements.heroSection
        : elements.resultSection
    );
  });
  elements.registrationForm.addEventListener("submit", handleRegistration);
  if (elements.startConsent) {
    elements.startConsent.addEventListener("change", updateStartAvailability);
  }
  elements.startAttempt.addEventListener("click", startAttempt);
  elements.tourStart.addEventListener("click",startTour);
  elements.repeatAttempt.addEventListener("click",prepareRepeat);
  elements.submitAnswer.addEventListener("click", submitAnswer);
  elements.finishAttempt.addEventListener("click", finishAttempt);
  elements.certificateOpen.addEventListener("click", () => {
    if (elements.certificateSection.classList.contains("hidden")) return;
    window.location.assign(`${teacherDemoBase}/certificate.html?attempt=${encodeURIComponent(state.attempt.id)}`);
  });
  elements.diplomaOpen.addEventListener('click', () => {
    if (!state.attempt?.diplomaDegree) return;
    window.location.assign(`${teacherDemoBase}/certificate.html?attempt=${encodeURIComponent(state.attempt.id)}&document=diploma`);
  });
  if (elements.examGuardReturn) {
    elements.examGuardReturn.addEventListener("click", restoreExamMode);
  }
  elements.questionBody.addEventListener("change", updateAnswerUi);
  elements.questionBody.addEventListener("input", updateAnswerUi);
  elements.questionBody.addEventListener("click", updateAnswerUi);
  elements.questionBody.addEventListener("drop", updateAnswerUi);
  document.addEventListener("click", (event) => {
    if (!state.navDrawerOpen || !elements.navRibbon) {
      return;
    }
    if (!elements.navRibbon.contains(event.target)) {
      closeNavDrawer();
    }
  });
  window.addEventListener("resize", () => {
    if (!isCompactNavigation()) {
      closeNavDrawer();
    }
  });
  updateStartAvailability();
  if(!await restoreReserveTransfer())await restoreSessionAttempt();
}

function showInitializationError(error) {
  setupReserveAddress();
  const reason = error?.status === 0 || error?.status >= 500
    ? "Сервер временно недоступен."
    : formatApiError(error);
  const message = `Не удалось загрузить олимпиаду. ${reason} Проверьте соединение и повторите загрузку.`;
  showMessage(elements.heroLoadMessage, message, "error");
  elements.heroRetry?.classList.remove("hidden");
  if (elements.heroActionRegister) elements.heroActionRegister.disabled = true;
  elements.registrationSubmit.disabled = true;
  refreshNavigationState();
  if (elements.networkStatus) {
    elements.networkStatus.textContent = "Сервер недоступен";
    elements.networkStatus.className = "network-badge offline";
  }
  setAttemptSaveStatus("Не удалось загрузить олимпиаду", "error");
  setAttemptSyncMeta(`Инициализация: ${formatApiError(error)}`);
}

elements.heroRetry?.addEventListener("click", () => {
  elements.heroRetry.disabled = true;
  elements.heroRetry.textContent = "Подключаемся…";
  hideMessage(elements.heroLoadMessage);
  init().catch(showInitializationError).finally(() => {
    elements.heroRetry.disabled = false;
    elements.heroRetry.textContent = "Повторить загрузку";
  });
});

init().catch(showInitializationError);
