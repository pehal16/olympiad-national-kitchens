import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Copy,
  Download,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageCircle,
  Paperclip,
  Plus,
  Send,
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
import type { Companion } from "./Chef";
import { pages, editors, profileFor } from "../shared/companion.mjs";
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
  student: "Word для студентов", teacher: "Word с ключами", quiz: "HTML-тест", score: "HTML-тест без разбора",
};
type Turn = {
  id: string;
  role: "user" | "assistant";
  navigate?:string;
  college?:{id:string;title:string;url:string;locator?:string}[];
  text: string;
  attachments?: string[];
  sources?: Link[];
  projects?: Link[];
  assignment?: { primary: AssignmentVariant; reveal: boolean };
  artifact?: { title: string; format: "html" | "docx" | "md"; reconciliation?: boolean };
  picture?: Picture;
  pictures?: Picture[];
  study?: { files: string[]; outline: { file: number; locator: string; topic: string }[] };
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
      <a className="chat-web-preview" href={picture.page} target="_blank" rel="noopener noreferrer"
        aria-label={"Открыть оригинал «" + picture.title + "»"}>
        {unavailable
          ? <span>Превью недоступно · открыть источник</span>
          : <img src={picture.preview} alt={picture.title} loading="lazy"
              referrerPolicy="no-referrer" onError={() => setUnavailable(true)} />}
      </a>
      <div className="chat-web-credit">
        <h3>{picture.title}</h3>
        <p>{picture.creator || "Автор не указан"}</p>
        <p>
          <a href={picture.page} target="_blank" rel="noopener noreferrer">{picture.source}</a>
          {picture.width && picture.height ? " · " + picture.width + " × " + picture.height : ""}
        </p>
        <p>
          {picture.licenseUrl
            ? <a href={picture.licenseUrl} target="_blank" rel="noopener noreferrer">{picture.license}</a>
            : picture.license}
          <span className="chat-web-terms">{picture.terms}</span>
        </p>
        <Button onClick={() => void copyAttribution()}><Copy size={15} /> Скопировать подпись</Button>
        {copyStatus && <p role="status">{copyStatus}</p>}
        {copyStatus.startsWith("Скопируйте") && <pre>{picture.attribution}</pre>}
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
  companion, onNavigate,
  initialProject,
  onOpen,
}: {
  initialProject: string;
  embedded?: boolean;
  initialMessage?: string;
  companion?:Companion;
  onNavigate?:(target:string)=>void;
  onOpen: (id: string) => void;
}) {
  const pointer = "assistant-last-" + (companion?.uid || "");
  const specialty = profileFor(companion?.persona);
  const [college, setCollege] = useState(false);
  const restore = () => {
    try {
      return sessionStorage.getItem(pointer) || "";
    } catch {
      return "";
    }
  };
  const initialThread = embedded
    ? restore()
    : new URLSearchParams(location.search).get("thread") || "";
  const [thread, setThread] = useState<Thread | null>(null);
  const [threads, setThreads] = useState<Link[]>([]);
  const [projects, setProjects] = useState<Link[]>([]);
  const [selected, setSelected] = useState(initialProject);
  const [message, setMessage] = useState(initialMessage);
  const [remember, setRemember] = useState(true);
  const [useMaterials, setUseMaterials] = useState(false);
  const [saveDraft, setSaveDraft] = useState(true);
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<boolean | null>(null);
  const [qwenOnline, setQwenOnline] = useState(false);
  const [openaiOnline, setOpenaiOnline] = useState(false);
  const [askOpenAI, setAskOpenAI] = useState(false);
  const [effort, setEffort] = useState<keyof typeof chatEfforts>("standard");
  const [webSearch, setWebSearch] = useState(false);
  const [historyOnline, setHistoryOnline] = useState<boolean | null>(null);
  const [sourceFilesOnline, setSourceFilesOnline] = useState(false);
  const [imageOnline, setImageOnline] = useState(false);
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
  const imageSearchTurn = useRef<HTMLElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);

  function setAddress(id: string) {
    if (embedded) { try{if(id)sessionStorage.setItem(pointer,id);else sessionStorage.removeItem(pointer)}catch{} return; }
    const url = new URL(location.href);
    url.searchParams.set("view", "chat");
    if (id) url.searchParams.set("thread", id);
    else url.searchParams.delete("thread");
    history.replaceState(null, "", url);
  }

  async function open(id: string) {
    active.current = id;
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
        if (embedded && (e as any).status === 404) {
          active.current = "";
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
          setQwenOnline(value.qwenOnline === true);
          const available =
            value.openaiModel === openAIModel.id && value.chatOnline === true && value.historyOnline === true;
          setOpenaiOnline(available);
          if (!available) setAskOpenAI(false);
          setHistoryOnline(value.historyOnline === true);
          setSourceFilesOnline(value.sourceFilesOnline === true);
          setImageOnline(value.imageOnline === true);
        })
        .catch(() => {
          if (!live) return;
          setStatus(false);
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
  const showing = companion?.visible;
  useEffect(() => {
    companion?.status(
      isWorking || busy
        ? "Обдумываю…"
        : status === null
          ? "Подключаюсь…"
          : status
            ? "На связи"
            : "Нет подключения",
    );
  }, [isWorking, busy, status]);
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
    if (embedded && !thread && !message) setSelected(initialProject);
  }, [initialProject, thread, embedded]);
  useEffect(() => {
    if (!companion) return;
    setAskOpenAI(false);
  }, [companion?.persona]);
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
  useEffect(() => {
    const box = transcript.current;
    if (!box) return;
    const result = imageSearchTurn.current;
    box.scrollTop = result
      ? box.scrollTop + result.getBoundingClientRect().top - box.getBoundingClientRect().top
      : box.scrollHeight;
  }, [threadId, lastMessage, thread?.proposal?.id]);

  function receive(value: Thread) {
    if (value.pending || value.id !== active.current) setAskOpenAI(false);
    active.current = value.id;
    setThread(value);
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
    if (
      busy ||
      loading ||
      isWorking ||
      !status ||
      (askOpenAI && (!openaiOnline || shortcut !== undefined || thread?.pending)) ||
      (!instruction.trim() && !files.length)
    )
      return;
    setBusy(true);
    setError("");
    const target = thread?.id;
    const form = new FormData();
    form.set("instruction", instruction);
    if (askOpenAI) {
      form.set("provider", "openai");
      form.set("cabinet", (remember ? "recent" : "fresh") + (files.length || (useMaterials && thread?.materials?.length) ? "-files" : ""));
      if (saveDraft) form.set("saveDraft", "yes");
      for (const file of files) form.append("lectures", file);
    } else {
      if (companion) {
        form.set("companion", companion.persona);
        form.set("screen", companion.screen);
      }
      if (college && !files.length && !webSearch) form.set("college", "yes");
      form.set("projectId", selected);
      if (qwenOnline) {
        form.set("effort", effort);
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
        route + "/" + thread.id + "/turns/" + turn.id + "/document" + (variant ? "?variant=" + variant : ""),
      );
      const name = turn.artifact.title
        .replace(/[\\/:*?"<>|]/gu, "-")
        .slice(0, 110);
      const suffix = variant === "teacher" ? " — ключи.docx" : variant === "student" ? " — бланк.docx"
        : variant ? " — тест.html" : "." + turn.artifact.format;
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
    if(list?.length)setCollege(false);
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
  const sourceTurn = thread?.messages.slice().reverse().find(turn => turn.role === "user" && turn.sources?.length);
  const originalTask = !files.length && thread?.materials?.length && sourceTurn &&
    thread.messages.some(turn => turn.study?.outline.length) &&
    /вопрос|задани|тест|банк/iu.test(sourceTurn.text) ? sourceTurn.text : "";
  const latestDocument = thread?.messages.slice().reverse().find((turn) => turn.artifact)?.id;
  const suggestion = (text: string) => {
    setAskOpenAI(false);
    setMessage(text);
    composer.current?.focus();
  };

  return (
    <div className={embedded ? "chat-layout chat-docked" : "chat-layout"}>
      <aside className="chat-sidebar">
        <div className="chat-sidebar-top">
          <Button
            disabled={busy}
            onClick={() => {
              void open("");
              composer.current?.focus();
            }}
          >
            <Plus size={17} /> Новый чат
          </Button>
          <button
            type="button"
            className="button chat-history-toggle"
            aria-expanded={historyOpen}
            aria-controls={embedded?"helper-chat-list":"assistant-chat-list"}
            onClick={() => setHistoryOpen(!historyOpen)}
          >
            <History size={15}/> История
          </button>
          {!askOpenAI && <button type="button" className={"button buddy-docs"+(college?" chat-web-active":"")}
            aria-pressed={college} disabled={busy||!!files.length||!!thread?.pending}
            title="Искать следующий ответ по документам колледжа"
            onClick={()=>{setWebSearch(false);setCollege(!college);composer.current?.focus()}}>
            <BookOpen size={15}/>Колледж
          </button>}
        </div>
        <div
          id={embedded?"helper-chat-list":"assistant-chat-list"}
          className={"chat-thread-list" + (historyOpen ? " open" : "")}
        >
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
      <section className="chat-panel" aria-label="ИИ-чат преподавателя">
        <header className="chat-header">
          <div>
            <h1>ИИ-чат</h1>
            <span className={status ? "chat-connected" : "muted"}>
              {status === null
                ? "Проверяем подключение…"
                : status
                  ? "Подключён"
                  : historyOnline
                    ? "История подключена · модель недоступна"
                    : "Компьютер колледжа недоступен"}
            </span>
          </div>
          <div className="chat-header-actions">
            <Button
              disabled={!historyOnline || rulesBusy}
              aria-expanded={rules !== null}
              aria-controls={rules !== null ? "assistant-rules" : undefined}
              onClick={() => void toggleRules()}
            >
              Мои правила
            </Button>
            {thread && (
              <IconButton
                title="Удалить чат"
                disabled={busy}
                onClick={() => setDeleting(!deleting)}
              >
                <Trash2 size={18} />
              </IconButton>
            )}
          </div>
        </header>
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
            <span>Удалить переписку этого чата?</span>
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
          ) : !thread?.messages.length && companion ? (
            <div className="buddy-home">
              <small>{destinations[companion.screen]?.[0] || "Кабинет"}</small>
              <h2>{college?"Спросите о колледже":"Чем помочь?"}</h2>
              <p>{college?"Найду официальный документ, покажу страницу и ссылку на оригинал.":"Подскажу, где что находится, найду положение или помогу подготовить занятие."}</p>
              {(college?["Какой режим занятий в колледже?","Как вести журнал учебных занятий?","Найди положение о стипендиях"]:["Что можно сделать на этой странице?",specialty.example,specialty.task,"Какие правила внутреннего распорядка в колледже?"]).map(q=>
              <button type="button" key={q} disabled={!status||busy} onClick={()=>{if(message||files.length||askOpenAI)suggestion(q);else void submit(q)}}>{q}<ArrowRight size={16}/></button>)}
            </div>
          ) : !thread?.messages.length ? (
            <div className="chat-welcome">
              <h2>{embedded ? "Что подготовить?" : "Чем помочь?"}</h2>
              <p>
                Задайте вопрос, продолжите разговор или прикрепите материалы для работы.
              </p>
              <div className="chat-suggestions">
                {openaiOnline && <Button onClick={() => {
                  setAskOpenAI(true);
                  setWebSearch(false);
                  setUseMaterials(false);
                  if (!message) setMessage("Создай олимпиаду из двух туров с тестом и заданием на соответствие по теме ");
                  composer.current?.focus();
                }}>Олимпиада с OpenAI</Button>}
                <Button
                  onClick={() =>
                    suggestion(
                      "Составь 5 вопросов по мясу, 10 по дрожжевому тесту и 2 интерактивных задания по горячим блюдам.",
                    )
                  }
                >
                  Составить задания
                </Button>
                <Button
                  onClick={() =>
                    suggestion(
                      "Проверь выбранную работу. Сколько в ней заданий и что нужно исправить?",
                    )
                  }
                >
                  Проверить работу
                </Button>
                <Button
                  onClick={() =>
                    suggestion(
                      "Предложи план урока и варианты задания для самостоятельной работы по теме ",
                    )
                  }
                >
                  Обсудить тему
                </Button>
                <Button
                  onClick={() => suggestion("Подготовь HTML-документ по теме ")}
                >
                  Сделать HTML
                </Button>
                <Button onClick={() => suggestion("Найди фотографии ")}>
                  <ImageIcon size={16} /> Найти изображения
                </Button>
                {imageOnline && (
                  <Button
                    onClick={() => suggestion("Нарисуй учебную иллюстрацию ")}
                  >
                    Сделать иллюстрацию
                  </Button>
                )}
              </div>
            </div>
          ) : (
            thread.messages.map((turn) => (
              <article
                className={"chat-turn chat-turn-" + turn.role + (turn.webImages?.length ? " chat-turn-gallery" : "")}
                key={turn.id}
                ref={turn.id === lastMessage && turn.imageSearchLinks?.length ? imageSearchTurn : null}
              >
                <h2>{turn.role === "user" ? "Вы" : "Помощник"}</h2>
                <p>
                  <MathText text={turn.text} />
                </p>
                {turn.navigate&&destinations[turn.navigate]&&(!companion||companion.allow(turn.navigate)) &&
                 (companion || onNavigate) && (turn.navigate!==companion?.screen||editors.includes(turn.navigate)) &&
                 <Button kind="buddy-jump" onClick={()=>companion?companion.go(turn.navigate!,thread.messages[thread.messages.indexOf(turn)-1]?.text||""):onNavigate?.(turn.navigate!)}>
                   {turn.navigate===companion?.screen?"Заполнить здесь":"Открыть · "+destinations[turn.navigate][0]} <ArrowRight size={15}/>
                 </Button>}
                {turn.college?.length ? <div className="buddy-links">
                 <small>{turn.citations?.length?"Документы колледжа":"Для самостоятельной проверки"}</small>
                 {turn.college.filter(s=>/^https:\/\/gorlkts\.gosuslugi\.ru\//.test(s.url)).map((s,idx)=>
                  <a key={idx} href={s.url} rel="noreferrer" target="_blank">
                  <BookOpen size={15}/><span>{s.title}{s.locator?" · "+s.locator:""}</span><ArrowUpRight size={14}/></a>)}
                </div>:null}
                {turn.study?.outline.length ? (
                  <details className="chat-evidence">
                    <summary>Разбор материалов по фрагментам · {turn.study.outline.length}</summary>
                    {turn.study.files.map((file, index) => (
                      <div key={index}>
                        <strong>{file}</strong>
                        <ul>
                          {turn.study!.outline.filter((part) => part.file === index).map(({ locator, topic }, n) => (
                            <li key={n}>{locator} · {topic}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </details>
                ) : null}
                {turn.imageSearchLinks?.length ? (
                  <nav className="chat-image-search-links" aria-label="Открыть поиск изображений">
                    {turn.imageSearchLinks.map(({ title, url }) => (
                      <a className="button" key={title} href={url} target="_blank" rel="noopener noreferrer">
                        {title} <ArrowUpRight size={14} />
                      </a>
                    ))}
                    {turn.id === lastMessage && turn.webImages?.length && !message.trim() && !files.length && !askOpenAI ? (
                      <Button disabled={busy || isWorking || !status} onClick={() => void submit("Покажи ещё фотографии")}>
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
                            href={API_BASE + route + "/" + thread.id + "/sources/" + turn.sources[index].id}
                            download={file}
                          >
                            {file}
                          </a>
                        ) : <span>{file}</span>}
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
                    <strong><FileText aria-hidden="true" size={18} /> {turn.artifact.title}</strong>
                    {([turn.assignment.primary, "student", "teacher", turn.assignment.reveal ? "quiz" : "score"] as AssignmentVariant[])
                      .filter((variant,index,all) => all.indexOf(variant) === index)
                      .map((variant) => (
                        <Button key={variant} disabled={Boolean(downloading)} kind={variant === turn.assignment?.primary ? "primary" : undefined}
                          onClick={() => void downloadArtifact(turn, variant)}>
                          <Download aria-hidden="true" size={16} />
                          {downloading === turn.id + variant ? "Загружаю…" : "Скачать " + assignmentLabels[variant]}
                        </Button>
                      ))}
                    <small>Откройте HTML в браузере. Ответы проверяются на устройстве, оценка в кабинет не отправляется. Ключи доступны в коде файла.</small>
                  </div>
                ) : turn.artifact && (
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
                        : "Скачать " + (turn.artifact.format === "docx" ? "Word" : turn.artifact.format.toUpperCase())}
                    </Button>
                    {turn.artifact.reconciliation && turn.id === latestDocument && (
                      <Button disabled={busy || isWorking || askOpenAI} onClick={() => {
                        if (!message.trim()) setMessage("Поправь отчёт. ");
                        composer.current?.focus();
                      }}>
                        Править в чате
                      </Button>
                    )}
                  </div>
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
                          alt="Сгенерированная иллюстрация"
                        />
                        <a
                          className="button"
                          href={imageUrl}
                          download={"illustration-" + (index + 1) + ".png"}
                        >
                          Скачать PNG
                        </a>
                      </div>
                    );
                  },
                )}
                {turn.webImages?.length ? (
                  <ul className="chat-web-gallery" aria-label="Найденные изображения">
                    {turn.webImages.map((picture) => <FoundImage picture={picture} key={picture.page} />)}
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
                    <summary>
                      {turn.feedback ? "Замечание сохранено" : "Что исправить"}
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
              {progress
                ? `${thread?.pending?.stage && ["study", "draft_bank", "check_bank"].includes(thread.pending.stage) ? assistantStages[thread.pending.stage] : "Готовлю и проверяю блок"} ${progress.block} из ${progress.total}…`
                : thread?.pending?.state === "queued"
                  ? "Запрос в очереди…"
                  : thread?.pending?.stage
                    ? assistantStages[thread.pending.stage] ||
                      "Помощник работает…"
                    : "Помощник работает…"}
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
          {askOpenAI ? (
            <div id="chat-openai-notice" className="chat-openai-notice">
              <strong>Платный ответ {openAIModel.label}.</strong>{" "}
              {files.length ? "В OpenAI уйдут запрос и текст новых файлов." : "В OpenAI уйдёт запрос."} Не указывайте личные данные.
              <div className="chat-openai-controls">
                <label><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />Учитывать до 12 реплик OpenAI этого чата</label>
                <label><input type="checkbox" checked={saveDraft} onChange={e => setSaveDraft(e.target.checked)} />Созданную работу сохранить новым черновиком</label>
                {!files.length && !!thread?.materials?.length && (
                  <label><input type="checkbox" checked={useMaterials} onChange={e => setUseMaterials(e.target.checked)} />
                    Передать текст файлов из чата ({thread.materials.join(", ")})</label>
                )}
              </div>
            </div>
          ) : (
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
          <textarea
            aria-label="Сообщение помощнику"
            aria-describedby={askOpenAI ? "chat-openai-notice" : undefined}
            ref={composer}
            rows={3}
            maxLength={maxChatMessage}
            placeholder={
              college&&!askOpenAI&&!files.length?"Вопрос по документам колледжа…":thread?.pending?.state === "clarify"
                ? "Ответьте на уточнение…"
                : "Напишите сообщение…"
            }
            value={message}
            disabled={busy && !isWorking}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit();
              }
            }}
          />
          <div className="chat-composer-actions">
            <input
              type="file"
              hidden
              ref={fileInput}
              multiple
              accept={askOpenAI ? ".xlsx,.pdf,.docx,.txt,.md" : sourceFilesOnline ? ".xlsx,.pdf,.png,.jpg,.jpeg,.docx,.txt,.md" : ".pdf,.docx,.txt,.md"}
              onChange={(event) => attach(event.target.files)}
            />
              <Button
                title={askOpenAI ? "Текст документов до 60 000 символов, без сканов и личных данных" : sourceFilesOnline ? "Excel, Word, PDF, PNG, JPG, TXT или MD" : "PDF, DOCX, TXT или MD"}
                disabled={busy || loading || isWorking}
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip size={17} /> Прикрепить файлы
              </Button>
            {!askOpenAI && (files.length > 0 || Boolean(thread?.materials?.length)) && !message.trim() && !isWorking && (
              <Button disabled={busy || loading}
                onClick={() => suggestion("Составь банк из 10 заданий по всем загруженным материалам. Перепроверь каждое задание.")}>
                Банк из 10 заданий
              </Button>
            )}
            {!askOpenAI && originalTask && !message.trim() && !isWorking && (
              <Button disabled={busy || loading} onClick={() => suggestion(originalTask)}>
                Повторить исходное задание
              </Button>
            )}
            {qwenOnline && !askOpenAI && (
              <>
                <select
                  aria-label="Глубина рассуждения"
                  title="Глубина рассуждения Qwen4"
                  value={effort}
                  disabled={busy || isWorking}
                  onChange={(event) => setEffort(event.target.value as keyof typeof chatEfforts)}
                >
                  {Object.entries(chatEfforts).map(([key, mode]) => (
                    <option key={key} value={key}>{mode.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className={webSearch ? "button chat-web-active" : "button"}
                  title="Искать в интернете. Поисковый запрос передаётся DuckDuckGo"
                  aria-pressed={webSearch}
                  disabled={busy || isWorking}
                  onClick={() => {setCollege(false);setWebSearch(!webSearch)}}
                >
                  <Globe size={17} /> Интернет
                </button>
              </>
            )}
            {openaiOnline && (
              <button
                type="button"
                className={askOpenAI ? "button chat-web-active" : "button"}
                aria-pressed={askOpenAI}
                title={
                  thread?.pending
                      ? "Завершите текущий запрос"
                      : askOpenAI
                        ? "Вернуться к локальному помощнику"
                        : "Платный ответ " + openAIModel.label + " на одно сообщение"
                }
                disabled={busy || loading || Boolean(thread?.pending)}
                onClick={() => {
                  setWebSearch(false);
                  setUseMaterials(false);
                  setCollege(false);
                  setAskOpenAI(!askOpenAI);
                  composer.current?.focus();
                }}
              >
                {askOpenAI ? "Отмена" : "OpenAI"}
              </button>
            )}
            {thread?.pending && (
              <Button disabled={busy} onClick={() => void runAction("/cancel")}>
                <Square size={14} /> Остановить
              </Button>
            )}
            <Button
              type="submit"
              kind="primary chat-send"
              disabled={
                !status ||
                busy ||
                loading ||
                isWorking ||
                (!message.trim() && !files.length)
              }
            >
              <Send size={17} /> {askOpenAI ? "Отправить в OpenAI" : "Отправить"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
