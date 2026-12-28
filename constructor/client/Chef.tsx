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
  Compass,
  MessageCircle,
  Minus,
  ClipboardList,
  Send,
} from "lucide-react";
import { ChefSlot } from "./ChefSlot";
import "./chef.css";

const DockChat = lazy(() => import("./AssistantChat"));
const guides: [RegExp, string, string, string][] = [
  [
    /стипенд|стипендия/i,
    "scholarships",
    "Стипендии",
    "Выберите группу в «Моих списках». Если есть готовая семестровая ведомость, проверьте источник и отметки перед печатью.",
  ],
  [
    /(?<!\p{L})готов.{0,18}ведом|ведом.{0,18}друг|коллег.{0,12}ведом/iu,
    "shared-sheets",
    "Готовые ведомости",
    "Выберите группу и период. Здесь видны завершённые ведомости, которые доступны вам для просмотра.",
  ],
  [
    /отч[её]т|успеваем|час[ыоа]/i,
    "teacher-reports",
    "Отчёты",
    "Выберите вид отчёта и отделение. У каждого варианта есть своё сохранение. Проверьте период перед выгрузкой.",
  ],
  [
    /семестр|куратор|сводн/i,
    "semester-sheets",
    "Семестровые ведомости",
    "Выберите группу и семестр. Проверьте список и предметы. В панели «Заполнить» можно внести готовые оценки по выбранному предмету.",
  ],
  [
    /ведом|билет|оценк|диф.?зач|аттест|зач[её]т/i,
    "grade-sheets",
    "Аттестационные ведомости",
    "Выберите группу, вид аттестации и предмет. Я подставлю список из справочника. Для вставки оценок откройте «Заполнить» и проверьте строки.",
  ],
  [
    /пригла|регистрац|доступ преподав|заявк/i,
    "people",
    "Доступы",
    "Здесь доступны приглашения или заявки в пределах ваших прав. Скопируйте ссылку и передайте её преподавателю лично.",
  ],
  [
    /парол|профил|безопасн|выйти/i,
    "settings",
    "Настройки",
    "Откройте настройки кабинета через своё имя. Там можно сменить пароль и проверить активные входы.",
  ],
  [
    /сертифик|наград|диплом|шаблон/i,
    "templates",
    "Шаблоны документов",
    "Откройте нужный шаблон или создайте новый. Проверьте расположение полей на макете.",
  ],
  [
    /банк|материал/i,
    "bank",
    "Банк заданий",
    "Сохранённые задания можно использовать в других работах. Для подготовки заданий по лекции откройте ИИ-чат и прикрепите файл.",
  ],
  [
    /прикреп|лекци|документ|ворд|word|нейросет|openai|ии.чат/i,
    "chat",
    "ИИ-чат",
    "Нажмите «Прикрепить файлы» и опишите задачу. Для работы с OpenAI владелец выбирает его перед отправкой. Работы остаются черновиками до проведения.",
  ],
  [
    /тест|экзамен|олимп|работ|конструктор|результат|участник|провес|запус/i,
    "projects",
    "Мои работы",
    "Откройте работу или создайте новую. В редакторе проверьте туры и ключи, затем переходите к проведению. Для создания по описанию выберите ИИ-чат.",
  ],
  [
    /помощ|навигац|инструкц/i,
    "help",
    "Помощь",
    "Откройте пошаговые инструкции по созданию и проведению работ.",
  ],
];
const editors = ["grade-sheets", "semester-sheets", "scholarships"];
const samples = [
  "Как создать тест?",
  "Где готовые ведомости?",
  "Как внести оценки?",
  "Как прикрепить лекцию?",
];

