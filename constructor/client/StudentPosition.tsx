import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GripVertical } from "lucide-react";
import { moveRow } from "../shared/grade-roster.mjs";
import { Button } from "./ui";
import "./student-position.css";

// The editors have independent scroll areas, some inside a modal.
function scrollArea(list: HTMLElement) {
  for (let el: HTMLElement | null = list; el; el = el.parentElement) {
    if (
      el.scrollHeight > el.clientHeight &&
      /auto|scroll/.test(getComputedStyle(el).overflowY)
    )
      return el;
  }
  return document.documentElement;
}

function startDrag(source: HTMLElement, from: number) {
  const list = source.parentElement!;
  const area = scrollArea(list);
  const rows = Array.from(list.children) as HTMLElement[];
  let to = from,
    frame = 0;
  source.classList.add("student-moving");
  function update(y: number) {
    cancelAnimationFrame(frame);
    const bounds =
      area === document.documentElement
        ? { top: 0, bottom: innerHeight }
        : area.getBoundingClientRect();
    const top = Math.max(0, bounds.top),
      bottom = Math.min(innerHeight, bounds.bottom);
    const speed = y < top + 32 ? -9 : y > bottom - 32 ? 9 : 0;
    const before = area.scrollTop;
    if (speed) area.scrollTop += speed;
    if (area.scrollTop !== before)
      frame = requestAnimationFrame(() => update(y));

    const next = rows.findIndex(
      (row) => y < row.getBoundingClientRect().bottom,
    );
    const target = next < 0 ? rows.length - 1 : next;
    if (target === to) return;
    rows[to].removeAttribute("data-student-drop");
    to = target;
    if (to !== from)
      rows[to].dataset.studentDrop = to < from ? "before" : "after";
  }
  function stop() {
    cancelAnimationFrame(frame);
    source.classList.remove("student-moving");
    rows[to].removeAttribute("data-student-drop");
    return list.children[to] === rows[to] &&
      list.children.length === rows.length
      ? to
      : from;
  }
  return { update, stop };
}

export function StudentPosition<T extends string | { name: string }>({
  rows,
  index,
  change,
}: {
  rows: T[];
  index: number;
  change: (next: T[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const drag = useRef<ReturnType<typeof startDrag> | null>(null);
  const origin = useRef(0);
  const pointer = useRef(0);
  const dragged = useRef(false);
  const student = rows[index];
  const name = typeof student === "string" ? student : student.name;
  const row = () =>
    button.current?.closest<HTMLElement>("tr, li, [data-student-row]");

  function cancel() {
    drag.current?.stop();
    drag.current = null;
  }
  useEffect(() => cancel, []);
  function move(to: number) {
    const next = moveRow(rows, index, to);
    if (next === rows || button.current?.matches(":disabled")) return;
    const list = row()?.parentElement;
    change(next);
    requestAnimationFrame(() => {
      const dest =
        list?.children[to]?.querySelector<HTMLButtonElement>(
          ".student-position",
        );
      dest?.focus({ preventScroll: true });
      dest?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }
  return (
    <>
      <button
        type="button"
        className="student-position"
        ref={button}
        title="Перетащите строку или нажмите, чтобы указать новое место"
        aria-label={"Изменить позицию студента " + (index + 1)}
        aria-haspopup="dialog"
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        disabled={rows.length < 2}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          dragged.current = false;
          origin.current = e.clientY;
          pointer.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!e.isPrimary || !e.currentTarget.hasPointerCapture(e.pointerId))
            return;
          if (!drag.current) {
            if (Math.abs(e.clientY - origin.current) < 5) return;
            const source = row();
            if (!source) return;
            dragged.current = true;
            drag.current = startDrag(source, index);
          }
          drag.current.update(e.clientY);
        }}
        onLostPointerCapture={cancel}
        onPointerCancel={cancel}
        onPointerUp={(e) => {
          if (!e.isPrimary || !drag.current) return;
          const to = drag.current.stop();
          drag.current = null;
          move(to);
        }}
        onClick={(e) => {
          if (e.detail && dragged.current) return;
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && drag.current) {
            e.currentTarget.releasePointerCapture(pointer.current);
            cancel();
          }
          if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
          e.preventDefault();
          move(index + (e.key === "ArrowUp" ? -1 : 1));
        }}
      >
        <GripVertical size={15} aria-hidden />
        {index + 1}
      </button>
      {open &&
        createPortal(
          <dialog
            className="student-position-dialog"
            aria-label="Переместить студента"
            ref={(node) => {
              if (node && !node.open) node.showModal();
            }}
            onClose={() => setOpen(false)}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const target = e.currentTarget.elements.namedItem(
                  "position",
                ) as HTMLInputElement;
                e.currentTarget.closest("dialog")?.close();
                move(target.valueAsNumber - 1);
              }}
            >
              <strong>Переместить студента</strong>
              <div>
                {index + 1}. {name}
              </div>
              <label>
                Новое место в списке (1–{rows.length})
                <input
                  name="position"
                  type="number"
                  inputMode="numeric"
                  required
                  min={1}
                  max={rows.length}
                  defaultValue={index + 1}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <footer>
                <Button kind="secondary" onClick={() => setOpen(false)}>
                  Отмена
                </Button>
                <Button type="submit">Переместить</Button>
              </footer>
            </form>
          </dialog>,
          document.body,
        )}
    </>
  );
}
