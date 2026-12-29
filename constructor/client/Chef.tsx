import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  ChevronDown,
  Check,
  Minus,
  Maximize2,
  Minimize2,
  ArrowLeft,
} from "lucide-react";
import { ChefSlot } from "./ChefSlot";
import { CompanionFace } from "./CompanionFace";
import {
  editors,
  pages,
  profiles,
  profileFor,
  canVisit,
  marksRequest,
} from "../shared/companion.mjs";
import "./chef.css";

const DockChat = lazy(() => import("./AssistantChat"));
const menu = [
  "projects",
  "chat",
  "grade-sheets",
  "semester-sheets",
  "scholarships",
  "teacher-reports",
  "shared-sheets",
  "materials",
  "bank",
  "templates",
  "people",
  "system",
  "settings",
  "help",
];
type Account = { id: string; role: string; permissions?: any };
export type Companion = {
  screen: string;
  persona: string;
  uid: string;
  toolbar: HTMLDivElement | null;
  tools: (mode: "sheet" | "guide") => void;
  move: () => void;
  visible: boolean;
  go: (target: string, text: string) => void;
  status: (state: string) => void;
  allow: (target: string) => boolean;
};
const titles: Record<string, string[]> = pages;
function pref(key: string, defaultValue: string) {
  try {
    return localStorage.getItem(key) || defaultValue;
  } catch {
    return defaultValue;
  }
}
export function LoginCompanion() {
  const [open, show] = useState(false);
  const [answer, reply] = useState("");
  if (!open)
    return (
      <button
        type="button"
        className="chef-launch"
        aria-label="Помощь со входом"
        onClick={() => show(true)}
      >
        <CompanionFace kind="chef" />
        <span />
        <span className="buddy-tip">Как войти?</span>
      </button>
    );
  const topics = [
    [
      "Как создать профиль?",
      "Нажмите «Создать профиль», укажите ФИО, придумайте пароль и отправьте заявку. Войти можно после одобрения.",
    ],
    [
      "Забыли пароль?",
      "На форме входа нажмите «Забыли пароль?» и отправьте запрос. Пароль и ссылку для восстановления не пересылайте в чат.",
    ],
    [
      "Где мой чат?",
      "После входа нажмите на персонажа в углу страницы. Через его имя можно сменить специальность, а через «История» открыть свои диалоги.",
    ],
  ];
  return (
    <section
      className="chef-panel buddy-login"
      aria-label="Помощь со входом"
      onKeyDown={(e) => {
        if (e.key === "Escape") show(false);
      }}
    >
      <header>
        <CompanionFace kind="chef" />
        <strong>Помощь со входом</strong>
        <button
          style={{ marginLeft: "auto" }}
          aria-label="Свернуть помощника"
          onClick={() => show(false)}
        >
          <Minus size={18} />
        </button>
      </header>
      <div className="chef-scroll buddy-map">
        {answer && <p role="status">{answer}</p>}
        {topics.map(([q, a]) => (
          <button key={q} onClick={() => reply(a)}>
            {q}
            <ArrowRight size={15} />
          </button>
        ))}
      </div>
    </section>
  );
}

