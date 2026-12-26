import { useContext, type MouseEvent, type ReactNode } from "react";
import { colorVars, usePalette } from "./palette";
import { PRIORITY_LABEL, tagColor, TagColorContext, type Priority, type Task } from "./tasks";

/** Drag data type for a task dragged from the list onto the timeline. */
export const TASK_MIME = "application/x-planner-task";

export function TagChip({ tag, on, onClick }: { tag: string; on?: boolean; onClick?: () => void }) {
  const palette = usePalette();
  const colors = useContext(TagColorContext);
  const cut = tag.lastIndexOf("/");
  // the parent part is hidden where the tag is listed under its parent
  const label = cut < 0 ? `#${tag}` : <><span className="tag-parent">#{tag.slice(0, cut)}</span>{tag.slice(cut)}</>;
  const style = colorVars(tagColor(tag, colors, palette.colors.length), palette);
  return onClick ? (
    <button type="button" className={`tag-chip${on ? " on" : ""}`} style={style} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  ) : (
    <span className="tag-chip" style={style}>{label}</span>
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
  onTitleClick?: (e: MouseEvent | null) => void;
  /** Select mode: a selection box instead of the checkbox, and the row toggles it. */
  select?: { on: boolean; onToggle: () => void };
  /** Description, shown as a muted line under the title. */
  desc?: string;
  /** Let the row be dragged onto the timeline. */
  draggable?: boolean;
};

export function TaskRow({ task, onToggle, children, sub, onTitleClick, draggable, desc, select }: Props) {
  if (select) draggable = false;
  const titleClick = select ? () => select.onToggle() : onTitleClick;
  return (
    <div data-task={task.id} className={`task-row${task.done ? " done" : ""}${draggable ? " draggable" : ""}${select ? " selecting" : ""}${select?.on ? " selected" : ""}`}
      draggable={draggable}
      onClick={select ? (e) => { if (!(e.target as HTMLElement).closest("button, a, input")) select.onToggle(); } : undefined}
      onDragStart={draggable ? (e) => {
        e.dataTransfer.setData(TASK_MIME, task.id);
        e.dataTransfer.setData("text/plain", task.title);
        e.dataTransfer.effectAllowed = "copyLink";
        document.body.classList.add("dragging-task");
      } : undefined}
      onDragEnd={draggable ? () => document.body.classList.remove("dragging-task") : undefined}>
      {select ? (
        <button type="button" role="checkbox" aria-checked={select.on} aria-label={`Select ${task.title}`}
          className={`select-box${select.on ? " on" : ""}`} onClick={(e) => { e.stopPropagation(); select.onToggle(); }}>
          {select.on && <svg viewBox="0 0 16 16" aria-hidden><path d="M3.5 8.5l3 3 6-7" /></svg>}
        </button>
      ) : (
        <Check done={task.done} onToggle={onToggle} label={task.title} priority={task.priority} />
      )}
      <div className="task-main">
        <span className="task-title" role={titleClick ? "button" : undefined} tabIndex={titleClick && !select ? 0 : undefined}
          onClick={select ? undefined : (e) => onTitleClick?.(e)}
          onKeyDown={(e) => !select && onTitleClick && e.key === "Enter" && onTitleClick(null)}>
          {task.title}
        </span>
        {desc && <span className="task-notes" onClick={select ? undefined : (e) => onTitleClick?.(e)}>{desc}</span>}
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
