import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dateKey, fmtTime } from "./store";
import { pastDayLabel, type Task } from "./tasks";
import { Check } from "./TaskRow";

type Props = {
  tasks: Task[];
  onToggle?: (id: string) => void;
  /** Show a task in the tasks view. */
  onOpenTask?: (id: string) => void;
  /** Timed: a pill on the timeline that opens a popover. Untimed: a chip in the all-day row that opens in place. */
  time?: number;
  /** Tasks from earlier days ("2 overdue"). */
  overdue?: boolean;
};

/** Several tasks due at the same time (or on the same day), collapsed into "3 tasks due". */
export function DueGroup({ tasks, onToggle, onOpenTask, time, overdue }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // the timed popover is placed against the window, so a narrow week column can't clip it
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const timed = time !== undefined;
  const today = dateKey(new Date());

  // close when tapping elsewhere, or on Esc
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) =>
      !root.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [open]);

  const done = tasks.filter((t) => t.done).length;
  const left = tasks.length - done;
  const allDone = left === 0;
  const label = overdue ? `${left} overdue`
    : allDone ? `${tasks.length} tasks done`
    : `${left} ${left === 1 ? "task" : "tasks"} due`;

  useLayoutEffect(() => {
    if (!open || time === undefined) return;
    const place = () => {
      const r = btn.current?.getBoundingClientRect();
      if (!r) return;
      const w = 240;
      setPos({ left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)), top: r.bottom + 6 });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, time]);

  const openTask = (id: string) => { setOpen(false); onOpenTask?.(id); };
  const listEl = (
    <div ref={list} className="due-group-list" role="group" aria-label={label}
      style={timed && pos ? { position: "fixed", left: pos.left, top: pos.top, width: 240 } : undefined}
      onPointerDown={(e) => e.stopPropagation()}>
      {tasks.map((t) => (
        <div key={t.id} className={`due-group-item${t.done ? " done" : ""}`} onClick={() => openTask(t.id)}>
          <Check done={t.done} priority={t.priority} label={t.title} onToggle={() => onToggle?.(t.id)} />
          <span role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && openTask(t.id)}>{t.title}</span>
          {timed && !t.done && t.due && t.due < today && <small className="due-group-from">{pastDayLabel(t.due)}</small>}
        </div>
      ))}
    </div>
  );

  return (
    <div ref={root} className={`due-group ${timed ? "timed" : "allday"}${open ? " open" : ""}${allDone ? " done" : ""}`}
      onPointerDown={(e) => e.stopPropagation()}>
      <button ref={btn} type="button" className="due-group-btn" aria-expanded={open}
        aria-label={`${label}${timed ? ` at ${fmtTime(time)}` : ""}${done && !allDone ? `, ${done} done` : ""}`}
        title={tasks.map((t) => `${t.done ? "✓ " : ""}${t.title}`).join("\n")} onClick={() => setOpen(!open)}>
        <span className="due-group-count" aria-hidden>{allDone ? "✓" : left}</span>
        <span className="due-group-label">{label}</span>
        {timed && <span className="due-pill-time">{fmtTime(time).replace(":00", "")}</span>}
        {done > 0 && !allDone && <span className="due-group-done">· {done} done</span>}
        <span className="due-group-caret" aria-hidden>{open ? "▴" : "▾"}</span>
      </button>
      {open && !timed && listEl}
      {open && timed && pos && createPortal(<div className="due-group timed-pop">{listEl}</div>, document.body)}
    </div>
  );
}
