import type { ReactNode } from "react";
import { colorVars, usePalette } from "./palette";
import { PRIORITY_LABEL, type Priority, type Task } from "./tasks";

/** Drag data type for a task dragged from the list onto the timeline. */
export const TASK_MIME = "application/x-planner-task";

/** A tag always gets the same palette colour. */
function tagSlot(tag: string, n: number) {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return String(h % n);
}

export function TagChip({ tag, on, onClick }: { tag: string; on?: boolean; onClick?: () => void }) {
  const palette = usePalette();
  const style = colorVars(tagSlot(tag, palette.colors.length), palette);
  return onClick ? (
    <button type="button" className={`tag-chip${on ? " on" : ""}`} style={style} aria-pressed={on} onClick={onClick}>
      #{tag}
    </button>
  ) : (
    <span className="tag-chip" style={style}>#{tag}</span>
  );
}

export function Check({ done, onToggle, label, priority }: {
  done: boolean; onToggle: () => void; label: string; priority?: Priority;
}) {
  return (
    <button type="button" role="checkbox" aria-checked={done}
      aria-label={priority ? `${label} (${PRIORITY_LABEL[priority]} priority)` : label}
      className={`check${done ? " on" : ""}${priority ? ` p${priority}` : ""}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}>
      {done && <svg viewBox="0 0 16 16" aria-hidden><path d="M3.5 8.5l3 3 6-7" /></svg>}
    </button>
  );
}

type Props = {
  task: Task;
  onToggle: () => void;
  /** Extra controls at the end of the row. */
  children?: ReactNode;
  /** A line under the title, e.g. where it's scheduled. */
  sub?: ReactNode;
  onTitleClick?: () => void;
  /** Description, shown as a muted line under the title. */
  desc?: string;
  /** Let the row be dragged onto the timeline. */
  draggable?: boolean;
};

export function TaskRow({ task, onToggle, children, sub, onTitleClick, draggable, desc }: Props) {
  return (
    <div className={`task-row${task.done ? " done" : ""}${draggable ? " draggable" : ""}`} draggable={draggable}
      onDragStart={draggable ? (e) => {
        e.dataTransfer.setData(TASK_MIME, task.id);
        e.dataTransfer.setData("text/plain", task.title);
        e.dataTransfer.effectAllowed = "copyLink";
        document.body.classList.add("dragging-task");
      } : undefined}
      onDragEnd={draggable ? () => document.body.classList.remove("dragging-task") : undefined}>
      <Check done={task.done} onToggle={onToggle} label={task.title} priority={task.priority} />
      <div className="task-main">
        <span className="task-title" onClick={onTitleClick} role={onTitleClick ? "button" : undefined}
          tabIndex={onTitleClick ? 0 : undefined}
          onKeyDown={(e) => onTitleClick && e.key === "Enter" && onTitleClick()}>
          {task.title}
        </span>
        {desc && <span className="task-notes" onClick={onTitleClick}>{desc}</span>}
        {(task.tags.length > 0 || sub) && (
          <span className="task-meta">
            {task.tags.map((g) => <TagChip key={g} tag={g} />)}
            {sub && <span className="task-sub">{sub}</span>}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
