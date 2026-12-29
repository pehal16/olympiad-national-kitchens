import { useContext, useEffect, useRef, useState } from "react";
import { ChevronRight, ListChecks } from "lucide-react";
import { marksRequest, requestedSubject } from "../shared/companion.mjs";
import { ChefSlot } from "./ChefSlot";
import { SHEET_TYPES } from "../shared/grade-sheet.mjs";
import {
  assessmentInRequest,
  groupInRequest,
  planMarks,
} from "../shared/chef-marks.mjs";

type Choice = { key: string; label: string; subjects: string[] };
type Prepare = { group: string; type: string; term: number; subject?: Choice };
export function ChefCreate({
  groups,
  mode,
  busy,
  prepare,
  options,
  defaultTerm = 1,
}: {
  groups: string[];
  mode: "assessment" | "semester" | "scholarship";
  busy: boolean;
  prepare: (p: Prepare) => void;
  options?: (group: string, type: string) => Choice[];
  defaultTerm?: number;
}) {
  const { request } = useContext(ChefSlot);
  const [picked, pick] = useState<string | null>(null);
  const [type, change] = useState(assessmentInRequest(request));
  const [key, select] = useState<string | null>(null);
  const [term, semester] = useState(
    /(?<!\d)(?:2(?:-?[йм])?|втор(?:ой|ом|ого))\s*сем/iu.test(request)
      ? 2
      : /(?<!\d)(?:1(?:-?[йм])?|перв(?:ый|ом|ого))\s*сем/iu.test(request)
        ? 1
        : defaultTerm,
  );
  const group = picked ?? groupInRequest(request, groups);
  const choices = options?.(group, type) || [];
  const chosen = key ?? requestedSubject(request, choices);
  const subject =
    choices.length === 1 && !request
      ? choices[0]
      : choices.find((c) => c.key === chosen);
  return (
    <div className="chef-form">
      <h3>
        {mode === "scholarship" ? "Список на стипендию" : "Новая ведомость"}
      </h3>
      <label>
        Группа для бланка
        <select
          value={group}
          onChange={(e) => {
            pick(e.target.value);
            select(null);
          }}
        >
          <option value="">Выберите группу</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      {mode === "assessment" && (
        <>
          <label>
            Вид аттестации
            <select
              value={type}
              onChange={(e) => {
                change(e.target.value);
                select(null);
              }}
            >
              {SHEET_TYPES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {choices.length > 0 && (
            <label>
              Предмет по учебному плану
              <select
                value={subject?.key || ""}
                onChange={(e) => select(e.target.value)}
              >
                <option value="">Выберите предмет</option>
                {choices.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {group && !choices.length && (
            <small>Предмет можно будет указать вручную в редакторе.</small>
          )}
        </>
      )}
      {mode === "semester" && (
        <label>
          Семестр
          <select
            value={term}
            onChange={(e) => semester(Number(e.target.value))}
          >
            <option value={1}>Первый семестр</option>
            <option value={2}>Второй семестр</option>
          </select>
        </label>
      )}
      <button
        type="button"
        className="chef-primary"
        disabled={
          busy ||
          !groups.includes(group) ||
          !group ||
          (!!choices.length && !subject)
        }
        onClick={() => prepare({ group, type, term, subject })}
      >
        Подготовить список <ChevronRight size={17} />
      </button>
      <small>
        Проверьте состав группы и реквизиты в редакторе перед печатью.
      </small>
    </div>
  );
}

type Base = { name: string };
export function ChefMarks<T extends Base>({
  rows,
  group,
  subjects,
  type,
  tickets,
  busy,
  apply,
}: {
  rows: T[];
  group: string;
  subjects: string[];
  type: string;
  tickets?: boolean;
  busy: boolean;
  apply: (next: T[]) => void;
}) {
  const { request } = useContext(ChefSlot);
  const semester = type === "semester";
  const markKind = marksRequest(request);
  const [kind, setKind] = useState(
    semester ? "semester" : tickets && markKind ? markKind : "grades",
  );
  const [first, setFirst] = useState("1");
  const [column, setColumn] = useState(
    semester && subjects.length === 1 ? "0" : "",
  );
  const [value, setValue] = useState(markKind ? request : "");
  const [error, report] = useState("");
  const [done, notice] = useState(false);
  const [plan, preview] = useState<{
    snapshot: T[];
    next: T[];
    changes: { index: number; name: string; values: string[][] }[];
  } | null>(null);
  function reset() {
    preview(null);
    report("");
    notice(false);
  }
  const stale = plan && rows !== plan.snapshot;
  const review = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (plan) review.current?.scrollIntoView({ block: "center" });
  }, [plan]);
  return (
    <div className="chef-form">
      <h3>
        {group} · {rows.length} студ.
      </h3>
      <small>
        Оценки обрабатываются только в браузере. Укажите их в порядке списка.
        Тире пропускает строку.
      </small>
      {semester ? (
        <label>
          Предмет для оценок
          <select
            value={column}
            onChange={(e) => {
              reset();
              setColumn(e.target.value);
            }}
          >
            <option value="">Выберите предмет</option>
            {subjects.map((v, i) => (
              <option key={i} value={i}>
                {i + 1}. {v}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <strong>
            {subjects.filter(Boolean).join(" · ") || "Предмет пока не выбран"}
          </strong>
          {tickets && (
            <label>
              Вставить
              <select
                value={kind}
                onChange={(e) => {
                  reset();
                  setKind(e.target.value);
                  setValue("");
                }}
              >
                <option value="grades">Оценки</option>
                <option value="tickets">Номера билетов</option>
                <option value="both">Билет и оценку</option>
              </select>
            </label>
          )}
        </>
      )}
      <label>
        С какой строки
        <input
          type="number"
          min="1"
          max={rows.length}
          value={first}
          onChange={(e) => {
            reset();
            setFirst(e.target.value);
          }}
        />
      </label>
      <label>
        Данные по порядку
        <textarea
          rows={3}
          maxLength={4000}
          value={value}
          placeholder={
            kind === "both"
              ? "12 5\n7 4"
              : kind === "tickets"
                ? "12 7 8 19"
                : type === "credit"
                  ? "зачтено, не зачтено, Н/А"
                  : "5 4 — Н/А 3"
          }
          onChange={(e) => {
            reset();
            setValue(e.target.value);
          }}
        />
      </label>
      <button
        type="button"
        className="chef-go"
        disabled={busy || !value.trim() || (semester && !column)}
        onClick={() => {
          reset();
          try {
            preview({
              ...planMarks({
                rows,
                first: Number(first),
                raw: value,
                kind,
                type,
                column: Number(column),
              }),
              snapshot: rows,
            });
          } catch (e) {
            report((e as Error).message);
          }
        }}
      >
        <ListChecks size={17} /> Проверить строки
      </button>
      {stale ? (
        <p role="alert">Список изменился. Проверьте строки ещё раз.</p>
      ) : (
        plan && (
          <>
            <div className="chef-review" ref={review}>
              {plan.changes.map((row) => (
                <div key={row.index}>
                  <span>
                    {row.index}. {row.name}
                  </span>
                  <strong>
                    {row.values
                      .map(([a, b]) => (a || "—") + " → " + b)
                      .join(", ")}
                  </strong>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="chef-primary"
              disabled={busy}
              onClick={() => {
                if (plan.snapshot !== rows || busy) return;
                apply(plan.next);
                reset();
                setValue("");
                notice(true);
              }}
            >
              Внести в черновик · {plan.changes.length}
            </button>
          </>
        )
      )}
      {error && <p role="alert">{error}</p>}
      {done && (
        <p role="status">
          Данные внесены. Проверьте и сохраните ведомость в редакторе.
        </p>
      )}
    </div>
  );
}
