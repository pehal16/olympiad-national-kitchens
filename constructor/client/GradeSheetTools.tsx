import { useState } from "react";
import { FileDown, Printer } from "lucide-react";
import { Button, Input, Modal, Select, Textarea } from "./ui";
import { blankSheet } from "../shared/grade-sheet.mjs";
import {
  inspectRoster,
  parseTicket,
  rosterNameKey,
} from "../shared/grade-roster.mjs";
import { printable } from "../shared/grade-sheet-print.mjs";

type Subject = { code: string; title: string };
export type Plan = {
  groups: string[];
  specialty: string;
  source: string;
  url?: string;
  entries: { type: string; semester: number | null; subjects: Subject[] }[];
};
export type Catalog = {
  academicYear: string;
  sourceUrl: string;
  plans: Plan[];
};
export const groupKey = (name: string) =>
  name
    .toLocaleUpperCase("ru")
    .replace(/^\s*(?:ГРУППА|ГР\.)\s*/u, "")
    .replace(/[\s.№–—−-]/gu, "");

export function assessmentOptions(plan: Plan, type: string) {
  return plan.entries.flatMap((entry) => {
    if (entry.type !== type) return [];
    const key = [
      entry.type,
      entry.semester,
      ...entry.subjects.map((subject) => subject.code),
    ].join(":");
    const subjects = entry.subjects.map(({ code, title }) =>
      [code, title].filter(Boolean).join(" "),
    );
    const title =
      subjects.length > 1
        ? entry.subjects
            .map((subject) => subject.code || subject.title)
            .join(" + ")
        : subjects[0];
    const label = (entry.semester ? entry.semester + " сем. · " : "") + title;
    return [{ key, label, subjects }];
  });
}

