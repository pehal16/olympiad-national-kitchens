import Chef from "./Chef";
import GuestCompanion from "./GuestCompanion";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  lazy,
  Suspense,
} from "react";
import {
  BookOpen,
  MessageCircle,
  Activity,
  FolderOpen,
  Library,
  FileText,
  Users,
  Settings,
  LogOut,
  Plus,
  Copy,
  Share2,
  X,
  Upload,
} from "lucide-react";
import type { User, Json, Project, Question } from "../shared/types";
import { question, TYPES, uid } from "../shared/catalog";
import { blankQuestion } from "../shared/authoring.js";
import { readableOrigin } from "../shared/platform-origin.js";
import { AssistantWork } from "./Assistant";
import { api, setCsrf, blobRequest, download } from "./api";
import {
  Button,
  Input,
  Select,
  Textarea,
  Toggle,
  IconButton,
  Modal,
  Empty,
} from "./ui";
import { QuestionEditor, QuestionInspector } from "./QuestionEditor";
import { Task } from "./Tasks";
import { RunManagement, SpreadsheetImport } from "./Conduct";
import "./grade-sheet-tabs.css";
import "./system-status.css";
import { ApplicationCount, RegistrationDesk, RequestProfile } from "./Registration";
import { RecoveryDesk, RecoveryPage } from "./PasswordRecovery";
const Builder = lazy(() =>
  import("./Builder").then((m) => ({ default: m.Builder })),
);
const CreationDemo = lazy(() => import("./CreationDemo"));
const GradeSheets = lazy(() => import("./GradeSheets"));
const TeacherReports = lazy(() => import("./TeacherReports"));
const Scholarships = lazy(() => import("./Scholarships"));
const SemesterSheets = lazy(() => import("./SemesterSheets"));
const SystemStatus = lazy(() => import("./SystemStatus"));
const SharedSheets = lazy(() => import("./SharedSheets"));
const Designer = lazy(() =>
  import("./Designer").then((m) => ({ default: m.Designer })),
);
const Gallery = lazy(() =>
  import("./Designer").then((m) => ({ default: m.TemplateGallery })),
);
const Results = lazy(() =>
  import("./Results").then((m) => ({ default: m.Results })),
);
const Participant = lazy(() =>
  import("./Participant").then((m) => ({ default: m.Participant })),
);
const Verify = lazy(() =>
  import("./Participant").then((m) => ({ default: m.VerifyDocument })),
);
export function App() {
  const [error, setError] = useState("");
  useEffect(() => {
    const handler = (e: Event) =>
      setError(
        (e as CustomEvent).detail?.message || String((e as CustomEvent).detail),
      );
    window.addEventListener("constructor-error", handler);
    return () => window.removeEventListener("constructor-error", handler);
  }, []);
  const path = location.pathname.split("/").filter(Boolean),
    page = path[1];
  return (
    <>
      <Suspense fallback={<div className="loading">Загружаем кабинет…</div>}>
        {page === "demo" ? (
          <><CreationDemo /><GuestCompanion screen="demo" /></>
        ) : page === "play" ? (
          <Participant runId={path[2]} />
        ) : page === "verify" ? (
          <><Verify issueId={path[2]} /><GuestCompanion screen="verify" /></>
        ) : (
          <AdminApp />
        )}
      </Suspense>
      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <IconButton title="Закрыть сообщение" onClick={() => setError("")}>
            <X size={18} />
          </IconButton>
        </div>
      )}
    </>
  );
}
function AdminApp() {
  const [resetLink] = useState(()=>new URLSearchParams(location.hash.slice(1)).get("reset"));
  const [user, setUser] = useState<User | null>(null),
    [ready, setReady] = useState(false),
    [setup, setSetup] = useState(false),
    [view, setView] = useState(
      new URLSearchParams(location.search).get("view") || "projects",
    ),
    [key, setKey] = useState(
      new URLSearchParams(location.search).get("id") || "",
    ),
    [data, setData] = useState<any>(null),
    [projects, setProjects] = useState<Project[]>([]),
    [templates, setTemplates] = useState<Json[]>([]),
    [search, setSearch] = useState(""),
    [creating, setCreating] = useState(false),
    [title, setTitle] = useState(""),
    [kind, setKind] = useState("olympiad"),
    [examples, setExamples] = useState<Json[]>([]),
    [sharing, setSharing] = useState<Json | null>(null),
    [projectsLoading, setProjectsLoading] = useState(true),
    [menuOpen, setMenuOpen] = useState(false),
    [shareLogins, setShareLogins] = useState("");
  const flusher = useRef<(() => Promise<void>) | null>(null);
  const registerFlush = useCallback((fn: (() => Promise<void>) | null) => {
    flusher.current = fn;
  }, []);
  const loadUser = async () => {
    const status = await api("/status");
    setSetup(status.setupRequired);
    try {
      const result = await api("/session");
      setUser(result.user);
      setCsrf(result.csrf || "");
    } catch {}
    setReady(true);
  };
  useEffect(() => {
    if (resetLink) return;
    loadUser().catch((e) => {
      setReady(true);
      window.dispatchEvent(new CustomEvent("constructor-error", { detail: e }));
    });
  }, []);
  const navigate = async (next: string, id = "") => {
    try {
      await flusher.current?.();
      flusher.current = null;
      setData(null);
      setView(next);
      setKey(id);
      const url = new URL(location.href);
      url.search = "";
      if (next !== "projects") url.searchParams.set("view", next);
      if (id) url.searchParams.set("id", id);
      history.pushState(null, "", url);
      window.scrollTo(0, 0);
    } catch (e) {
      window.dispatchEvent(new CustomEvent("constructor-error", { detail: e }));
    }
  };
  useEffect(() => {
    if (!user) return;
    let active = true;
    const load = async () => {
      if (view === "projects") {
        const [p, e] = await Promise.all([api("/projects"), api("/examples")]);
        if (active) {
          setProjects(p);
          setExamples(e);
          setProjectsLoading(false);
        }
      } else if (view === "builder") {
        let value = await api("/projects/" + key);
        if (value.owner !== user.id && user.role !== "owner") {
          value = await api("/projects/" + key + "/copy", {});
          await navigate("builder", value.id);
          return;
        }
        if (active) setData(value);
      } else if (view === "templates" || view === "designer") {
        const value = await api("/templates");
        if (active) {
          setTemplates(value);
          if (view === "designer")
            setData(value.find((x: Json) => x.id === key));
        }
      }
    };
    load().catch((e) =>
      window.dispatchEvent(new CustomEvent("constructor-error", { detail: e })),
    );
    return () => {
      active = false;
    };
  }, [user, view, key]);
  if (resetLink) return <><RecoveryPage link={resetLink}/><GuestCompanion screen="reset"/></>;
  if (!ready) return <div className="loading">Проверяем подключение…</div>;
  if (!user)
    return (<>
      <Login
        setup={setup}
        onDestination={(target: string) => {
          setView(target);
          setKey("");
        }}
        onLogin={(r: any) => {
          setUser(r.user);
          setCsrf(r.csrf);
          history.replaceState(
            null,
            "",
            ["grade-sheets","semester-sheets","teacher-reports","shared-sheets","scholarships","chat","materials"].includes(view)
              ? "/constructor/?view=" + view
              : "/constructor/",
          );
        }}
      />
    </>);
  const managesTeachers = user.role === "owner";
  const canRecover = managesTeachers || user.permissions.resetTeachers === true;
  const canInvite = managesTeachers || user.permissions.inviteTeachers === true;
  const nav = [
    ["projects", "Мои работы", FolderOpen],
    ["chat", "ИИ-чат", MessageCircle],
    ["grade-sheets", "Ведомости", FileText],
    ["materials", "Материалы", Library],
    ["help", "Помощь", BookOpen],
    ...(managesTeachers ? [["system", "Состояние системы", Activity]] : []),
    ...(canInvite || canRecover
      ? [["people", managesTeachers ? "Педагоги" : canRecover ? (canInvite ? "Доступы" : "Пароли") : "Приглашения", Users]]
      : []),
  ];
  return (
    <div className="admin-shell">
      <header className="app-header">
        <button className="brand" onClick={() => navigate("projects")}>
          <BookOpen size={36} />
          <strong>
            Олимпиадная
            <br />
            платформа
          </strong>
        </button>
        <button
          className="mobile-navigation-toggle"
          aria-expanded={menuOpen}
          aria-controls="teacher-navigation"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          Меню
        </button>
        <nav id="teacher-navigation" className={menuOpen ? "menu-open" : ""}>
          {nav.map(([screen, label, Icon]: any) => (
            <button
              key={screen}
              className={(screen === "system" ? "system-tab " : "") + (
                view === screen ||
                (screen === "grade-sheets" && ["semester-sheets","teacher-reports","shared-sheets","scholarships"].includes(view)) ||
                (screen === "projects" &&
                  ["builder", "run", "results"].includes(view)) ||
                (screen === "templates" && view === "designer")
                  ? "active"
                  : "")
              }
              onClick={() => {
                setMenuOpen(false);
                navigate(screen);
              }}
            >
              <Icon size={20} />
              <span>{label}</span>
              {managesTeachers && screen === "people" && <ApplicationCount />}
            </button>
          ))}
        </nav>
        <div className="account">
          <Button
            title="Настройки моего кабинета"
            onClick={() => navigate("settings")}
          >
            <Settings size={20} />
            <span>{user.name}</span>
          </Button>
          <IconButton
            title="Выйти"
            onClick={async () => {
              await flusher.current?.();
              await api("/logout", {});
              setUser(null);
              setCsrf("");
            }}
          >
            <LogOut size={18} />
          </IconButton>
        </div>
      </header>
      <main
        className={"admin-main " + (view === "designer" ? "designer-main" : "")}
      >
      <Chef key={user.id} view={view} project={key} user={user} navigate={navigate}>
        {["grade-sheets", "semester-sheets", "teacher-reports","shared-sheets","scholarships"].includes(view) && (
          <>
            <nav className="grade-sheet-tabs" aria-label="Разделы ведомостей">
              <button type="button" aria-current={view === "grade-sheets" ? "page" : undefined}
                onClick={() => view !== "grade-sheets" && navigate("grade-sheets")}>
                Аттестационные
              </button>
              <button type="button" aria-current={view === "semester-sheets" ? "page" : undefined}
                onClick={() => view !== "semester-sheets" && navigate("semester-sheets")}>
                Семестровые
              </button>
              <button type="button" aria-current={view === "scholarships" ? "page" : undefined}
                onClick={() => view !== "scholarships" && navigate("scholarships")}>
                Стипендии
              </button>
              <button type="button" aria-current={view === "teacher-reports" ? "page" : undefined}
                onClick={() => view !== "teacher-reports" && navigate("teacher-reports")}>
                Отчёты
              </button>
              <button type="button" aria-current={view === "shared-sheets" ? "page" : undefined}
                onClick={() => view !== "shared-sheets" && navigate("shared-sheets")}>Готовые ведомости</button>
            </nav>
            {view === "scholarships" ? <Scholarships registerFlush={registerFlush} owner={managesTeachers} />
              : view === "shared-sheets" ? <SharedSheets owner={managesTeachers} /> : view === "grade-sheets" ? (
              <GradeSheets registerFlush={registerFlush} canManageCollege={user.role === "owner"} />
            ) : view === "teacher-reports" ? <TeacherReports registerFlush={registerFlush} />
              : <SemesterSheets registerFlush={registerFlush} />}
          </>
        )}
        {view === "materials" && (
          <section className="panel guided-form">
            <h1>Материалы</h1>
            <p>
              Сохраняйте задания для повторного использования и оформляйте
              наградные документы.
            </p>
            <div className="actions">
              <Button onClick={() => navigate("bank")}>Банк заданий</Button>
              <Button onClick={() => navigate("templates")}>
                Шаблоны документов
              </Button>
            </div>
          </section>
        )}
        {view === "help" && (
          <section className="panel help-content">
            <h1>Как подготовить свою работу</h1>
            <ol>
              <li>
                <strong>Название.</strong> Выберите олимпиаду или тестирование.
                Можно начать с готового образца.
              </li>
              <li>
                <strong>Задания.</strong> Введите условие, варианты и
                самостоятельно отметьте правильный ответ. Развёрнутые работы
                оцениваются по критериям.
              </li>
              <li>
                <strong>Условия.</strong> Выберите вход, время и награды. Для
                начала достаточно общей ссылки и одной попытки.
              </li>
              <li>
                <strong>Проверка.</strong> Нажмите «Проверить работу». Кнопка
                «Исправить» приведёт к нужному заданию. Пройдите работу как
                студент.
              </li>
              <li>
                <strong>Проведение.</strong> Подготовьте ссылку, проверьте её с
                другого устройства и откройте вход студентам.
              </li>
              <li>
                <strong>Итоги.</strong> Проверьте развёрнутые ответы, утвердите
                получателей наград и выпустите документы.
              </li>
            </ol>
            <h2>Если связь пропала</h2>
            <p>
              Дождитесь подтверждения сохранения. При предложении восстановить
              копию сначала прочитайте, где она сохранена. Вы можете скачать
              свою копию, прежде чем выбирать между редакциями.
            </p>
            <h2>Локальная версия</h2>
            <p>
              Компьютер с платформой должен оставаться включённым. Для студентов
              используйте сетевую ссылку из карточки проведения. Интернет в сети
              колледжа не обязателен.
            </p>
            <Button onClick={() => navigate("projects")}>К моим работам</Button>
          </section>
        )}
        {view === "projects" && (
          <>
            <div className="page-toolbar">
              <div>
                <h1>Мои олимпиады и тесты</h1>
                <p className="muted">
                  Олимпиады и тестирования: от замысла до наградных документов.
                </p>
              </div>
              <div className="actions">
                <Button onClick={() => navigate("chat")}>
                  <MessageCircle size={18} /> Открыть ИИ-чат
                </Button>
                <AssistantWork onCreate={(id) => navigate("builder", id)} />
                <Button kind="primary" onClick={() => setCreating(true)}>
                  <Plus size={18} />
                  Создать работу
                </Button>
              </div>
            </div>
            <div className="project-search">
              <Input
                label="Поиск по проектам"
                value={search}
                onChange={setSearch}
                placeholder="Название, дисциплина"
              />
            </div>
            {projectsLoading && <p role="status">Загружаем ваши работы…</p>}
            <div className="project-cards">
              {projects
                .filter((p) =>
                  [p.title, p.subject]
                    .join(" ")
                    .toLowerCase()
                    .includes(search.toLowerCase()),
                )
                .map((p) => (
                  <article className="project-card" key={p.id}>
                    <h2>{p.title}</h2>
                    <p>
                      {p.kind === "test" ? "Тестирование" : "Олимпиада"}
                      {p.subject ? " · " + p.subject : ""}
                    </p>
                    <p>
                      Туров: {p.rounds.length} · Заданий:{" "}
                      {p.rounds.reduce((n, r) => n + r.questions.length, 0)}
                    </p>
                    <p>
                      Изменено{" "}
                      {new Date(p.updatedAt).toLocaleDateString("ru-RU")}
                    </p>
                    <div className="project-actions">
                      <Button
                        kind="primary"
                        onClick={() => navigate("builder", p.id)}
                      >
                        Продолжить подготовку
                      </Button>
                      <details>
                        <summary>Другие действия</summary>
                        <Button
                          onClick={async () => {
                            const value = await api(
                              "/projects/" + p.id + "/copy",
                              {},
                            );
                            await navigate("builder", value.id);
                          }}
                        >
                          Создать копию
                        </Button>
                        <Button
                          onClick={() => {
                            setSharing({
                              kind: "project",
                              id: p.id,
                              title: p.title,
                            });
                            setShareLogins("");
                          }}
                        >
                          Предоставить доступ
                        </Button>
                      </details>
                    </div>
                  </article>
                ))}
            </div>
            {!projectsLoading && !projects.length && (
              <Empty title="Подготовьте первую работу">
                <p>
                  Нажмите «Создать работу» или возьмите учебный образец ниже.
                </p>
              </Empty>
            )}
            <section className="example-section">
              <h2>Начать с готового образца</h2>
              <div className="example-list">
                {examples.map((e) => (
                  <article key={e.key}>
                    <div>
                      <h3>{e.title}</h3>
                      <p>{e.description}</p>
                    </div>
                    <Button
                      onClick={async () => {
                        const value = await api("/examples/" + e.key, {});
                        await navigate("builder", value.id);
                      }}
                    >
                      Создать свою копию
                    </Button>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}
        {view === "builder" &&
          (data ? (
            <Builder
              key={key}
              initial={data}
              onBack={() => navigate("projects")}
              onChat={() => navigate("chat", key)}
              onRun={(id: string) => navigate("run", id)}
              registerFlush={registerFlush}
            />
          ) : (
            <p>Загружаем проект…</p>
          ))}
        {view === "templates" && (
          <Gallery
            onShare={(id: string, title: string) => {
              setSharing({ kind: "template", id, title });
              setShareLogins("");
            }}
            items={templates}
            user={user}
            onOpen={async (id: string) => {
              const t = templates.find((x) => x.id === id);
              if (t && t.owner !== user.id && user.role !== "owner") {
                const copy = await api("/templates", {
                  ...t,
                  title: t.title + " — копия",
                });
                navigate("designer", copy.id);
              } else navigate("designer", id);
            }}
          />
        )}
        {view === "designer" &&
          (data ? (
            <Designer
              key={key}
              initial={data}
              templates={templates}
              onBack={() => navigate("templates")}
              registerFlush={registerFlush}
            />
          ) : (
            <p>Загружаем шаблон…</p>
          ))}
        {view === "bank" && (
          <Bank
            user={user}
            onShare={(id: string, title: string) => {
              setSharing({ kind: "question", id, title });
              setShareLogins("");
            }}
          />
        )}
        {view === "run" && (
          <RunManagement
            runId={key}
            onBack={() => navigate("projects")}
            onResults={() => navigate("results", key)}
          />
        )}
        {view === "results" && (
          <Results
            runId={key}
            onBack={() => navigate("projects")}
            onManage={() => navigate("run", key)}
          />
        )}
        {view === "people" && managesTeachers && <RegistrationDesk />}
        {view === "people" && canRecover && <RecoveryDesk/>}
        {view === "people" && canInvite && (
          <People managesTeachers={managesTeachers} />
        )}
        {view === "settings" && <SettingsPage user={user} />}
        {view === "system" && (managesTeachers ? <Suspense fallback={<p>Проверяем систему…</p>}><SystemStatus /></Suspense> : <p>Раздел доступен только владельцу платформы.</p>)}
      </Chef>
      </main>
      {creating && (
        <Modal title="Создать проект" onClose={() => setCreating(false)}>
          <Input label="Название" value={title} onChange={setTitle} autoFocus />
          <Select
            label="Формат"
            value={kind}
            onChange={setKind}
            options={[
              ["olympiad", "Олимпиада"],
              ["test", "Тестирование"],
            ]}
          />
          <Button
            kind="primary"
            disabled={!title.trim()}
            onClick={async () => {
              const p = await api("/projects", { title, kind });
              setCreating(false);
              setTitle("");
              await navigate("builder", p.id);
            }}
          >
            Создать
          </Button>
        </Modal>
      )}
      {sharing && (
        <Modal
          title="Предоставить доступ к материалу"
          onClose={() => setSharing(null)}
        >
          <p>{sharing.title}</p>
          <p className="muted">
            Преподаватель сможет читать материал и создавать собственную копию.
            Общий доступ не открывает результаты участников.
          </p>
          <Textarea
            label="Логины преподавателей, каждый с новой строки"
            rows={3}
            value={shareLogins}
            onChange={setShareLogins}
          />
          <Button
            kind="primary"
            onClick={async () => {
              await api(`/share/${sharing.kind}/${sharing.id}`, {
                logins: shareLogins
                  .split(/\r?\n/u)
                  .map((s) => s.trim())
                  .filter(Boolean),
              });
              setSharing(null);
            }}
          >
            Сохранить доступ
          </Button>
        </Modal>
      )}
    </div>
  );
}
function Login({ setup, onLogin, onDestination }: any) {
  const [recover,setRecover]=useState(false);
  const [applying, setApplying] = useState(false);
  const [pendingNotice, setPendingNotice] = useState("");
  const invitation =
    location.pathname.match(
      /^\/constructor\/i\/([A-Za-z0-9_-]{22})\/?$/u,
    )?.[1] ||
    new URLSearchParams(location.search).get("invite") ||
    "";
  const [values, setValues] = useState<Json>({
    login: "",
    password: "",
    name: "",
    setupCode: "",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [invitationInfo, setInvitationInfo] = useState<Json | null>(null);
  const [unavailable, setUnavailable] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const group = (invitationInfo?.maxUses ?? 1) > 1;
  useEffect(() => {
    if (invitation)
      api("/invitation-info?invite=" + encodeURIComponent(invitation))
        .then((v: any) => {
          setInvitationInfo(v);
          setValues((old) => ({ ...old, name: old.name || v.name }));
        })
        .catch((e: any) => setUnavailable(e.message));
  }, [invitation]);
  if (recover) return <><RecoveryPage initialLogin={values.login}/><GuestCompanion screen="recover"/></>;
  if (unavailable)
    return (
      <main className="login-page">
        <GuestCompanion screen="invite" />
        <section className="panel login-form">
          <h2>Приглашение недоступно</h2>
          <p role="alert">{unavailable}</p>
          <a href="/constructor/">Войти в свой кабинет</a>
        </section>
      </main>
    );
  return (
    <main className="login-page">
      {!setup && <GuestCompanion
        screen={invitation ? "invite" : applying ? "apply" : pendingNotice ? "pending" : "login"}
        openForm={invitation || submitting ? undefined : (form, target) => {
          if (target) onDestination(target);
          setRecover(form === "recover");
          setApplying(form === "apply");
          setShowPassword(false);
        }}
      />}
      <div className="login-brand">
        <BookOpen size={44} />
        <h1>Конструктор олимпиад</h1>
        <p>Создавайте задания, проводите работы и оформляйте награды.</p>
      </div>
      {applying && !invitation && !setup ? (
        <RequestProfile back={(name) => {
          setValues(old => ({ ...old, login: name || old.login, password: "" }));
          setApplying(false);
          setShowPassword(false);
          setPendingNotice("");
        }} />
      ) : <form
        className="panel login-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (submitting || (invitation && !invitationInfo)) return;
          setSubmitting(true);
          setPendingNotice("");
          try {
            const result = await api(
              setup ? "/setup" : invitation ? "/accept-invitation" : "/login",
              { ...values, invitation },
            );
            onLogin(result);
          } catch (error: any) {
            if (error.code === "registration_pending") {
              setPendingNotice(error.message);
              setValues(old => ({ ...old, password: "" }));
              return;
            }
            if (invitation && error.status === 410) {
              setUnavailable(error.message);
              return;
            }
            window.dispatchEvent(
              new CustomEvent("constructor-error", { detail: error }),
            );
          } finally {
            setSubmitting(false);
          }
        }}
      >
        <h2>
          {setup
            ? "Создание владельца"
            : invitation
              ? "Присоединиться по приглашению"
              : "Войти в кабинет"}
        </h2>
        {setup && (
          <>
            <p className="muted">
              Код находится в файле «Первый вход.txt» в папке данных установки.
            </p>
            <Input
              label="Код первоначальной настройки"
              value={values.setupCode}
              onChange={(x: string) => setValues({ ...values, setupCode: x })}
              required
            />
          </>
        )}
        {invitationInfo && (
          <p className="muted">
            {group && `Свободных мест осталось ${invitationInfo.remaining} из ${invitationInfo.maxUses}. `}
            Приглашение действительно до{" "}
            {new Date(invitationInfo.expiresAt).toLocaleString("ru-RU", {
              timeZone: "Europe/Moscow",
            })}{" "}
            МСК. Задайте свой пароль — он останется известен только вам.
          </p>
        )}
        {(setup || invitation) && (
          <Input
            label={group ? "ФИО преподавателя" : "Ваше имя"}
            hint={group ? "Фамилия, имя и отчество, если оно есть" : undefined}
            autoComplete="name"
            maxLength={160}
            value={values.name}
            onChange={(x: string) => setValues({ ...values, name: x })}
            required
          />
        )}
        <Input
          label="Логин"
          value={values.login}
          onChange={(x: string) => setValues({ ...values, login: x })}
          autoComplete="username"
          placeholder={setup || invitation ? undefined : "Логин или ФИО из заявки"}
          maxLength={setup || invitation ? 64 : 160}
          required
        />
        <Input
          label="Пароль"
          type={showPassword ? "text" : "password"}
          maxLength={128}
          value={values.password}
          onChange={(x: string) => setValues({ ...values, password: x })}
          autoComplete={
            setup || invitation ? "new-password" : "current-password"
          }
          required
        />
        <Toggle
          label="Показать пароль"
          value={showPassword}
          onChange={setShowPassword}
        />
        {pendingNotice && <p role="status" className="apply-pending">{pendingNotice}</p>}
        <Button kind="primary" type="submit" disabled={submitting || (invitation && !invitationInfo)}>
          {setup
            ? "Создать владельца"
            : invitation
              ? "Создать кабинет"
              : "Войти"}
        </Button>
        {!setup && !invitation && (
          <div className="apply-login-actions">
            <button type="button" disabled={submitting} className="button apply-create" onClick={() => setApplying(true)}>Создать профиль</button>
            <button type="button" className="apply-back" onClick={() => setRecover(true)}>Забыли пароль?</button>
          </div>
        )}
        {!setup && !invitation && (
          <div className="login-demo-entry">
            <span className="muted">Хотите сначала попробовать?</span>
            <a className="button demo-entry-link" href="/constructor/demo/">
              Демоверсия создания олимпиады <span aria-hidden="true">→</span>
            </a>
            <small className="muted">
              Без регистрации. Создайте вопросы и откройте предпросмотр.
            </small>
          </div>
        )}
      </form>}
    </main>
  );
}
function Bank({ onShare, user }: any) {
  const [items, setItems] = useState<Json[]>([]),
    [search, setSearch] = useState(""),
    [editing, setEditing] = useState<Question | null>(null),
    [importing, setImporting] = useState(false),
    [previewing, setPreviewing] = useState(false),
    [previewValue, setPreviewValue] = useState<any>(null);
  const original = useRef("");
  useEffect(() => {
    original.current = JSON.stringify(editing);
  }, [editing?.id]);
  const reload = () => api("/questions").then(setItems);
  useEffect(() => {
    reload().catch(() => {});
  }, []);
  return (
    <>
      <div className="page-toolbar">
        <h1>Банк заданий</h1>
        <div className="actions">
          <Button onClick={() => setImporting(true)}>
            <Upload size={17} />
            Импорт CSV/XLSX
          </Button>
          <Button
            kind="primary"
            onClick={() => setEditing(blankQuestion() as Question)}
          >
            <Plus size={17} />
            Новое задание
          </Button>
        </div>
      </div>
      <Input
        label="Поиск"
        value={search}
        onChange={setSearch}
        placeholder="Название, тема, формулировка"
      />
      <section className="panel">
        <table>
          <thead>
            <tr>
              <th>Задание</th>
              <th>Тип</th>
              <th>Баллы</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items
              .filter((x) =>
                [x.title, x.theme, x.prompt]
                  .join(" ")
                  .toLowerCase()
                  .includes(search.toLowerCase()),
              )
              .map((x) => (
                <tr key={x.id}>
                  <td>
                    <strong>{x.title}</strong>
                    <small>{x.theme}</small>
                  </td>
                  <td>{TYPES[x.type as keyof typeof TYPES]}</td>
                  <td>{x.maxScore}</td>
                  <td>
                    <div className="actions">
                      <Button
                        onClick={() =>
                          setEditing(
                            (x.owner === user.id || user.role === "owner"
                              ? x
                              : {
                                  ...x,
                                  id: uid("bank"),
                                  title: x.title + " — копия",
                                }) as Question,
                          )
                        }
                      >
                        Редактировать
                      </Button>
                      <IconButton
                        title="Предоставить доступ"
                        onClick={() => onShare(x.id, x.title)}
                      >
                        <Share2 size={16} />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!items.length && (
          <Empty title="Ваш банк пока пуст">
            <p>
              Создайте задание здесь или сохраните его из редактора олимпиады.
            </p>
          </Empty>
        )}
      </section>
      {editing && (
        <Modal
          title="Редактор задания банка"
          wide
          onClose={() => {
            if (
              JSON.stringify(editing) !== original.current &&
              !window.confirm(
                "Закрыть редактор без сохранения изменений задания?",
              )
            )
              return;
            setEditing(null);
          }}
        >
          <div className="bank-editor">
            <QuestionEditor
              key={editing.id}
              q={editing}
              onChange={setEditing}
            />
            <aside>
              <QuestionInspector
                q={editing}
                onChange={setEditing}
                onPreview={() => {
                  setPreviewValue(null);
                  setPreviewing(true);
                }}
                onBank={async () => {
                  const existing = items.some((x) => x.id === editing.id);
                  await api(
                    existing ? "/questions/" + editing.id : "/questions",
                    { question: editing, expectedRevision: editing.revision },
                    existing ? "PUT" : "POST",
                  );
                  setEditing(null);
                  await reload();
                }}
              />
            </aside>
          </div>
          <Button
            kind="primary"
            onClick={async () => {
              const existing = items.some((x) => x.id === editing.id);
              await api(
                existing ? "/questions/" + editing.id : "/questions",
                { question: editing, expectedRevision: editing.revision },
                existing ? "PUT" : "POST",
              );
              setEditing(null);
              await reload();
            }}
          >
            Сохранить в банк
          </Button>
        </Modal>
      )}
      {previewing && editing && (
        <Modal
          title="Предпросмотр задания"
          wide
          onClose={() => setPreviewing(false)}
        >
          <Task q={editing} value={previewValue} onChange={setPreviewValue} />
        </Modal>
      )}
      {importing && (
        <SpreadsheetImport
          title="Импорт банка вопросов"
          targets={{
            title: "Название",
            prompt: "Формулировка",
            options: "Варианты (через |)",
            answer: "Правильные ответы (номера через ,)",
            type: "Тип (название или код)",
            maxScore: "Баллы",
            theme: "Тема",
            source: "Источник",
          }}
          onClose={() => setImporting(false)}
          onCommit={async (values) => {
            await api("/questions/import", { rows: values });
            setImporting(false);
            await reload();
          }}
        />
      )}
    </>
  );
}
function People({ managesTeachers }: { managesTeachers: boolean }) {
  const [users, setUsers] = useState<User[]>([]),
    [name, setName] = useState(""),
    [maxUses, setMaxUses] = useState(1),
    [groups, setGroups] = useState<Json[]>([]),
    [issued, setIssued] = useState<Json | null>(null),
    [rights, setRights] = useState<Json>({
      publish: true,
      conduct: true,
      review: true,
      awards: true,
      share: true,
    }),
    [copied, setCopied] = useState(false);
  const link = issued ? readableOrigin(location.origin) + "/constructor/i/" + issued.invitation : "";
  const reload = () => api("/users").then(setUsers);
  useEffect(() => {
    if (!managesTeachers) return;
    const update = () => { void reload().catch(() => {}); };
    window.addEventListener("applications-changed", update);
    return () => window.removeEventListener("applications-changed", update);
  }, [managesTeachers]);
  const refreshGroups = () => api("/invitations/groups").then(setGroups);
  useEffect(() => {
    if (managesTeachers) reload().catch(() => {});
    refreshGroups().catch((error) =>
      window.dispatchEvent(new CustomEvent("constructor-error", { detail: error })),
    );
  }, [managesTeachers]);
  const labels: Json = {
    publish: "Публиковать материалы",
    conduct: "Управлять проведением",
    review: "Проверять ответы",
    awards: "Выпускать документы",
    share: "Делиться материалами",
  };
  return (
    <>
      <div className="page-toolbar">
        <h1>{managesTeachers ? "Педагоги и доступы" : "Приглашения"}</h1>
      </div>
      <div className="management-grid">
        <section className="panel">
          <h2>Пригласить педагогов</h2>
          <Select
            label="Сколько педагогов пригласить по одной ссылке"
            value={maxUses}
            options={[[1, "Один педагог"], ...Array.from({ length: 11 }, (_, i) => [i + 10, (i + 10) + " педагогов"])]}
            onChange={(value: string) => setMaxUses(Number(value))}
          />
          {maxUses === 1 ? (
            <Input label="Имя для приглашения" value={name} onChange={setName} />
          ) : (
            <p className="muted">
              Отправьте одну ссылку коллегам. Каждый укажет свои ФИО, логин и пароль.
              Ссылка закроется через 72 часа или после {maxUses} регистраций.
              Передавайте её только приглашённым педагогам.
            </p>
          )}
          {managesTeachers &&
            Object.keys(labels).map((key) => (
              <Toggle
                key={key}
                label={labels[key]}
                value={rights[key]}
                onChange={(x: boolean) => setRights({ ...rights, [key]: x })}
              />
            ))}
          <Button
            kind="primary"
            onClick={async () => {
              const result = await api("/invitations", {
                name: maxUses === 1 ? name : "",
                maxUses,
                permissions: rights,
              });
              setIssued(result);
              setCopied(false);
              if (result.maxUses > 1) await refreshGroups();
            }}
          >
            Создать приглашение
          </Button>
          {link && (
            <>
              <p>
                <a href={link} target="_blank" rel="noreferrer">
                  {issued?.maxUses > 1
                    ? `Общая ссылка на ${issued?.maxUses} педагогов`
                    : "Приглашение в кабинет преподавателя"}
                </a>
              </p>
              <Button
                onClick={async () => {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                }}
              >
                <Copy size={16} /> Копировать ссылку
              </Button>
              {copied && <p role="status">Ссылка скопирована</p>}
              <p className="muted">
                {issued?.maxUses > 1
                  ? "Скопируйте ссылку сейчас. После выхода из раздела останется только счётчик регистраций."
                  : "Приглашение действует 72 часа и открывает один кабинет."}
              </p>
            </>
          )}
          {groups.length > 0 && (
            <>
              <h3>Мои активные групповые приглашения</h3>
              <Button onClick={async () => {
                await refreshGroups();
                if (managesTeachers) await reload();
              }}>Обновить</Button>
              {groups.map((item) => (
                <article key={item.id} className="teacher-row">
                  <strong>Зарегистрировались {item.used} из {item.maxUses}</strong>
                  <p className="muted">До {new Date(item.expiresAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })} МСК</p>
                  <Button onClick={async () => {
                    if (!window.confirm("Закрыть регистрацию по этой ссылке? Созданные кабинеты сохранятся.")) return;
                    await api("/invitations/groups/" + item.id, undefined, "DELETE");
                    if (issued?.id === item.id) setIssued(null);
                    await refreshGroups();
                  }}>Закрыть приглашение</Button>
                </article>
              ))}
            </>
          )}
        </section>
        {managesTeachers && (
          <section className="panel">
            <h2>Действующие кабинеты</h2>
            {users.map((u) => (
              <article className="teacher-row" key={u.id}>
                <h3>{u.name}</h3>
                <p>
                  {u.login} ·{" "}
                  {u.role === "owner"
                    ? "Владелец"
                    : u.active
                      ? "Педагог"
                      : "Доступ отключён"}
                </p>
                {u.role !== "owner" && (
                  <>
                    {Object.keys(labels).map((key) => (
                      <Toggle
                        key={key}
                        label={labels[key]}
                        value={u.permissions[key] !== false}
                        onChange={async (x: boolean) => {
                          await api(
                            "/users/" + u.id,
                            {
                              active: u.active,
                              permissions: { ...u.permissions, [key]: x },
                            },
                            "PUT",
                          );
                          await reload();
                        }}
                      />
                    ))}
                    <Toggle
                      label="Подтверждать восстановление паролей преподавателей"
                      value={u.permissions.resetTeachers === true}
                      onChange={async (enabled: boolean) => {
                        if (enabled && !window.confirm("Разрешить "+u.name+" подтверждать запросы и создавать ссылки для смены пароля других преподавателей?")) return;
                        try {
                          await api("/password-recovery/access",{userId:u.id,enabled},"PUT");
                          await reload();
                        } catch (error) {
                          window.dispatchEvent(new CustomEvent("constructor-error",{detail:error}));
                        }
                      }}
                    />
                    <Toggle
                      label="Создавать ссылки-приглашения"
                      value={u.permissions.inviteTeachers === true}
                      onChange={async (enabled: boolean) => {
                        try {
                          await api(
                            "/users/" + u.id + "/invitation-access",
                            { enabled },
                            "PUT",
                          );
                          await reload();
                        } catch (error) {
                          window.dispatchEvent(
                            new CustomEvent("constructor-error", {
                              detail: error,
                            }),
                          );
                        }
                      }}
                    />
                    <Button
                      kind={u.active ? "danger" : ""}
                      onClick={async () => {
                        await api(
                          "/users/" + u.id,
                          { active: !u.active, permissions: u.permissions },
                          "PUT",
                        );
                        await reload();
                      }}
                    >
                      {u.active ? "Отключить доступ" : "Вернуть доступ"}
                    </Button>
                  </>
                )}
              </article>
            ))}
          </section>
        )}
      </div>
    </>
  );
}
const securityLabels: Record<string, string> = {
  "traffic.limited": "Слишком частые запросы временно ограничены",
  "upload.rejected": "Отклонена загрузка файла",
  "login.success": "Вход в кабинет",
  "login.paused": "Вход временно ограничен после ошибок в пароле",
  "password.paused": "Смена пароля временно ограничена",
  "user.password_changed": "Пароль изменён",
  "user.password_recovered": "Пароль восстановлен, предыдущие сеансы завершены",
  "sessions.closed": "Завершены другие сеансы",
};
type SecurityInfo = {
  otherSessions: number;
  events: { time: string; action: string }[];
};
type Overview = {
  counts: { "traffic.limited": number; "upload.rejected": number };
  recent: SecurityInfo["events"];
};
function PlatformSecurity() {
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const result = await api("/security/overview");
        if (active) {
          setData(result);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
    }
    void refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  return (
    <section className="panel backup-panel">
      <h2>Защита платформы</h2>
      {failed && <p role="alert">Не удалось обновить журнал. Повторим через минуту.</p>}
      {!data && !failed && <p>Загружаем журнал…</p>}
      {data && <>
        <div className="two" aria-live="polite">
          <p>Ограничено запросов — <strong>{data.counts["traffic.limited"]}</strong></p>
          <p>Отклонено загрузок — <strong>{data.counts["upload.rejected"]}</strong></p>
        </div>
        <p className="muted">За последний час на обоих адресах. Счётчики обнуляются при перезапуске сервера.</p>
        <details>
          <summary>Последние события защиты</summary>
          {data.recent.length ? <ul>
            {data.recent.map(({ action, time }, i) => (
              <li key={i}>
                <time dateTime={time}>{new Date(time).toLocaleString("ru-RU", {
                  timeZone: "Europe/Moscow",
                })} МСК</time>{" — "}{securityLabels[action]}
              </li>
            ))}
          </ul> : <p>Событий пока нет.</p>}
          <small>Однотипные ограничения трафика и загрузок за минуту объединены. Отклонённый файл может быть повреждён или превышать лимит.</small>
        </details>
      </>}
    </section>
  );
}
function SessionSecurity() {
  const [info, setInfo] = useState<SecurityInfo | null>(null);
  const [message, setMessage] = useState("");
  const refresh = async () => {
    setInfo(await api("/me/security"));
    setMessage("");
  };
  useEffect(() => {
    refresh().catch(() => setMessage("Не удалось загрузить данные. Нажмите «Обновить»."));
  }, []);
  return (
    <section className="panel backup-panel">
      <h2>Безопасность и входы</h2>
      {info && (
        <p>Других активных сеансов — <strong>{info.otherSessions}</strong>.
          {" "}Разные браузеры и адреса платформы считаются отдельно.</p>
      )}
      <div className="actions">
        <Button onClick={refresh}>Обновить</Button>
        <Button
          disabled={!info?.otherSessions}
          onClick={async () => {
            if (!window.confirm("Завершить все остальные сеансы вашего кабинета? Этот сеанс останется открытым.")) return;
            setInfo(await api("/me/logout-others", {}));
            setMessage("Другие сеансы завершены. Если вы не узнаёте вход, смените пароль.");
          }}
        >Выйти на других устройствах</Button>
      </div>
      {message && <p role="status">{message}</p>}
      {info && info.events.length > 0 && (
        <details>
          <summary>Последние события моего кабинета</summary>
          <ul>
            {info.events.map(({ time, action }, i) => (
              <li key={i}>
                <time dateTime={time}>{new Date(time).toLocaleString("ru-RU", {
                  timeZone: "Europe/Moscow",
                })} МСК</time>{" — "}{securityLabels[action]}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
function SettingsPage({ user }: { user: User }) {
  const [sessionVersion, setSessionVersion] = useState(0);
  const [oldPassword, setOldPassword] = useState(""),
    [newPassword, setNewPassword] = useState("");
  const [projects, setProjects] = useState<Json[]>([]),
    [runs, setRuns] = useState<Json[]>([]),
    [kind, setKind] = useState("materials"),
    [key, setKey] = useState(""),
    [password, setPassword] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState<Json | null>(null),
    [result, setResult] = useState("");
  useEffect(() => {
    Promise.all([api("/projects"), api("/runs")])
      .then(([p, r]) => {
        setProjects(p);
        setRuns(r);
        setKey(p[0]?.id || "");
      })
      .catch(() => {});
  }, []);
  const form = () => {
    const data = new FormData();
    if (file) data.append("file", file);
    data.append("password", password);
    if (preview) data.append("packageHash", preview.packageHash);
    return data;
  };
  return (
    <>
      <div className="page-toolbar">
        <h1>Настройки кабинета</h1>
      </div>
      <SessionSecurity key={sessionVersion} />
      {user.role === "owner" && <PlatformSecurity />}
      <section className="panel backup-panel">
        <h2>Пароль кабинета</h2>
        <div className="two">
          <Input
            label="Текущий пароль"
            type="password"
            value={oldPassword}
            onChange={setOldPassword}
            autoComplete="current-password"
          />
          <Input
            label="Новый пароль"
            type="password"
            maxLength={128}
            value={newPassword}
            onChange={setNewPassword}
            autoComplete="new-password"
          />
        </div>
        <Button
          disabled={!oldPassword || !newPassword}
          onClick={async () => {
            const session = await api("/password", {
              currentPassword: oldPassword,
              newPassword,
            });
            setCsrf(session.csrf);
            setSessionVersion((v) => v + 1);
            setOldPassword("");
            setNewPassword("");
            setResult("Пароль изменён. Прежние сеансы кабинета закрыты.");
          }}
        >
          Изменить пароль
        </Button>
      </section>
      <h2>Перенос и резервные копии</h2>
      <div className="management-grid">
        <section className="panel">
          <h2>Выгрузить пакет</h2>
          <Select
            label="Состав"
            value={kind}
            options={[
              ["materials", "Материалы и шаблоны"],
              ["results", "Завершённые результаты и документы"],
            ]}
            onChange={(x: string) => {
              setKind(x);
              setKey((x === "materials" ? projects : runs)[0]?.id || "");
            }}
          />
          <Select
            label={kind === "materials" ? "Проект" : "Проведение"}
            value={key}
            options={[
              ["", "Выберите"],
              ...(kind === "materials" ? projects : runs).map((x) => [
                x.id,
                x.title,
              ]),
            ]}
            onChange={setKey}
          />
          <Input
            label="Пароль пакета (от 10 символов)"
            type="password"
            value={password}
            onChange={setPassword}
          />
          <Button
            kind="primary"
            disabled={!key || password.length < 10}
            onClick={async () =>
              download(
                await blobRequest("/packages/export", {
                  kind,
                  projectId: kind === "materials" ? key : undefined,
                  runId: kind === "results" ? key : undefined,
                  password,
                }),
                "Перенос.olypack",
              )
            }
          >
            Скачать зашифрованный пакет
          </Button>
        </section>
        <section className="panel">
          <h2>Загрузить пакет</h2>
          <label className="button file-button">
            Выбрать файл .olypack
            <input
              hidden
              type="file"
              accept=".olypack"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setPreview(null);
              }}
            />
          </label>
          {file && <p>{file.name}</p>}
          <Input
            label="Пароль пакета"
            type="password"
            value={password}
            onChange={setPassword}
          />
          <Button
            disabled={!file || !password}
            onClick={async () =>
              setPreview(await api("/packages/preview", form()))
            }
          >
            Проверить состав
          </Button>
          {preview && (
            <div className="import-preview">
              <p>
                Записей: {preview.records}. Файлов: {preview.files}.
              </p>
              <p>
                {preview.duplicate
                  ? "Этот пакет уже загружен."
                  : `Совпадений с существующими записями: ${preview.conflicts.length}. Различающиеся редакции будут сохранены отдельными копиями.`}
              </p>
              <Button
                kind="primary"
                disabled={preview.duplicate}
                onClick={async () => {
                  const r = await api("/packages/import", form());
                  setResult(
                    `Импортировано записей: ${r.imported}. Исходные материалы сохранены.`,
                  );
                  setPreview(null);
                }}
              >
                Импортировать проверенный пакет
              </Button>
            </div>
          )}
          {result && <p role="status">{result}</p>}
        </section>
      </div>
      {user.role === "owner" && (
        <section className="panel backup-panel">
          <h2>Полная резервная копия установки</h2>
          <a href="?view=system">Состояние системы и проверка копий</a>
          <p className="muted">
            В зашифрованную копию входят база, медиа, шаблоны и выданные
            документы. Пароль задаётся ниже; восстановление выполняется в новую
            пустую папку.
          </p>
          <Input
            label="Пароль резервной копии"
            type="password"
            value={password}
            onChange={setPassword}
          />
          <div className="actions">
            <Button
              disabled={password.length < 10}
              onClick={async () =>
                download(
                  await blobRequest("/backup", { password }),
                  "Установка.olybackup",
                )
              }
            >
              Скачать полную копию
            </Button>
            <Button
              disabled={password.length < 10}
              onClick={async () => {
                await api(
                  "/backup/settings",
                  { enabled: true, password },
                  "PUT",
                );
                setResult(
                  "Ежедневные резервные копии включены. Хранятся последние 7 копий.",
                );
              }}
            >
              Включить ежедневные копии
            </Button>
            <Button
              onClick={async () => {
                await api("/backup/settings", { enabled: false }, "PUT");
                setResult("Автоматическое копирование отключено.");
              }}
            >
              Отключить расписание
            </Button>
          </div>
        </section>
      )}
    </>
  );
}