function Portrait() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      width="46"
      height="46"
      fill="none"
    >
      <circle cx="32" cy="32" r="31" fill="#fff2d5" />
      <g
        stroke="#234941"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M13 56q17-18 38 0l-5 4H18z" fill="#fcfcfa" />
        <path d="M23 48l10 5 8-5 1 6-9 3-10-4z" fill="#ec6943" />
        <path
          d="M15 32c-9-2-7 10 0 10 6 15 29 15 34 0 7 0 9-12 0-10V21H15z"
          fill="#ffd2a6"
        />
        <path
          d="M16 32l-2-8C1 15 13 4 23 10c4-9 18-8 20 1 13-4 19 11 7 15l-2 6q-15-4-32 0Z"
          fill="white"
        />
        <path d="M15 26q17-5 34 0m-26-4-2-5m18 5 2-5" stroke="#80b8a7" />
        <path d="M24 35v2m16-2v2" strokeWidth="3" />
        <path d="M27 42q5 7 11 0" />
      </g>
      <path
        d="M18 40h4m20 0h4"
        stroke="#ed9272"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function Chef({
  view,
  project,
  canPeople,
  navigate,
  children,
}: {
  view: string;
  project: string;
  canPeople: boolean;
  navigate: (next: string, id?: string) => Promise<void>;
  children: ReactNode;
}) {
  const [open, show] = useState(false);
  const [mode, setMode] = useState("guide");
  const [asked, setAsked] = useState("");
  const [text, setText] = useState("");
  const [seed, setSeed] = useState("");
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const editor = editors.includes(view);
  const allowed = guides.filter((g) => g[1] !== "people" || canPeople);
  const result = asked
    ? allowed.find((g) => g[0].test(asked))
    : allowed.find((g) => g[1] === (view === "builder" ? "projects" : view));
  const [mounted, mount] = useState(false);
  function close() {
    show(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }
  useEffect(() => {
    if (open) panel.current?.focus();
  }, [open]);
  useEffect(() => {
    if ((mode === "sheet" && !editor) || (mode === "chat" && view === "chat"))
      setMode("guide");
  }, [view, mode, editor]);
  function ai(prompt = "") {
    if (view === "chat") {
      close();
      return;
    }
    if (prompt) setSeed(prompt);
    mount(true);
    setMode("chat");
  }
  function ask(query: string) {
    const q = query.trim();
    if (!q) return;
    setAsked(q);
    setText("");
    const route = allowed.find((g) => g[0].test(q))?.[1];
    if (editor && route === view && !/^(?:как|почему|где|зачем)/iu.test(q))
      setMode("sheet");
    else if (!route && view !== "chat" && !mounted && !editor) ai(q);
  }
  async function jump(target: string) {
    if (view !== target) await navigate(target);
    if (editors.includes(target)) setMode("sheet");
    else close();
  }
  return (
    <ChefSlot.Provider value={{ host, request: asked }}>
      {children}
      {!open && (
        <button
          ref={launcher}
          type="button"
          className="chef-launch"
          title="Поварёнок · помощь по платформе"
          aria-label="Открыть помощника Поварёнка"
          onClick={() => {
            if (
              (mode === "sheet" && !editor) ||
              (mode === "chat" && view === "chat")
            )
              setMode("guide");
            else if (editor && mode === "guide") setMode("sheet");
            show(true);
          }}
        >
          <Portrait />
        </button>
      )}
      <section
        hidden={!open}
        className="chef-panel"
        role="region"
        aria-label="Поварёнок"
        ref={panel}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
      >
        <header>
          <Portrait />
          <div>
            <strong>Поварёнок</strong>
            <small>Помощник преподавателя</small>
          </div>
          <button type="button" aria-label="Свернуть помощника" onClick={close}>
            <Minus size={20} />
          </button>
        </header>
        <nav aria-label="Возможности помощника">
          <button
            type="button"
            aria-pressed={mode === "guide"}
            onClick={() => setMode("guide")}
          >
            <Compass size={16} />
            Подсказки
          </button>
          {editor && (
            <button
              type="button"
              aria-pressed={mode === "sheet"}
              onClick={() => setMode("sheet")}
            >
              <ClipboardList size={16} />
              Заполнить
            </button>
          )}
          {view !== "chat" && (
            <button
              type="button"
              aria-pressed={mode === "chat"}
              onClick={() => ai()}
            >
              <MessageCircle size={16} />
              ИИ-чат
            </button>
          )}
        </nav>
        {mode === "guide" && (
          <div className="chef-guide">
            <div className="chef-scroll" aria-live="polite">
              {asked && <p className="chef-question">{asked}</p>}
              <h3>{result?.[2] || "Чем помочь?"}</h3>
              <p>
                {result?.[3] ||
                  (asked
                    ? "Я не нашёл точного раздела. Для подробного ответа можно задать вопрос в ИИ-чате."
                    : "Подскажу, где найти нужный раздел, и помогу с работами и ведомостями.")}
              </p>
              {result && (result[1] !== view || editor) && (
                <button
                  className="chef-go"
                  type="button"
                  onClick={() => void jump(result[1])}
                >
                  {result[1] === view ? "Заполнить здесь" : "Открыть раздел"}
                  <ArrowRight size={16} />
                </button>
              )}
              {!editor && view !== "chat" && (
                <button
                  type="button"
                  className="chef-go"
                  onClick={() =>
                    ai(
                      mounted || editors.includes(result?.[1] || "")
                        ? ""
                        : asked,
                    )
                  }
                >
                  Перейти к ИИ-чату <ArrowRight size={16} />
                </button>
              )}
              <div className="chef-samples">
                {samples.map((q) => (
                  <button type="button" key={q} onClick={() => ask(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(text);
              }}
            >
              <input
                aria-label="Вопрос по платформе"
                placeholder="Где найти ведомости?"
                maxLength={500}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button
                type="submit"
                aria-label="Спросить Поварёнка"
                disabled={!text.trim()}
              >
                <Send size={18} />
              </button>
            </form>
          </div>
        )}
        {editor && mode === "sheet" && (
          <div className="chef-scroll" ref={setHost} />
        )}
        {mounted && view !== "chat" && (
          <div className="chef-dialog" hidden={!open || mode !== "chat"}>
            <Suspense fallback={<p>Открываю ИИ-чат…</p>}>
              <DockChat
                embedded
                initialMessage={seed}
                initialProject={view === "builder" ? project : ""}
                onOpen={(id) => {
                  close();
                  void navigate("builder", id);
                }}
              />
            </Suspense>
          </div>
        )}
      </section>
    </ChefSlot.Provider>
  );
}
