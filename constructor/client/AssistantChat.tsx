import { useEffect, useRef, useState } from "react";
import {
  Camera,
  ArrowUpRight,
  Copy,
  Download,
  FileText,
  Globe,
  SquarePen,
  ArrowUp,
  ArrowLeftRight,
  Compass,
  ClipboardList,
  SlidersHorizontal,
  Settings,
  MoreHorizontal,
  MessageCircle,
  Paperclip,
  Plus,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  maxAssistantRules,
  maxChatMessage,
  openAIModel,
  chatEfforts,
} from "../shared/assistant-chat.mjs";
import { maxWorkFiles } from "../shared/assistant-work.mjs";
import { assistantStages } from "../shared/assistant-jobs.mjs";
import { AssistantPreview, type Work } from "./Assistant";
import { api, BASE as API_BASE, blobRequest, download } from "./api";
import { MathText } from "./MathText";
import { Button, IconButton } from "./ui";
import "./assistant-chat.css";
import { createPortal } from "react-dom";
import { StandbyChat, type Standby } from "./StandbyChat";
import { CompanionFace } from "./CompanionFace";
import type { Companion } from "./Chef";
import {
  pages,
  editors,
  pageExample,
  sheetRequest,
  marksRequest,
} from "../shared/companion.mjs";
import { BookOpen, ArrowRight, History } from "lucide-react";
const destinations: Record<string, string[]> = pages;

type Link = { id: string; title: string };
type Picture = { id: string; width?: number; height?: number };
type WebPicture = {
  title: string;
  creator?: string;
  source: string;
  page: string;
  preview: string;
  width?: number;
  height?: number;
  license: string;
  licenseUrl?: string;
  terms: string;
  attribution: string;
};
type Feedback = { note: string; choice: "note" | "example" | "rule" };
type AssignmentVariant = "student" | "teacher" | "quiz" | "score";
const assignmentLabels = {
  student: "Word для студентов",
  teacher: "Word с ключами",
  quiz: "HTML-тест",
  score: "HTML-тест без разбора",
};
type PhotoQuota = { limit: number; remaining: number; nextAt: number | null };

function quotaCaption(quota: PhotoQuota) {
  const next = quota.nextAt && new Date(quota.nextAt).toLocaleString("ru-RU", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
  });
  return quota.remaining === 0 && next
    ? "Лимит исчерпан. Следующее фото " + next
    : "Осталось " + quota.remaining + " из " + quota.limit + " за 7 дней с одного IP";
}

type Turn = {
  id: string;
  role: "user" | "assistant";
  navigate?: string;
  college?: { id: string; title: string; url: string; locator?: string }[];
  text: string;
  attachments?: string[];
  sources?: Link[];
  projects?: Link[];
  assignment?: { primary: AssignmentVariant; reveal: boolean };
  artifact?: {
    title: string;
    format: "html" | "docx" | "md";
    reconciliation?: boolean;
  };
  picture?: Picture;
  pictures?: Picture[];
  study?: {
    files: string[];
    outline: { file: number; locator: string; topic: string }[];
  };
  webImages?: WebPicture[];
  imageSearchLinks?: { title: string; url: string }[];
  retry?: string;
  citations?: {
    title: string;
    locator?: string;
    quote: string;
    url?: string;
  }[];
  feedback?: Feedback;
};
type Proposal = (
  | { action: "create" | "add"; work: Work; roundTitle?: string }
  | {
      action: "update";
      changes: {
        label: string;
        location: string;
        previous: string;
        value: string;
      }[];
    }
) & { id: string; target?: Link };
type Thread = Link & {
  target: Link | null;
  messages: Turn[];
  materials?: string[];
  proposal?: Proposal;
  pending?: {
    state: string;
    stage?: keyof typeof assistantStages;
    progress?: { block: number; total: number };
  };
};

const route = "/assistant/chats";
const working = (thread: Thread | null) =>
  thread?.pending?.state === "queued" || thread?.pending?.state === "running";