export function AssessmentPicker({
  plan,
  type,
  value,
  onSelect,
}: {
  plan: Plan;
  type: string;
  value: string;
  onSelect: (key: string, subjects: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const allItems = assessmentOptions(plan, type);
  const items = allItems.filter(
    ({ key, label, subjects }) =>
      key === value ||
      (label + " " + subjects.join(" "))
        .toLocaleLowerCase("ru")
        .includes(query.trim().toLocaleLowerCase("ru")),
  );
  const selected = items.find((item) => item.key === value);
  return (
    <div className="sheet-subject-picker">
      <Select
        label="Дисциплина, МДК или модуль"
        value={selected ? value : ""}
        disabled={!items.length}
        options={[
          [
            "",
            items.length
              ? "Выберите из учебного плана"
              : "Нет подходящих записей",
          ],
          ...items.map(({ key, label }) => [key, label]),
        ]}
        onChange={(key: string) =>
          onSelect(
            key,
            items.find((item) => item.key === key)?.subjects || [""],
          )
        }
      />
      {allItems.length > 8 && (
        <details
          className="sheet-subject-search"
          onToggle={(event) => {
            if (!event.currentTarget.open) setQuery("");
          }}
        >
          <summary>Поиск дисциплины по названию или коду</summary>
          <Input
            label="Название или код дисциплины"
            value={query}
            onChange={setQuery}
            autoComplete="off"
          />
        </details>
      )}
      {selected && selected.subjects.length > 1 && (
        <ul>
          {selected.subjects.map((subject) => (
            <li key={subject}>{subject}</li>
          ))}
        </ul>
      )}
      <small>
        Источник: {plan.source}
        {plan.url && (
          <>
            {" "}
            ·{" "}
            <a href={plan.url} target="_blank" rel="noreferrer">
              ОПОП на сайте колледжа
            </a>
          </>
        )}
      </small>
    </div>
  );
}

export function RosterReview({
  value,
  onApply,
  allowTickets,
  onClose,
}: {
  value: ReturnType<typeof inspectRoster>;
  onApply: (rows: { name: string; ticket?: string }[]) => void;
  allowTickets: boolean;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(
    [
      ...value.names.map((name, i) =>
        allowTickets && value.tickets?.[i] !== undefined
          ? name + "\t" + value.tickets[i]
          : name,
      ),
      ...value.skipped,
    ].join("\n"),
  );
  const rows = draft
    .split(/\r?\n/u)
    .filter((line) => line.trim())
    .map((line) => {
      const [name, ticket, ...rest] = allowTickets ? line.split("\t") : [line];
      return {
        name: name.trim().replace(/\s+/gu, " "),
        ticket: rest.length
          ? null
          : ticket === undefined
            ? undefined
            : parseTicket(ticket),
      };
    });
  const names = rows.map((row) => row.name);
  const ticketError = rows.some((row) => row.ticket === null);
  const keys = names.map(rosterNameKey);
  const valid =
    names.length > 0 &&
    names.length <= 200 &&
    names.every(
      (name) =>
        name.length <= 160 &&
        /^[\p{L}\p{M} .'\u2019-]+$/u.test(name) &&
        name.includes(" "),
    ) &&
    new Set(keys).size === names.length;
  return (
    <Modal title="Проверка списка группы" onClose={onClose}>
      <div className="sheet-review">
        <p>
          Распознано {value.names.length}. Перед добавлением проверьте ФИО и
          порядок.
        </p>
        {!!value.skipped.length && (
          <p role="status">
            Не удалось уверенно разобрать {value.skipped.length} фрагм. Они
            добавлены в конец поля. Допишите ФИО или уберите лишние строки.
          </p>
        )}
        {!!value.duplicates.length && (
          <p role="status">Найдены совпадающие ФИО. Проверьте повторы.</p>
        )}
        <Textarea
          label="Список для ведомости"
          value={draft}
          onChange={setDraft}
          rows={Math.min(14, Math.max(5, names.length))}
        />
        {allowTickets && value.tickets && (
          <p>Проверьте номера билетов справа от ФИО.</p>
        )}
        {ticketError && (
          <p role="alert">
            Проверьте номера билетов после табуляции. Если билета нет, оставьте
            поле пустым.
          </p>
        )}
        {!valid && (
          <p>Проверьте, чтобы в каждой строке было одно ФИО без повторов.</p>
        )}
        <div className="sheets-preview-actions">
          <Button kind="secondary" onClick={onClose}>
            Назад
          </Button>
          <Button
            disabled={!valid || ticketError}
            onClick={() =>
              onApply(
                rows.map(({ name, ticket }) => ({
                  name,
                  ticket: ticket ?? undefined,
                })),
              )
            }
          >
            Вставить в ведомость
          </Button>
        </div>
      </div>
    </Modal>
  );
}

type PreviewSheet = Omit<ReturnType<typeof blankSheet>, "rows"> & {
  rows: { name: string; grade: string; ticket: string }[];
};
export function GradeSheetPreview({
  sheet,
  busy,
  error,
  onClose,
  onDownload,
}: {
  sheet: PreviewSheet;
  busy: boolean;
  error: string;
  onClose: () => void;
  onDownload: (format: "pdf" | "docx") => Promise<void>;
}) {
  const data = printable(sheet);
  return (
    <Modal title="Предпросмотр ведомости" wide onClose={onClose}>
      <div className="sheets-preview">
        <div
          className="sheet-paper-scroll"
          role="region"
          aria-label="Печатный бланк ведомости"
          tabIndex={0}
        >
          {data.pages.map((rows, page) => (
            <article className="sheet-paper" key={page}>
              <p className="sheet-paper-college">{sheet.institution}</p>
              <h3>{data.title}</h3>
              {data.meta.map((line, i) => (
                <p className="sheet-paper-meta" key={i}>
                  {line}
                </p>
              ))}
              <table>
                <thead>
                  <tr>
                    {data.headers.map((header) => (
                      <th scope="col" key={header}>
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row: string[]) => (
                    <tr key={row[0]}>
                      {row.map((cell, i) => (
                        <td key={i}>{cell || "\u00a0"}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {page === data.pages.length - 1 && (
                <>
                  <div className="sheet-paper-footer">
                    {data.footer.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                  {sheet.teachers.map((name, i) => (
                    <div className="sheet-paper-sign" key={i}>
                      <span>
                        {name || "________________________"}
                        <br />
                        <small>(ФИО преподавателя)</small>
                      </span>
                      <span>
                        ________________
                        <br />
                        <small>(подпись преподавателя)</small>
                      </span>
                    </div>
                  ))}
                </>
              )}
              {data.pages.length > 1 && (
                <p className="sheet-paper-page">
                  Лист {page + 1} из {data.pages.length}
                </p>
              )}
            </article>
          ))}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="sheets-preview-actions">
          <Button kind="secondary" onClick={onClose}>
            Вернуться к редактированию
          </Button>
          <Button
            disabled={busy || !sheet.rows.length}
            onClick={() => onDownload("pdf")}
          >
            <Printer size={16} /> PDF для печати
          </Button>
          <Button
            disabled={busy || !sheet.rows.length}
            onClick={() => onDownload("docx")}
          >
            <FileDown size={16} /> Word
          </Button>
        </div>
      </div>
    </Modal>
  );
}
