import { useState } from "react";
import { createPortal } from "react-dom";
import { semesterLabel, semesterMarkLabel } from "../shared/semester-sheet.mjs";
import { api } from "./api";
import { Button, Modal } from "./ui";
import type { Sheet } from "./SemesterSheets";

type Source = {
  id: string;
  revision: number;
  subject: string;
  title: string;
  teacher: string;
  date: string;
};
type Review = {
  same: number;
  changes: { r: number; col: number; mark: string }[];
  gaps: { col: number; rows: number[] }[];
  issues: {
    r?: number;
    col?: number;
    source?: string;
    student?: string;
    reason: string;
  }[];
};
type Preview = { sources: Source[]; review: Review; selected: string[] };

export function SemesterTransfer({
  sheet,
  prepare,
  done,
}: {
  sheet: Sheet;
  prepare: () => Promise<Sheet>;
  done: (saved: Sheet, count: number) => void;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function request(selected?: string[], apply = false) {
    if (selected && !apply && preview) setPreview({ ...preview, selected });
    setPending(true);
    setError("");
    try {
      const target = selected ? sheet : await prepare();
      const selection = selected?.map((id) => ({
        id,
        revision: preview?.sources.find((s) => s.id === id)?.revision,
      }));
      const data = await api("/shared-sheets/transfer", {
        id: target.id,
        revision: target.revision,
        selection,
        apply,
      });
      if (apply) {
        setPreview(undefined);
        done(data.saved, data.review.changes.length);
      } else
        setPreview({
          ...data,
          selected: selected ?? data.sources.map((s: Source) => s.id),
        });
    } catch (cause) {
      if (!preview) throw cause;
      setError((cause as Error).message);
    } finally {
      setPending(false);
    }
  }
  const review = preview?.review;
  const missing = review?.gaps.reduce((n, g) => n + g.rows.length, 0);
  return (
    <>
      <Button
        kind="secondary"
        disabled={
          pending ||
          !sheet.group ||
          !sheet.year ||
          !sheet.students.length ||
          !sheet.subjects.length
        }
        title="Сохранить текущую ведомость и подобрать результаты группы за семестр"
        onClick={() => request()}
      >
        Заполнить из готовых ведомостей
      </Button>
      {preview &&
        review &&
        createPortal(
          <Modal
            wide
            title="Перенос оценок"
            onClose={() => {
              if (!pending) setPreview(undefined);
            }}
          >
            <strong>
              {sheet.group} · {sheet.year} · {semesterLabel(sheet)}
            </strong>
            <p>
              При переносе ведомость сохранится в черновиках. Заполним только
              пустые ячейки. Оценки в источниках останутся без изменений.
            </p>
            {error && (
              <div role="alert" className="transfer-warning">
                {error}{" "}
                <Button onClick={() => request()}>Обновить подбор</Button>
              </div>
            )}
            {!preview.sources.length ? (
              <p>
                Нет доступных аттестационных ведомостей за этот семестр.
                Проверьте группу и учебный год. Автору нужно нажать «Готово», а
                владельцу кабинета — назначить куратора группы.
              </p>
            ) : (
              <fieldset className="curator-setup" disabled={pending || !!error}>
                <legend>Аттестационные ведомости</legend>
                {preview.sources.map((s) => (
                  <label className="transfer-source" key={s.id}>
                    <input
                      type="checkbox"
                      checked={preview.selected.includes(s.id)}
                      onChange={(e) =>
                        void request(
                          e.target.checked
                            ? [...preview.selected, s.id]
                            : preview.selected.filter((v) => v !== s.id),
                        )
                      }
                    />
                    <span>
                      <strong>{s.subject}</strong>
                      <br />
                      {s.title} · {s.teacher} ·{" "}
                      {s.date.split("-").reverse().join(".")}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="sheet-buttons">
              <Button
                disabled={pending || !!error || !review.changes.length}
                onClick={() => request(preview.selected, true)}
              >
                Перенести оценки
              </Button>
              <span role="status">
                {pending
                  ? "Сверяем данные…"
                  : "К переносу — " +
                    review.changes.length +
                    " · Уже совпадают — " +
                    review.same +
                    " · Останется пустых — " +
                    missing}
              </span>
            </div>
            {!!review.issues.length && (
              <details open className="transfer-warning">
                <summary>Требуют проверки ({review.issues.length})</summary>
                <ul>
                  {review.issues.map((item, i) => (
                    <li key={i}>
                      {item.col != null
                        ? sheet.subjects[item.col]
                        : preview.sources.find((s) => s.id === item.source)
                            ?.subject}
                      {" · "}
                      {item.r != null
                        ? sheet.students[item.r].name
                        : item.student}{" "}
                      — {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!!review.changes.length && (
              <details open className="transfer-review">
                <summary>Новые оценки ({review.changes.length})</summary>
                <div className="shared-grid">
                  <table>
                    <thead>
                      <tr>
                        <th>Студент</th>
                        <th>Дисциплина</th>
                        <th>Оценка</th>
                      </tr>
                    </thead>
                    <tbody>
                      {review.changes.map(({ r, col, mark }) => (
                        <tr key={r + "-" + col}>
                          <td>{sheet.students[r].name}</td>
                          <td>{sheet.subjects[col]}</td>
                          <td>
                            <strong>{semesterMarkLabel(mark)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            {!!missing && (
              <details className="transfer-missing">
                <summary>Пустые ячейки после переноса ({missing})</summary>
                {review.gaps.map(({ col, rows }) => (
                  <details key={col}>
                    <summary>
                      {sheet.subjects[col]} ({rows.length})
                    </summary>
                    <p>{rows.map((r) => sheet.students[r].name).join(", ")}</p>
                  </details>
                ))}
              </details>
            )}
            <Button
              kind="secondary"
              disabled={pending}
              onClick={() => setPreview(undefined)}
            >
              Закрыть без переноса
            </Button>
          </Modal>,
          document.body,
        )}
    </>
  );
}