export default function Chef({
  view,
  project,
  user,
  navigate,
  children,
}: {
  view: string;
  project: string;
  user: Account;
  navigate: (view: string, id?: string) => Promise<void>;
  children: ReactNode;
}) {
  const full = view === "chat";
  const [floating, show] = useState(false);
  const open = full || floating;
  const [mounted, mount] = useState(full);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [fillTarget, setFillTarget] = useState("");
  const [mode, tab] = useState("chat");
  const [request, ask] = useState("");
  useEffect(() => {
    if (full) {
      mount(true);
      show(false);
      tab("chat");
      choose(false);
    }
    if (fillTarget === view) {
      show(true);
      tab("sheet");
      setFillTarget("");
    } else {
      if (fillTarget) setFillTarget("");
      ask("");
      if (mode === "sheet") tab("chat");
    }
  }, [view]);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [choosing, choose] = useState(false);
  const [wide, expand] = useState(false);
  const [state, status] = useState("Подключаюсь…");
  const storage = "cabinet-helper-v2-" + user.id;
  const [persona, setPersona] = useState(() => {
    const p = pref(storage, "chef");
    return Object.hasOwn(profiles, p) ? p : "chef";
  });
  const [left, move] = useState(
    () => pref(storage + "-side", "right") === "left",
  );
  const [unread, notify] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const previous = useRef(state);
  const [speaking, speak] = useState(false);
  useEffect(() => {
    if (!speaking) return;
    const timer = window.setTimeout(() => speak(false), 2000);
    return () => window.clearTimeout(timer);
  }, [speaking]);
  const editor = editors.includes(view);
  const info = profileFor(persona);
  const allow = (target: string) => !!canVisit(target, user);
  const page = allow(view) ? titles[view] : titles.projects;
  const thinking = state === "Обдумываю…";
  useEffect(() => {
    if (
      previous.current === "Обдумываю…" &&
      state === "На связи" &&
      (!open || mode !== "chat")
    )
      notify(true);
    if (open && mode === "chat") notify(false);
    if (previous.current === "Обдумываю…" && state === "На связи") speak(true);
    previous.current = state;
  }, [state, open, mode]);
  useEffect(() => {
    if (!editor && mode === "sheet") tab("chat");
  }, [editor, mode]);
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true });
  }, [open]);
  function close() {
    show(false);
    choose(false);
    requestAnimationFrame(() =>
      launcher.current?.focus({ preventScroll: true }),
    );
  }
  function save(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }
  function jump(target: string, question = "") {
    if (!allow(target)) return;
    const fill = editors.includes(target) && Boolean(question);
    if (fill) ask(question);
    choose(false);
    if (target !== view) {
      if (fill) setFillTarget(target);
      void navigate(target);
    }
    tab(fill && target === view ? "sheet" : "chat");
  }
  const onLeft = left ? " is-left" : "";
  return (
    <ChefSlot.Provider value={{ host, request }}>
      {children}
      {!open && (
        <button
          type="button"
          ref={launcher}
          className={"chef-launch " + (thinking ? "is-thinking" : "") + onLeft}
          title={info.name + " · Открыть мини-чат"}
          aria-label={
            "Открыть помощника " +
            (persona === "chef" ? "Поварёнка" : info.name)
          }
          onClick={() => {
            mount(true);
            show(true);
          }}
        >
          <CompanionFace kind={persona} />
          <span className={unread ? "is-new" : ""}>{unread ? "1" : ""}</span>
          <span className="buddy-tip">
            {unread
              ? "Готов ответ"
              : thinking
                ? "Обдумываю…"
                : info.name + " · Спросить"}
          </span>
        </button>
      )}
      <section
        hidden={!open}
        ref={panel}
        tabIndex={-1}
        role="region"
        aria-label={info.name}
        data-profession={persona}
        className={
          "chef-panel cabinet-helper" +
          (full ? " is-page" : onLeft) +
          (wide ? " is-wide" : "") +
          (thinking ? " is-thinking" : speaking ? " is-speaking" : "")
        }
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            if (choosing) choose(false);
            else if (mode !== "chat") tab("chat");
            else if (!full) close();
          }
        }}
      >
        <header>
          <button
            className="buddy-identity"
            title="Сменить помощника"
            aria-label="Сменить помощника"
            aria-expanded={choosing}
            type="button"
            onClick={() => choose(!choosing)}
          >
            <CompanionFace kind={persona} />
            <span>
              <strong>
                {info.name}
                <ChevronDown size={15} />
              </strong>
              <small role="status">{state}</small>
            </span>
          </button>
          <div
            className="buddy-toolbar"
            hidden={choosing || mode !== "chat"}
            ref={setToolbar}
          />
          {!full && (
            <>
              <button
                type="button"
                className="buddy-wide"
                title={wide ? "Обычный размер" : "Расширить окно"}
                onClick={() => expand(!wide)}
              >
                {wide ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
              </button>
              <button
                type="button"
                aria-label="Свернуть помощника"
                title="Свернуть помощника"
                onClick={close}
              >
                <Minus size={20} />
              </button>
            </>
          )}
        </header>
        {choosing && (
          <div className="buddy-picker">
            <strong>Выберите помощника</strong>
            {Object.entries(profiles).map(([k, p]) => (
              <button
                key={k}
                type="button"
                aria-pressed={persona === k}
                onClick={() => {
                  setPersona(k);
                  save(storage, k);
                  choose(false);
                  tab("chat");
                }}
              >
                <CompanionFace kind={k} />
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.skill}</small>
                </span>
                {persona === k && <Check size={18} />}
              </button>
            ))}
            <small>
              Меняются примеры и специализация. Переписка сохранится.
            </small>
          </div>
        )}
        {mode !== "chat" && (
          <button
            className="buddy-back"
            type="button"
            onClick={() => {
              tab("chat");
              ask("");
            }}
          >
            <ArrowLeft size={16} /> К переписке
          </button>
        )}
        {mode === "guide" && (
          <div className="chef-scroll buddy-map">
            <small>Вы здесь</small>
            <h3>{page[0]}</h3>
            <p>{page[1]}</p>
            {menu
              .filter((k) => k !== view && allow(k))
              .map((k) => (
                <button key={k} type="button" onClick={() => jump(k)}>
                  {titles[k][0]}
                  <ArrowRight size={16} />
                </button>
              ))}
          </div>
        )}
        {editor && (
          <div className="chef-scroll" hidden={mode !== "sheet"}>
            {marksRequest(request) && (
              <p className="buddy-marks-note">
                Оценки не отправлены в чат. Выберите нужную группу и предмет в
                ведомости, затем проверьте строки перед переносом.
              </p>
            )}
            <div ref={setHost} />
          </div>
        )}
        {(mounted || full) && (
          <div className="chef-dialog" hidden={!open || mode !== "chat"}>
            <Suspense fallback={<p>Открываю историю…</p>}>
              <DockChat
                embedded={!full}
                initialProject={view === "builder" || full ? project : ""}
                onOpen={(id) => void navigate("builder", id)}
                companion={{
                  uid: user.id,
                  toolbar,
                  tools: tab,
                  move: () => {
                    save(storage + "-side", left ? "right" : "left");
                    move(!left);
                  },
                  screen: view,
                  persona,
                  visible: open && mode === "chat",
                  status,
                  allow,
                  go: jump,
                }}
              />
            </Suspense>
          </div>
        )}
      </section>
    </ChefSlot.Provider>
  );
}
