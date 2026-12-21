import type { ReactNode } from "react";
import { colorVars, usePalette } from "./palette";
import type { Task } from "./tasks";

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

export function Check({ done, onToggle, label }: { done: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={done} aria-label={label}
      className={`check${done ? " on" : ""}`}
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
};

export function TaskRow({ task, onToggle, children, sub, onTitleClick }: Props) {
  return (
    <div className={`task-row${task.done ? " done" : ""}`}>
      <Check done={task.done} onToggle={onToggle} label={task.title} />
      <div className="task-main">
        <span className="task-title" onClick={onTitleClick} role={onTitleClick ? "button" : undefined}
          tabIndex={onTitleClick ? 0 : undefined}
          onKeyDown={(e) => onTitleClick && e.key === "Enter" && onTitleClick()}>
          {task.title}
        </span>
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
