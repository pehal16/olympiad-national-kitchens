import { useEffect, useMemo, useState } from "react";
import { FileDown, Printer } from "lucide-react";
import { Button, Input, Modal, Select, Textarea } from "./ui";
import { blankSheet } from "../shared/grade-sheet.mjs";
import { inspectRoster, rosterNameKey } from "../shared/grade-roster.mjs";
import { sheetHtml } from "../shared/grade-sheet-print.mjs";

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
    .replace(/[\s.№]/gu, "")
    .replace(/[–—−]/gu, "-");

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
  const items = plan.entries.flatMap((entry) => {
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
    const match = (label + " " + subjects.join(" "))
      .toLocaleLowerCase("ru")
      .includes(query.trim().toLocaleLowerCase("ru"));
    return match || key === value ? [[key, label, subjects] as const] : [];
  });
  const selected = items.find(([key]) => key === value);
  return (
    <div className="sheet-subject-picker">
      {plan.entries.filter((entry) => entry.type === type).length > 8 && (
        <Input
          label="Найти по названию или коду"
          value={query}
          onChange={setQuery}
        />
      )}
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
          ...items.map(([key, label]) => [key, label]),
        ]}
        onChange={(key: string) =>
          onSelect(key, items.find(([id]) => id === key)?.[2] || [""])
        }
      />
      {selected && selected[2].length > 1 && (
        <ul>
          {selected[2].map((s) => (
            <li key={s}>{s}</li>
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
  onClose,
}: {
  value: ReturnType<typeof inspectRoster>;
  onApply: (names: string[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(
    [...value.names, ...value.skipped].join("\n"),
  );
  const names = draft
    .split(/\r?\n/u)
    .map((line) => line.trim().replace(/\s+/gu, " "))
    .filter(Boolean);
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
        {!valid && (
          <p>Проверьте, чтобы в каждой строке было одно ФИО без повторов.</p>
        )}
        <div className="sheets-preview-actions">
          <Button kind="secondary" onClick={onClose}>
            Назад
          </Button>
          <Button disabled={!valid} onClick={() => onApply(names)}>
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
let fontRequest: Promise<string> | undefined;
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
  const [font, setFont] = useState("");
  useEffect(() => {
    let active = true;
    fontRequest ??= fetch("/constructor/fonts/PTSerif-Regular.ttf")
      .then(async (res) => {
        if (!res.ok) throw Error();
        const blob = await res.blob();
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      })
      .catch(() => {
        fontRequest = undefined;
        return "";
      });
    fontRequest.then((value) => {
      if (active) setFont(value);
    });
    return () => {
      active = false;
    };
  }, []);
  const document = useMemo(
    () => sheetHtml(sheet, { "PT Serif": font }),
    [sheet, font],
  );
  return (
    <Modal title="Предпросмотр ведомости" wide onClose={onClose}>
      <div className="sheets-preview">
        <iframe title="Печатный бланк ведомости" sandbox="" srcDoc={document} />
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
