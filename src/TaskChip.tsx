import { fmtTime } from "./store";
import type { Task } from "./tasks";
import { Check } from "./TaskRow";

/** A due task on the plan, styled like Google Calendar: a filled chip with a round tick and "Title, 3pm". */
export function TaskChip({ task, time, from, onToggle, onOpen }: {
  task: Task;
  onToggle: () => void;
  /** Show it in the tasks view. */
  onOpen: () => void;
  /** Minutes from midnight; none in the all-day row. */
  time?: number;
  /** The earlier day it was due, when it's overdue from one. */
  from?: string;
}) {
  const when = [from, time === undefined ? "" : fmtTime(time).replace(":00", "")].filter(Boolean).join(" ");
  return (
    <div className={`task-chip${task.done ? " done" : ""}`}
      title={`${task.title}${when ? ` · due ${when}` : ""}`}
      onPointerDown={(e) => e.stopPropagation()} onClick={onOpen}>
      <Check done={task.done} priority={task.priority} label={task.title} onToggle={onToggle} />
      {task.priority && !task.done && <i className={`block-prio p${task.priority}`} aria-hidden>!</i>}
      <span className="task-chip-text" role="button" tabIndex={0}
        onKeyDown={(e) => e.key === "Enter" && onOpen()}><span className="task-chip-title">{task.title}</span>{when && `, ${when}`}</span>
    </div>
  );
}
