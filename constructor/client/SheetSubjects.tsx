import { useState } from "react";
import { ArrowUp, ArrowDown, Plus, Trash2, Pencil } from "lucide-react";
import { Button, Modal } from "./ui";
import type { Plan } from "./GradeSheetTools";

export function SheetSubjects({
  subjects,
  plan,
  commit,
}: {
  subjects: string[];
  plan?: Plan | null;
  commit: (values: string[]) => void;
}) {
  const [rows, setRows] = useState<string[] | null>(null);
  const options = rows
    ? [
        ...new Set(
          plan?.entries.flatMap((entry) =>
            entry.subjects.map((s) =>
              [s.code, s.title].filter(Boolean).join(" "),
            ),
          ),
        ),
      ]
    : [];
  const values = rows?.map((v) => v.trim()).filter(Boolean) || [];
  function move(i: number, j: number) {
    if (!rows || j < 0 || j >= rows.length) return;
    const copy = rows.slice();
    [copy[i], copy[j]] = [copy[j], copy[i]];
    setRows(copy);
  }
  return (
    <>
      <Button
        onClick={() => setRows(subjects.length ? subjects.slice() : [""])}
      >
        <Pencil size={15} />
        Изменить или добавить предмет
      </Button>
      {rows && (
        <Modal title="Предметы в бланке" onClose={() => setRows(null)}>
          <div className="sheet-subject-editor">
            <small>
              Порядок названий в бланке будет таким же. Все предметы в этой
              ведомости получают одну общую оценку.
            </small>
            {rows.map((row, i) => {
              const change = (value: string) =>
                setRows(rows.map((old, j) => (i === j ? value : old)));
              return (
                <div key={i} className="sheet-subject-editor-row">
                  <div className="actions">
                    <b>Предмет {i + 1}</b>
                    <Button
                      title={"Выше " + (i + 1)}
                      disabled={!i}
                      onClick={() => move(i, i - 1)}
                    >
                      <ArrowUp size={15} />
                    </Button>
                    <Button
                      title={"Ниже " + (i + 1)}
                      disabled={i + 1 === rows.length}
                      onClick={() => move(i, i + 1)}
                    >
                      <ArrowDown size={15} />
                    </Button>
                    <Button
                      title={"Удалить предмет " + (i + 1)}
                      onClick={() =>
                        rows.length > 1
                          ? setRows(rows.filter((_, j) => i !== j))
                          : change("")
                      }
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                  <textarea
                    aria-label={"Название предмета " + (i + 1)}
                    rows={2}
                    maxLength={400}
                    value={row}
                    placeholder="Введите своё название"
                    onChange={(e) =>
                      change(e.target.value.replace(/[\r\n]+/g, " "))
                    }
                  />
                  {!!options.length && (
                    <select
                      aria-label={"Взять из плана " + (i + 1)}
                      value=""
                      onChange={(e) => {
                        if (e.target.value) change(e.target.value);
                      }}
                    >
                      <option value="">Выбрать из плана группы</option>
                      {options.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
            <div className="actions">
              <Button
                disabled={rows.length >= 12}
                onClick={() => setRows([...rows, ""])}
              >
                <Plus size={15} />
                Добавить предмет
              </Button>
              <Button
                kind="primary"
                disabled={!values.length || values.length > 12}
                onClick={() => {
                  commit(values);
                  setRows(null);
                }}
              >
                Применить
              </Button>
              <Button onClick={() => setRows(null)}>Отмена</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