function FoundImage({ picture }: { picture: WebPicture }) {
  const [unavailable, setUnavailable] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");

  async function copyAttribution() {
    try {
      await navigator.clipboard.writeText(picture.attribution);
      setCopyStatus("Подпись скопирована.");
    } catch {
      setCopyStatus("Скопируйте подпись из текста ниже.");
    }
  }

  return (
    <li className="chat-web-image">
      <a
        className="chat-web-preview"
        href={picture.page}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={"Открыть оригинал «" + picture.title + "»"}
      >
        {unavailable ? (
          <span>Превью недоступно · открыть источник</span>
        ) : (
          <img
            src={picture.preview}
            alt={picture.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setUnavailable(true)}
          />
        )}
      </a>
      <div className="chat-web-credit">
        <h3>{picture.title}</h3>
        <p>{picture.creator || "Автор не указан"}</p>
        <p>
          <a href={picture.page} target="_blank" rel="noopener noreferrer">
            {picture.source}
          </a>
          {picture.width && picture.height
            ? " · " + picture.width + " × " + picture.height
            : ""}
        </p>
        <p>
          {picture.licenseUrl ? (
            <a
              href={picture.licenseUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {picture.license}
            </a>
          ) : (
            picture.license
          )}
          <span className="chat-web-terms">{picture.terms}</span>
        </p>
        <Button onClick={() => void copyAttribution()}>
          <Copy size={15} /> Скопировать подпись
        </Button>
        {copyStatus && <p role="status">{copyStatus}</p>}
        {copyStatus.startsWith("Скопируйте") && (
          <pre>{picture.attribution}</pre>
        )}
      </div>
    </li>
  );
}

function Draft({
  proposal,
  disabled,
  onApply,
}: {
  proposal: Proposal;
  disabled: boolean;
  onApply: () => void;
}) {
  return (
    <section className="chat-draft" aria-label="Предпросмотр изменений">
      {proposal.target && (
        <p className="muted">
          {proposal.target.title}
          {proposal.action === "add" && proposal.roundTitle
            ? " · " + proposal.roundTitle
            : ""}
        </p>
      )}
      {proposal.action === "update" ? (
        <>
          <h3>Изменения в работе</h3>
          <dl className="chat-changes">
            {proposal.changes.map((change, index) => (
              <div key={index}>
                <dt>
                  {change.label} · {change.location}
                </dt>
                <dd>
                  <span>Было</span>
                  <p>{change.previous || "—"}</p>
                </dd>
                <dd>
                  <span>Будет</span>
                  <p>{change.value || "—"}</p>
                </dd>
              </div>
            ))}
          </dl>
        </>
      ) : (
        <AssistantPreview work={proposal.work} />
      )}
      <Button kind="primary" disabled={disabled} onClick={onApply}>
        {proposal.action === "create"
          ? "Сохранить черновик"
          : "Применить к работе"}
      </Button>
    </section>
  );
}

export default function AssistantChat({
  embedded = false,
  initialMessage = "",
  companion,
  initialProject,
  onOpen,
}: {
  initialProject: string;
  embedded?: boolean;
  initialMessage?: string;
  companion: Companion;
  onOpen: (id: string) => void;
}) {
  const pointer = "assistant-last-" + companion.uid;
  const [college, setCollege] = useState(false);
  const restore = () => {
    try {
      return sessionStorage.getItem(pointer) || "";
    } catch {
      return "";
    }
  };
  const initialThread =
    (!embedded && new URLSearchParams(location.search).get("thread")) ||
    (initialProject ? "" : restore());
  const [thread, setThread] = useState<Thread | null>(null);
  const [threads, setThreads] = useState<Link[]>([]);
  const [projects, setProjects] = useState<Link[]>([]);
  const [selected, setSelected] = useState(initialProject);
  const [message, setMessage] = useState(initialMessage);
  const [remember, setRemember] = useState(true);
  const [useMaterials, setUseMaterials] = useState(false);
  const [saveDraft, setSaveDraft] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [review, setReview] = useState(false);
  const [standby, setStandby] = useState<Standby>(null);
  const [status, setStatus] = useState<boolean | null>(null);
  const [qwenOnline, setQwenOnline] = useState(false);
  const [openaiOnline, setOpenaiOnline] = useState(false);
  const [askOpenAI, setAskOpenAI] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [historyOnline, setHistoryOnline] = useState<boolean | null>(null);
  const [sourceFilesOnline, setSourceFilesOnline] = useState(false);
  const [imageOnline, setImageOnline] = useState(false);
  const [photoQuota, setPhotoQuota] = useState<PhotoQuota | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(initialThread));
  const [error, setError] = useState("");
  const [rules, setRules] = useState<string | null>(null);
  const [rulesBusy, setRulesBusy] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const active = useRef(initialThread);
  const transcript = useRef<HTMLDivElement>(null);
  const latestReply = useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  const [tools, setTools] = useState(false);
  const closePanels = () => {
    setTools(false);
    setHistoryOpen(false);
    setDeleting(false);
    setRules(null);
  };
  const example = college
    ? "Какой в колледже режим занятий?"
    : pageExample(companion.screen, companion.persona);
  const [effort, setEffort] = useState("auto");

  function setAddress(id: string) {
    try {
      if (id) sessionStorage.setItem(pointer, id);
      else sessionStorage.removeItem(pointer);
    } catch {}
    if (new URLSearchParams(location.search).get("view") !== "chat") return;
    const url = new URL(location.href);
    url.searchParams.set("view", "chat");
    if (id) url.searchParams.set("thread", id);
    else url.searchParams.delete("thread");
    history.replaceState(null, "", url);
  }

  async function open(id: string) {
    active.current = id;
    closePanels();
    setThread(null);
    setMessage("");
    setFiles([]);
    setAskOpenAI(false);
    setError("");
    setHistoryOpen(false);
    setCollege(false);
    setWebSearch(false);
    setDeleting(false);
    setLoading(Boolean(id));
    setAddress(id);
    if (!id) {
      setSelected(initialProject);
      return;
    }
    await loadThread(id);
  }

  async function loadThread(id: string, live = () => true) {
    try {
      const value: Thread = await api(route + "/" + id);
      if (live() && active.current === id) {
        setThread(value);
        setSelected(value.target?.id || "");
        setError("");
      }
    } catch (e) {
      if (live() && active.current === id) {
        setError((e as Error).message);
        if ((e as any).status === 404) {
          active.current = "";
          setLoading(false);
          setAddress("");
        }
      }
    } finally {
      if (live() && active.current === id) setLoading(false);
    }
  }

  useEffect(() => {
    let live = true;
    const report = (e: unknown) => {
      if (live) setError((e as Error).message);
    };
    api("/projects")
      .then((value: Link[]) => {
        if (live) setProjects(value);
      })
      .catch(report);
    const heartbeat = () =>
      api("/assistant/status")
        .then((value) => {
          if (!live) return;
          setStatus(value.chatOnline === true);
          setStandby(value.chatOnline === false && ["help", "openai"].includes(value.standby)
            ? value.standby : null);
          setQwenOnline(value.qwenOnline === true);
          const available =
            value.openaiModel === openAIModel.id &&
            value.chatOnline === true &&
            value.historyOnline === true;
          setOpenaiOnline(available);
          if (!available) setAskOpenAI(false);
          setHistoryOnline(value.historyOnline === true);
          setSourceFilesOnline(value.sourceFilesOnline === true);
          setImageOnline(value.imageOnline === true);
          setPhotoQuota(value.photoQuota ?? null);
        })
        .catch(() => {
          if (!live) return;
          setStatus(false);
          setStandby(null);
          setQwenOnline(false);
          setOpenaiOnline(false);
          setAskOpenAI(false);
          setHistoryOnline(false);
          setSourceFilesOnline(false);
          setImageOnline(false);
        });
    void heartbeat();
    const timer = window.setInterval(heartbeat, 12_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (historyOnline === null) return;
    if (!historyOnline) {
      setThreads([]);
      setThread(null);
      setDeleting(false);
      setLoading(false);
      return;
    }
    let live = true;
    api(route)
      .then((value: Link[]) => {
        if (live) setThreads(value);
      })
      .catch((e) => {
        if (live) setError((e as Error).message);
      });
    if (active.current) {
      setLoading(true);
      void loadThread(active.current, () => live);
    }
    return () => {
      live = false;
    };
  }, [historyOnline]);

  const isWorking = working(thread);
  const threadId = thread?.id;
  const showing = companion.visible;
  useEffect(() => {
    if (!embedded && active.current && !loading) setAddress(active.current);
  }, [embedded, loading]);
  useEffect(() => {
    if (!showing) {
      setTools(false);
      setHistoryOpen(false);
      setDeleting(false);
      setAskOpenAI(false);
      setWebSearch(false);
    } else if (window.matchMedia("(pointer:fine)").matches) {
      requestAnimationFrame(() =>
        composer.current?.focus({ preventScroll: true }),
      );
    }
  }, [showing, embedded]);
  useEffect(() => {
    companion?.status(
      isWorking || busy
        ? "Обдумываю…"
        : status === null
          ? "Подключаюсь…"
          : status
            ? "На связи"
            : standby === "openai" ? "OpenAI · временный чат" : standby ? "Справка без ИИ" : "Нет подключения",
    );
  }, [isWorking, busy, status, standby]);
  useEffect(() => {
    if (showing && transcript.current)
      transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [showing]);
  useEffect(() => {
    if (!historyOpen || !historyOnline) return;
    let live = true;
    api(route)
      .then((list) => {
        if (live) setThreads(list);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [historyOpen, historyOnline]);
  useEffect(() => {
    if (initialProject || (!thread && !message)) setSelected(initialProject);
  }, [initialProject]);
  useEffect(() => {
    setAskOpenAI(false);
  }, [companion.persona]);
  useEffect(() => {
    if (!threadId || !isWorking || !historyOnline) return;
    let live = true;
    let timer: number;
    const poll = async () => {
      try {
        const value: Thread = await api(route + "/" + threadId);
        if (!live || active.current !== threadId) return;
        setThread(value);
        if (value.target?.id) setSelected(value.target.id);
        if (!working(value)) {
          setError("");
          return;
        }
      } catch (e) {
        if (!live || active.current !== threadId) return;
        setError((e as Error).message);
      }
      timer = window.setTimeout(poll, 1800);
    };
    timer = window.setTimeout(poll, 800);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [threadId, isWorking, historyOnline]);

  const lastMessage = thread?.messages.at(-1)?.id;
  const lastReply = thread?.messages.at(-1);
  const photoDraft = imageOnline && !files.length && !webSearch && !college && (
    (/^\s*(?:(?:пожалуйста|можешь|можно|давай|мне|хочу|а|теперь)[, ]+)*(?:сгенер|сдела|созда|подготовь|нарису|изобраз|нужн|generate|draw|create)/iu.test(message) &&
      /(?:фото|снимок|снимк|картинк|изображен|иллюстрац|рисунок|нарисуй|photo|draw|picture|image)/iu.test(message)) ||
    (thread?.messages.some(t => t.picture) && /(?:на этой фото|измени|замени|поменяй|сделай фон|перекрась|перерисуй)/iu.test(message))
  );
  useEffect(() => {
    if (!imageOnline || (!tools && !lastReply?.picture && !lastReply?.retry)) return;
    let live = true;
    api("/assistant/status").then(value => {
      if (live) setPhotoQuota(value.photoQuota ?? null);
    }).catch(() => {});
    return () => { live = false; };
  }, [imageOnline, tools, lastMessage]);
  useEffect(() => {
    const box = transcript.current;
    if (!box) return;
    const result = latestReply.current;
    box.scrollTop =
      result && (result.offsetHeight > box.clientHeight || thread?.proposal)
        ? box.scrollTop +
          result.getBoundingClientRect().top -
          box.getBoundingClientRect().top
        : box.scrollHeight;
  }, [threadId, lastMessage, thread?.proposal?.id]);

  function receive(value: Thread) {
    if (value.pending || value.id !== active.current) setAskOpenAI(false);
    active.current = value.id;
    setThread(value);
    if (value.target?.id || !value.messages.at(-1)?.navigate)
      setSelected(value.target?.id || "");
    setAddress(value.id);
    setHistoryOpen(false);
    setThreads((current) => [
      { id: value.id, title: value.title },
      ...current.filter((item) => item.id !== value.id),
    ]);
  }

  async function submit(shortcut?: string) {
    const instruction = shortcut ?? message;
    setTools(false);
    if (
      busy ||
      loading ||
      isWorking ||
      !status ||
      (askOpenAI &&
        (!openaiOnline || shortcut !== undefined || thread?.pending)) ||
      (!instruction.trim() && !files.length)
    )
      return;
    if (
      marksRequest(instruction) &&
      (askOpenAI || webSearch || college || files.length || thread?.pending)
    ) {
      setError(
        "Вносите оценки через «+» → «Заполнить» в самой ведомости. Сообщение не отправлено.",
      );
      return;
    }
    if (
      !askOpenAI &&
      !college &&
      !webSearch &&
      !files.length &&
      !thread?.pending
    ) {
      const destination = sheetRequest(instruction, companion.screen);
      if (destination) {
        setError("");
        companion.go(destination, instruction.trim());
        setMessage("");
        return;
      }
    }
    setBusy(true);
    setError("");
    const target = thread?.id;
    const form = new FormData();
    form.set("instruction", instruction);
    if (askOpenAI) {
      form.set("provider", "openai");
      form.set(
        "cabinet",
        (remember ? "recent" : "fresh") +
          (files.length || (useMaterials && thread?.materials?.length)
            ? "-files"
            : ""),
      );
      if (saveDraft) form.set("saveDraft", "yes");
      for (const file of files) form.append("lectures", file);
    } else {
      form.set("companion", companion.persona);
      form.set("screen", companion.screen);
      if (college && !files.length && !webSearch) form.set("college", "yes");
      form.set("projectId", selected);
      if (qwenOnline) {
        if (effort !== "auto") form.set("effort", effort);
        if (webSearch) form.set("webSearch", "true");
      }
      for (const file of files) form.append("lectures", file);
    }
    try {
      receive(
        await api(route + (target ? "/" + target : "") + "/message", form),
      );
      setMessage("");
      setFiles([]);
      setWebSearch(false);
      setCollege(false);
      setUseMaterials(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      composer.current?.focus();
    }
  }

  async function runAction(
    action: string,
    method = "POST",
    body: unknown = {},
  ) {
    if (busy || !thread) return;
    setError("");
    setBusy(true);
    try {
      const value = await api(route + "/" + thread.id + action, body, method);
      if (method === "DELETE") {
        setThreads((current) =>
          current.filter((item) => item.id !== thread.id),
        );
        await open("");
      } else {
        receive(value);
        if (action.startsWith("/apply/")) {
          setProjects(await api("/projects"));
        }
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleRules() {
    if (rulesBusy) return;
    if (rules !== null) {
      setRules(null);
      return;
    }
    setRulesBusy(true);
    setError("");
    try {
      setRules((await api(route + "/settings")).rules);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRulesBusy(false);
    }
  }

  async function saveRules() {
    if (rulesBusy || rules === null) return;
    setRulesBusy(true);
    setError("");
    try {
      await api(route + "/settings", { rules }, "PUT");
      setRules(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRulesBusy(false);
    }
  }

  async function downloadArtifact(turn: Turn, variant?: AssignmentVariant) {
    if (!thread || !turn.artifact || downloading) return;
    setDownloading(turn.id + (variant || ""));
    setError("");
    try {
      const file = await blobRequest(
        route +
          "/" +
          thread.id +
          "/turns/" +
          turn.id +
          "/document" +
          (variant ? "?variant=" + variant : ""),
      );
      const name = turn.artifact.title
        .replace(/[\\/:*?"<>|]/gu, "-")
        .slice(0, 110);
      const suffix =
        variant === "teacher"
          ? " — ключи.docx"
          : variant === "student"
            ? " — бланк.docx"
            : variant
              ? " — тест.html"
              : "." + turn.artifact.format;
      download(file, name + suffix);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDownloading("");
    }
  }

  async function saveFeedback(turn: Turn, form: HTMLFormElement) {
    if (!thread || busy) return;
    setBusy(true);
    setError("");
    const fields = new FormData(form);
    try {
      receive(
        await api(
          route + "/" + thread.id + "/turns/" + turn.id + "/feedback",
          { note: fields.get("note"), choice: fields.get("choice") },
          "PUT",
        ),
      );
      form.closest("details")?.removeAttribute("open");
      setRules(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function attach(list: FileList | null) {
    if (list?.length) setCollege(false);
    if (!list) return;
    const incoming = Array.from(list).filter(
      (file) =>
        !files.some(
          (existing) =>
            existing.name === file.name && existing.size === file.size,
        ),
    );
    if (
      files.length + incoming.length > maxWorkFiles ||
      incoming.some((file) => file.size > 5 * 1024 * 1024)
    ) {
      setError("Можно прикрепить до пяти файлов по 5 МБ каждый.");
    } else {
      setFiles([...files, ...incoming]);
      setError("");
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  const targetOptions =
    thread?.target &&
    !projects.some((project) => project.id === thread.target?.id)
      ? [thread.target, ...projects]
      : projects;
  const progress = thread?.pending?.progress;
  const sourceTurn = thread?.messages
    .slice()
    .reverse()
    .find((turn) => turn.role === "user" && turn.sources?.length);
  const originalTask =
    !files.length &&
    thread?.materials?.length &&
    sourceTurn &&
    thread.messages.some((turn) => turn.study?.outline.length) &&
    /вопрос|задани|тест|банк/iu.test(sourceTurn.text)
      ? sourceTurn.text
      : "";
  const latestDocument = thread?.messages
    .slice()
    .reverse()
    .find((turn) => turn.artifact)?.id;
  const suggestion = (text: string) => {
    setAskOpenAI(false);
    setMessage(text);
    composer.current?.focus();
  };

  return (
    <>
    <StandbyChat mode={standby} companion={companion} review={review} setReview={setReview} />
    {!standby && !review && <div
      className="chat-layout chat-docked simple-chat"
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          (historyOpen || tools || rules !== null || deleting)
        ) {
          event.stopPropagation();
          closePanels();
        }
      }}
    >
      {companion.toolbar &&
        createPortal(
          <>
            <button
              type="button"
              aria-label="История"
              title="История вопросов"
              aria-expanded={historyOpen}
              disabled={busy}
              onClick={() => {
                setTools(false);
                setDeleting(false);
                setRules(null);
                setHistoryOpen(!historyOpen);
              }}
            >
              <History size={19} />
            </button>
            <button
              type="button"
              aria-label="Новый чат"
              title="Новый чат"
              disabled={busy}
              onClick={() => {
                closePanels();
                void open("");
                composer.current?.focus();
              }}
            >
              <SquarePen size={18} />
            </button>
          </>,
          companion.toolbar,
        )}
      {historyOpen && (
        <aside className="simple-history">
          <div className="simple-heading">
            <strong>История вопросов</strong>
            {thread && (
              <IconButton
                title="Удалить чат"
                disabled={busy}
                onClick={() => {
                  setHistoryOpen(false);
                  setDeleting(true);
                }}
              >
                <Trash2 size={17} />
              </IconButton>
            )}
            <IconButton title="Закрыть историю" onClick={closePanels}>
              <X size={18} />
            </IconButton>
          </div>
          <div className="chat-thread-list open">
            {historyOnline === false ? (
              <p className="muted">История сейчас недоступна.</p>
            ) : threads.length ? (
              threads.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  disabled={busy}
                  aria-current={item.id === threadId ? "true" : undefined}
                  onClick={() => void open(item.id)}
                  title={item.title}
                >
                  <MessageCircle size={16} />
                  <span>{item.title}</span>
                </button>
              ))
            ) : (
              <p className="muted">Здесь появятся ваши чаты.</p>
            )}
          </div>
        </aside>
      )}
      <section className="chat-panel" aria-label="ИИ-чат преподавателя">
        {rules !== null && (
          <section
            className="chat-rules"
            id="assistant-rules"
            aria-label="Правила помощника"
          >
            <label>
              <span>Инструкции для новых запросов</span>
              <textarea
                rows={3}
                maxLength={maxAssistantRules}
                placeholder="Например, объясняй для студентов первого курса и добавляй критерии оценки"
                value={rules}
                disabled={rulesBusy}
                onChange={(event) => setRules(event.target.value)}
              />
            </label>
            <Button onClick={() => setRules(null)}>Закрыть</Button>
            <Button
              kind="primary"
              disabled={rulesBusy}
              onClick={() => void saveRules()}
            >
              Сохранить правила
            </Button>
          </section>
        )}
        {deleting && (
          <div className="chat-confirm">
            <span>Удалить чат «{thread?.title}»?</span>
            <Button
              disabled={busy}
              onClick={() => void runAction("", "DELETE")}
            >
              Удалить
            </Button>
            <Button disabled={busy} onClick={() => setDeleting(false)}>
              Отмена
            </Button>
          </div>
        )}
        <div className="chat-transcript" ref={transcript}>
          {historyOnline === false ? (
            <p role="status">
              История хранится на компьютере колледжа и появится после его
              подключения.
            </p>
          ) : loading ? (
            <p role="status">Открываем чат…</p>
          ) : !thread?.messages.length ? (
            <div className="buddy-home">
              <CompanionFace kind={companion.persona} />
              <h2>{college ? "Что найти в документах?" : "Чем помочь?"}</h2>
              <p>
                {college
                  ? "Проверю по документам колледжа и покажу источник."
                  : webSearch
                    ? "Поищу ответ в интернете."
                    : "Задайте вопрос или опишите задачу своими словами."}
              </p>
              {!askOpenAI && !message && !files.length && !webSearch && (
                <button
                  type="button"
                  disabled={!status || busy}
                  onClick={() => void submit(example)}
                >
                  {example}
                  <ArrowUpRight size={17} />
                </button>
              )}
            </div>
          ) : (
            thread.messages.map((turn) => (
              <article
                className={
                  "chat-turn chat-turn-" +
                  turn.role +
                  (turn.webImages?.length ? " chat-turn-gallery" : "")
                }
                key={turn.id}
                ref={
                  turn.id === lastMessage && turn.role === "assistant"
                    ? latestReply
                    : null
                }
              >
                <h2>{turn.role === "user" ? "Вы" : "Помощник"}</h2>
                <p>
                  <MathText text={turn.text} />
                </p>
                {turn.navigate &&
                  turn.id === lastMessage &&
                  companion.allow(turn.navigate) &&
                  turn.navigate !== companion.screen && (
                    <Button
                      kind="buddy-jump"
                      onClick={() => companion.go(turn.navigate!, "")}
                    >
                      Открыть · {destinations[turn.navigate][0]}{" "}
                      <ArrowRight size={15} />
                    </Button>
                  )}
                {turn.college?.length ? (
                  <div className="buddy-links">
                    <small>
                      {turn.citations?.length
                        ? "Документы колледжа"
                        : "Для самостоятельной проверки"}
                    </small>
                    {turn.college
                      .filter((s) =>
                        /^https:\/\/gorlkts\.gosuslugi\.ru\//.test(s.url),
                      )
                      .map((s, idx) => (
                        <a
                          key={idx}
                          href={s.url}
                          rel="noreferrer"
                          target="_blank"
                        >
                          <BookOpen size={15} />
                          <span>
                            {s.title}
                            {s.locator ? " · " + s.locator : ""}
                          </span>
                          <ArrowUpRight size={14} />
                        </a>
                      ))}
                  </div>
                ) : null}
                {turn.study?.outline.length ? (
                  <details className="chat-evidence">
                    <summary>
                      Разбор материалов по фрагментам ·{" "}
                      {turn.study.outline.length}
                    </summary>
                    {turn.study.files.map((file, index) => (
                      <div key={index}>
                        <strong>{file}</strong>
                        <ul>
                          {turn
                            .study!.outline.filter(
                              (part) => part.file === index,
                            )
                            .map(({ locator, topic }, n) => (
                              <li key={n}>
                                {locator} · {topic}
                              </li>
                            ))}
                        </ul>
                      </div>
                    ))}
                  </details>
                ) : null}
                {turn.imageSearchLinks?.length ? (
                  <nav
                    className="chat-image-search-links"
                    aria-label="Открыть поиск изображений"
                  >
                    {turn.imageSearchLinks.map(({ title, url }) => (
                      <a
                        className="button"
                        key={title}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {title} <ArrowUpRight size={14} />
                      </a>
                    ))}
                    {turn.id === lastMessage &&
                    turn.webImages?.length &&
                    !message.trim() &&
                    !files.length &&
                    !askOpenAI ? (
                      <Button
                        disabled={busy || isWorking || !status}
                        onClick={() => void submit("Покажи ещё фотографии")}
                      >
                        Показать ещё
                      </Button>
                    ) : null}
                  </nav>
                ) : null}
                {turn.attachments?.length ? (
                  <ul className="chat-attachments">
                    {turn.attachments.map((file, index) => (
                      <li key={index}>
                        <Paperclip size={14} />
                        {turn.sources?.[index] ? (
                          <a
                            href={
                              API_BASE +
                              route +
                              "/" +
                              thread.id +
                              "/sources/" +
                              turn.sources[index].id
                            }
                            download={file}
                          >
                            {file}
                          </a>
                        ) : (
                          <span>{file}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {turn.projects?.map((project) => (
                  <Button
                    key={project.id}
                    title={"Открыть «" + project.title + "»"}
                    onClick={() => onOpen(project.id)}
                  >
                    {project.title} <ArrowUpRight size={16} />
                  </Button>
                ))}
                {turn.assignment && turn.artifact ? (
                  <div className="chat-artifact chat-assignment">
                    <strong>
                      <FileText aria-hidden="true" size={18} />{" "}
                      {turn.artifact.title}
                    </strong>
                    {(
                      [
                        turn.assignment.primary,
                        "student",
                        "teacher",
                        turn.assignment.reveal ? "quiz" : "score",
                      ] as AssignmentVariant[]
                    )
                      .filter(
                        (variant, index, all) => all.indexOf(variant) === index,
                      )
                      .map((variant) => (
                        <Button
                          key={variant}
                          disabled={Boolean(downloading)}
                          kind={
                            variant === turn.assignment?.primary
                              ? "primary"
                              : undefined
                          }
                          onClick={() => void downloadArtifact(turn, variant)}
                        >
                          <Download aria-hidden="true" size={16} />
                          {downloading === turn.id + variant
                            ? "Загружаю…"
                            : "Скачать " + assignmentLabels[variant]}
                        </Button>
                      ))}
                    <small>
                      Откройте HTML в браузере. Ответы проверяются на
                      устройстве, оценка в кабинет не отправляется. Ключи
                      доступны в коде файла.
                    </small>
                  </div>
                ) : (
                  turn.artifact && (
                    <div className="chat-artifact">
                      <FileText aria-hidden="true" size={18} />
                      <strong>{turn.artifact.title}</strong>
                      <Button
                        disabled={Boolean(downloading)}
                        onClick={() => void downloadArtifact(turn)}
                      >
                        <Download aria-hidden="true" size={16} />
                        {downloading === turn.id
                          ? "Загружаю…"
                          : "Скачать " +
                            (turn.artifact.format === "docx"
                              ? "Word"
                              : turn.artifact.format.toUpperCase())}
                      </Button>
                      {turn.artifact.reconciliation &&
                        turn.id === latestDocument && (
                          <Button
                            disabled={busy || isWorking || askOpenAI}
                            onClick={() => {
                              if (!message.trim())
                                setMessage("Поправь отчёт. ");
                              composer.current?.focus();
                            }}
                          >
                            Править в чате
                          </Button>
                        )}
                    </div>
                  )
                )}
                {(turn.pictures || (turn.picture ? [turn.picture] : [])).map(
                  (picture, index) => {
                    const imageUrl =
                      API_BASE +
                      route +
                      "/" +
                      thread.id +
                      "/turns/" +
                      turn.id +
                      "/image" +
                      (index ? "/" + index : "");
                    return (
                      <div className="chat-picture" key={picture.id}>
                        <img
                          className="chat-image"
                          src={imageUrl}
                          width={picture.width || 768}
                          height={picture.height || 768}
                          loading="lazy"
                          onLoad={() => {
                            const box = transcript.current;
                            if (box && !index && turn.id === lastMessage && (turn.pictures?.length || 1) === 1)
                              box.scrollTop = box.scrollHeight;
                          }}
                          alt={turn.text.startsWith("Фотограф") ? "Фотография, созданная ИИ" : "Сгенерированная иллюстрация"}
                        />
                        <a
                          className="button"
                          href={imageUrl}
                          download={(turn.text.startsWith("Фотограф") ? "photo-" : "illustration-") + (index + 1) + ".png"}
                        >
                          Скачать PNG
                        </a>
                      </div>
                    );
                  },
                )}
                {turn.webImages?.length ? (
                  <ul
                    className="chat-web-gallery"
                    aria-label="Найденные изображения"
                  >
                    {turn.webImages.map((picture) => (
                      <FoundImage picture={picture} key={picture.page} />
                    ))}
                  </ul>
                ) : null}
                {turn.citations?.length ? (
                  <details className="chat-evidence">
                    <summary>Источники · {turn.citations.length}</summary>
                    {turn.citations.map((citation, index) => (
                      <blockquote key={index}>
                        <cite>
                          {citation.url &&
                          /^https:\/\//iu.test(citation.url) ? (
                            <a
                              href={citation.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {citation.title}
                            </a>
                          ) : (
                            citation.title
                          )}
                          {citation.locator ? " · " + citation.locator : ""}
                        </cite>
                        <p>{citation.quote}</p>
                      </blockquote>
                    ))}
                  </details>
                ) : null}
                {turn.retry &&
                  (imageOnline || turn.artifact?.format !== "html") && (
                    <Button
                      disabled={busy || isWorking || askOpenAI}
                      onClick={() =>
                        turn.artifact?.format === "html"
                          ? void runAction(
                              "/turns/" + turn.id + "/retry-image",
                              "POST",
                              { instruction: turn.retry },
                            )
                          : suggestion(turn.retry!)
                      }
                    >
                      {turn.artifact?.format === "html"
                        ? "Доделать иллюстрацию"
                        : "Повторить запрос"}
                    </Button>
                  )}
                {turn.role === "assistant" && (
                  <details className="chat-feedback">
                    <summary title="Что исправить" aria-label="Что исправить">
                      {turn.feedback ? (
                        "Замечание сохранено"
                      ) : (
                        <MoreHorizontal size={17} />
                      )}
                    </summary>
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveFeedback(turn, event.currentTarget);
                      }}
                    >
                      <textarea
                        name="note"
                        aria-label="Замечание к ответу"
                        rows={2}
                        maxLength={1200}
                        defaultValue={turn.feedback?.note}
                      />
                      <label>
                        Сохранить
                        <select
                          name="choice"
                          defaultValue={turn.feedback?.choice || "note"}
                        >
                          <option value="note">Как замечание</option>
                          <option value="example">
                            Как пример для проверки
                          </option>
                          <option value="rule">В «Мои правила»</option>
                        </select>
                      </label>
                      <Button type="submit" disabled={busy || isWorking}>
                        Сохранить замечание
                      </Button>
                    </form>
                  </details>
                )}
              </article>
            ))
          )}
          {isWorking && (
            <div className="chat-activity" role="status">
              <i aria-hidden="true" />
              {progress
                ? "Проверяю блок " +
                  progress.block +
                  " из " +
                  progress.total +
                  "…"
                : thread?.pending?.state === "queued"
                  ? "В очереди…"
                  : thread?.pending?.stage &&
                      thread.pending.stage !== "generate"
                    ? assistantStages[thread.pending.stage]
                    : "Думаю…"}
            </div>
          )}
          {thread?.proposal && (
            <Draft
              key={thread.proposal.id}
              proposal={thread.proposal}
              disabled={busy || Boolean(thread.pending)}
              onApply={() => void runAction("/apply/" + thread.proposal!.id)}
            />
          )}
        </div>
        <form
          className="chat-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {photoDraft && !tools && (
            <div className="photo-notice" role="status">
              <strong>Фото через OpenAI</strong>
              {photoQuota && <span>{quotaCaption(photoQuota)}</span>}
              Отправится описание, при правке — и прошлое изображение. Без личных данных.
            </div>
          )}
          {askOpenAI && (
            <div id="chat-openai-notice" className="chat-openai-notice">
              <IconButton
                title="Отменить платный ответ"
                onClick={() => setAskOpenAI(false)}
              >
                <X size={16} />
              </IconButton>
              <strong>Платный ответ {openAIModel.label}.</strong>{" "}
              {files.length
                ? "В OpenAI уйдут запрос и текст новых файлов."
                : "В OpenAI уйдёт запрос."}{" "}
              Не указывайте личные данные.
              <div className="chat-openai-controls">
                <label>
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                  />
                  Учитывать до 12 реплик OpenAI этого чата
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={saveDraft}
                    onChange={(e) => setSaveDraft(e.target.checked)}
                  />
                  Созданную работу сохранить новым черновиком
                </label>
                {!files.length && !!thread?.materials?.length && (
                  <label>
                    <input
                      type="checkbox"
                      checked={useMaterials}
                      onChange={(e) => setUseMaterials(e.target.checked)}
                    />
                    Передать текст файлов из чата ({thread.materials.join(", ")}
                    )
                  </label>
                )}
              </div>
            </div>
          )}
          {!askOpenAI && Boolean(thread?.materials?.length) && (
            <div className="chat-materials">
              <span title={thread?.materials?.join(", ")}>
                Документы в чате · {thread?.materials?.length}
              </span>
              <Button
                disabled={busy || Boolean(thread?.pending)}
                onClick={() => void runAction("/clear-materials")}
              >
                Убрать из контекста
              </Button>
            </div>
          )}
          {files.length > 0 && (
            <ul className="chat-attachments chat-uploaded">
              {files.map((file, index) => (
                <li key={file.name + index}>
                  <span>{file.name}</span>
                  <IconButton
                    title={"Убрать " + file.name}
                    disabled={busy}
                    onClick={() =>
                      setFiles(files.filter((_, i) => i !== index))
                    }
                  >
                    <X size={15} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <input
            type="file"
            hidden
            ref={fileInput}
            multiple
            accept={
              askOpenAI
                ? ".xlsx,.pdf,.docx,.txt,.md"
                : sourceFilesOnline
                  ? ".xlsx,.pdf,.png,.jpg,.jpeg,.docx,.txt,.md"
                  : ".pdf,.docx,.txt,.md"
            }
            onChange={(event) => attach(event.target.files)}
          />
          {tools && (
            <div className="simple-tools" aria-label="Инструменты помощника">
              <div className="simple-heading">
                <strong>Возможности</strong>
                <IconButton
                  title="Закрыть инструменты"
                  onClick={() => setTools(false)}
                >
                  <X size={18} />
                </IconButton>
              </div>
              <button
                type="button"
                disabled={busy || loading || isWorking}
                onClick={() => {
                  setTools(false);
                  fileInput.current?.click();
                }}
              >
                <Paperclip size={17} />
                Прикрепить файлы
              </button>
              {imageOnline && (
                <button type="button" aria-label="Создать фото"
                  disabled={busy || loading || isWorking || !!files.length || !!thread?.pending || photoQuota?.remaining === 0}
                  onClick={() => {
                    setTools(false);
                    setWebSearch(false);
                    setCollege(false);
                    suggestion(/^Сгенерируй фото/iu.test(message) ? message : "Сгенерируй фото " + message);
                  }}>
                  <Camera size={17} />
                  <span className="photo-menu">Создать фото · OpenAI
                    {photoQuota && <small>{quotaCaption(photoQuota)}</small>}
                  </span>
                </button>
              )}
              {!askOpenAI && (
                <>
                  {editors.includes(companion.screen) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTools(false);
                        companion.tools("sheet");
                      }}
                    >
                      <ClipboardList size={17} />
                      Заполнить
                    </button>
                  )}
                  <button
                    type="button"
                    aria-pressed={college}
                    disabled={busy || !!files.length || !!thread?.pending}
                    onClick={() => {
                      setTools(false);
                      setWebSearch(false);
                      setCollege(!college);
                      composer.current?.focus();
                    }}
                  >
                    <BookOpen size={17} />
                    Документы колледжа
                  </button>
                  {qwenOnline && (
                    <button
                      type="button"
                      aria-pressed={webSearch}
                      disabled={busy || isWorking}
                      onClick={() => {
                        setTools(false);
                        setCollege(false);
                        setWebSearch(!webSearch);
                        composer.current?.focus();
                      }}
                    >
                      <Globe size={17} />
                      Поиск в интернете
                    </button>
                  )}
                </>
              )}
              {openaiOnline && (
                <button
                  type="button"
                  aria-pressed={askOpenAI}
                  disabled={busy || loading || !!thread?.pending}
                  onClick={() => {
                    setTools(false);
                    setWebSearch(false);
                    setCollege(false);
                    setUseMaterials(false);
                    setAskOpenAI(!askOpenAI);
                    composer.current?.focus();
                  }}
                >
                  <MessageCircle size={17} />
                  {askOpenAI ? "Отключить OpenAI" : "OpenAI · платный ответ"}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setTools(false);
                  companion.tools("guide");
                }}
              >
                <Compass size={17} />
                Разделы платформы
              </button>
              {embedded && (
                <button
                  type="button"
                  onClick={() => {
                    setTools(false);
                    companion.move();
                  }}
                >
                  <ArrowLeftRight size={17} />
                  Переместить окно
                </button>
              )}
              <button
                type="button"
                disabled={!historyOnline || rulesBusy}
                onClick={() => {
                  setTools(false);
                  void toggleRules();
                }}
              >
                <Settings size={17} />
                Мои правила
              </button>
              {!askOpenAI && qwenOnline && (
                <label>
                  <SlidersHorizontal size={17} />
                  Глубина ответа
                  <select
                    aria-label="Глубина рассуждения"
                    value={effort}
                    disabled={busy || isWorking}
                    onChange={(e) => setEffort(e.target.value)}
                  >
                    <option value="auto">Авто</option>
                    {Object.entries(chatEfforts).map(([key, mode]) => (
                      <option value={key} key={key}>
                        {mode.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!askOpenAI && (
                <label className="chat-target">
                  <span>Работа для чата</span>
                  <select
                    value={selected}
                    disabled={busy || loading || isWorking}
                    onChange={(event) => setSelected(event.target.value)}
                  >
                    <option value="">Без привязки</option>
                    {targetOptions.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!askOpenAI &&
                (files.length > 0 || thread?.materials?.length) &&
                !message.trim() &&
                !isWorking && (
                  <Button
                    disabled={busy || loading}
                    onClick={() => {
                      setTools(false);
                      suggestion(
                        "Составь банк из 10 заданий по всем загруженным материалам. Перепроверь каждое задание.",
                      );
                    }}
                  >
                    Банк из 10 заданий
                  </Button>
                )}
              {!askOpenAI && originalTask && !message.trim() && !isWorking && (
                <Button
                  disabled={busy || loading}
                  onClick={() => {
                    setTools(false);
                    suggestion(originalTask);
                  }}
                >
                  Повторить исходное задание
                </Button>
              )}
            </div>
          )}
          {(webSearch || college) && (
            <button
              type="button"
              className="chat-context"
              onClick={() => {
                setCollege(false);
                setWebSearch(false);
              }}
            >
              {college
                ? "Документы колледжа"
                : "Поиск через DuckDuckGo · запрос уйдёт в интернет"}
              <X size={15} />
            </button>
          )}
          {!askOpenAI && selected && (
            <button
              type="button"
              className="chat-context"
              title="Убрать привязку к работе"
              disabled={busy || loading || isWorking}
              onClick={() => setSelected("")}
            >
              <span>
                {targetOptions.find((item) => item.id === selected)?.title ||
                  "Текущая работа"}
              </span>
              <X size={15} />
            </button>
          )}
          <div className="simple-input">
            <button
              type="button"
              className="simple-plus"
              aria-label="Инструменты помощника"
              title="Файлы и другие возможности"
              aria-expanded={tools}
              onClick={() => {
                setHistoryOpen(false);
                setTools(!tools);
              }}
            >
              {tools ? <X size={20} /> : <Plus size={21} />}
            </button>
            <textarea
              aria-label="Сообщение помощнику"
              aria-describedby={askOpenAI ? "chat-openai-notice" : undefined}
              ref={composer}
              rows={1}
              maxLength={maxChatMessage}
              placeholder={
                college && !askOpenAI && !files.length
                  ? "Вопрос по документам колледжа…"
                  : thread?.pending?.state === "clarify"
                    ? "Ответьте на уточнение…"
                    : "Задайте вопрос…"
              }
              value={message}
              disabled={busy && !isWorking}
              onFocus={() => setTools(false)}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void submit();
                }
              }}
            />

            {thread?.pending && (
              <button
                type="button"
                className="simple-stop"
                disabled={busy}
                title="Остановить"
                aria-label="Остановить"
                onClick={() => void runAction("/cancel")}
              >
                <Square size={16} />
              </button>
            )}
            {!isWorking && (
              <button
                type="submit"
                aria-label={askOpenAI ? "Отправить в OpenAI" : "Отправить"}
                title={askOpenAI ? "Отправить в OpenAI" : "Отправить"}
                className="chat-send"
                disabled={
                  !status ||
                  busy ||
                  loading ||
                  (!message.trim() && !files.length)
                }
              >
                <ArrowUp size={20} />
              </button>
            )}
          </div>
        </form>
      </section>
    </div>}
    </>
  );
}
