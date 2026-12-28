import { useState } from "react";
import { Check, RotateCcw, Trash2 } from "lucide-react";
import { Button, Modal } from "./ui";
import {
  activityNames,
  columnFromPlan,
  activityLabel,
} from "../shared/semester-columns.mjs";
import { MAX_SEMESTER_SUBJECT_TITLE } from "../shared/semester-sheet.mjs";

export type ColumnInfo = {
  activity: string;
  hours: number | null;
  print: boolean;
  planTitle?: string;
};
type PlanEntry = { title: string; kind?: string; hours?: number | null };

export function HoursPair({
  value,
  label,
  onChange,
}: {
  value: number | null;
  label: string;
  onChange: (v: number | null) => void;
}) {
  const set = (s: string, multiplier: number) => {
    if (!s) return onChange(null);
    const hours = Number(s) * multiplier;
    if (Number.isInteger(hours) && hours >= 0 && hours <= 10000)
      onChange(hours);
  };
  return (
    <div className="column-time">
      <label className="field">
        <span>{label}, ч</span>
        <input
          type="number"
          min="0"
          max="10000"
          step="1"
          placeholder="—"
          value={value ?? ""}
          onChange={(e) => set(e.currentTarget.value, 1)}
        />
      </label>
      <label className="field">
        <span>В парах</span>
        <input
          aria-label={label + " в парах"}
          type="number"
          min="0"
          max="5000"
          step="0.5"
          placeholder="—"
          value={value == null ? "" : value / 2}
          onChange={(e) => set(e.currentTarget.value, 2)}
        />
      </label>
    </div>
  );
}

export function SemesterColumn({
  index,
  initial,
  info,
  plan,
  close,
  commit,
  remove,
}: {
  index: number;
  initial?: string;
  info: ColumnInfo;
  plan: PlanEntry[];
  close: () => void;
  commit: (title: string, info: ColumnInfo) => void;
  remove: () => void;
}) {
  const [title, name] = useState(initial || "");
  const [detail, change] = useState(info);
  const original = plan.find((c) => c.title === info.planTitle);
  function fromPlan(row: PlanEntry) {
    name(row.title);
    change({ ...columnFromPlan(row), print: detail.print });
  }
  return (
    <Modal
      title={
        initial === undefined
          ? "Добавить предмет или занятие"
          : "Изменить графу " + (index + 1)
      }
      onClose={close}
    >
      <form
        className="column-edit"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim())
            commit(title.trim(), {
              ...detail,
              activity: detail.activity.trim(),
            });
        }}
      >
        <label className="field">
          <span>Название в ведомости</span>
          <textarea
            rows={2}
            required
            maxLength={MAX_SEMESTER_SUBJECT_TITLE}
            value={title}
            onChange={(e) => name(e.target.value)}
            placeholder="Например, ОП.11 Технология приготовления блюд"
          />
        </label>
        {!!plan.length && (
          <label className="field">
            <span>Подставить из учебного плана</span>
            <select
              value=""
              onChange={(e) => {
                if (e.target.value) fromPlan(plan[Number(e.target.value)]);
              }}
            >
              <option value="">Выбрать предмет, практику или экзамен</option>
              {plan.map((row, i) => (
                <option key={i} value={i}>
                  {row.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Вид занятия или аттестации</span>
          <input
            list="semester-activity-list"
            placeholder="Выберите или напишите свой вариант"
            maxLength={100}
            value={detail.activity}
            onFocus={(e) => e.target.select()}
            onChange={(e) => change({ ...detail, activity: e.target.value })}
          />
        </label>
        <datalist id="semester-activity-list">
          {activityNames.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </datalist>
        <div className="column-choices">
          {["Пара", "Занятие", "Зачёт", "Дифзачёт", "Экзамен"].map(
            (activity) => (
              <button
                key={activity}
                type="button"
                aria-pressed={detail.activity === activity}
                onClick={() => change({ ...detail, activity })}
              >
                {activity}
              </button>
            ),
          )}
        </div>
        <HoursPair
          label="Часы по графе"
          value={detail.hours}
          onChange={(hours) => change({ ...detail, hours })}
        />
        <small>
          Одна пара равна двум академическим часам. Общий план семестра задаётся
          отдельно.
        </small>
        <label className="column-print">
          <input
            type="checkbox"
            checked={detail.print}
            onChange={(e) => change({ ...detail, print: e.target.checked })}
          />
          Печатать вид и часы рядом с названием
        </label>
        <div className="column-example">
          <small>В бланке и Excel</small>
          <div>
            {title.trim() || "Название"}
            {detail.print && activityLabel(detail)
              ? " (" + activityLabel(detail) + ")"
              : ""}
          </div>
        </div>
        {initial !== undefined && (
          <small>
            Оценки останутся в этой графе. Для другого предмета с пустыми
            оценками добавьте новую графу.
          </small>
        )}
        <div className="actions">
          <Button type="submit" kind="primary" disabled={!title.trim()}>
            <Check size={16} />
            {initial === undefined ? "Добавить графу" : "Применить"}
          </Button>
          {original && (
            <Button onClick={() => fromPlan(original)}>
              <RotateCcw size={15} />
              По плану
            </Button>
          )}
          {initial !== undefined && (
            <Button onClick={remove}>
              <Trash2 size={15} />
              Удалить графу
            </Button>
          )}
          <Button onClick={close}>Отмена</Button>
        </div>
      </form>
    </Modal>
  );
}
