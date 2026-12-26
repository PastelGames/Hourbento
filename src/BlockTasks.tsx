import { useState } from "react";
import { hasTag, parseTask, type Task, type TaskApi } from "./tasks";
import { TagChip, TaskRow } from "./TaskRow";

type Props = {
  api: TaskApi;
  taskIds: string[];
  onChange: (ids: string[]) => void;
  /** Show a task in the tasks view. */
  onOpenTask?: (id: string) => void;
};

/** The Tasks section of the block editor. */
export function BlockTasks({ api, taskIds, onChange, onOpenTask }: Props) {
  const [q, setQ] = useState("");
  const attached = taskIds.map((id) => api.tasks[id]).filter((t): t is Task => !!t);

  // Typing also searches open tasks that aren't on this block yet.
  const { title, tags } = parseTask(q);
  const needle = title.toLowerCase();
  const matches =
    q.trim().length === 0
      ? []
      : Object.values(api.tasks)
          .filter((t) => !t.done && !taskIds.includes(t.id))
          .filter((t) => (!needle || t.title.toLowerCase().includes(needle)) && tags.every((g) => hasTag(t, g)))
          .sort((a, b) => b.created - a.created)
          .slice(0, 5);

  const create = () => {
    const t = api.add(q);
    if (t) onChange([...taskIds, t.id]);
    setQ("");
  };

  return (
    <div className="block-tasks">
      <div className="block-tasks-head">Tasks</div>
      {attached.map((t) => (
        <TaskRow key={t.id} task={t} onToggle={() => api.toggle(t.id)}
          onTitleClick={onOpenTask && (() => onOpenTask(t.id))}>
          <button type="button" className="task-x" aria-label={`Take "${t.title}" off this block`}
            title="Take off this block (keeps the task)" onClick={() => onChange(taskIds.filter((x) => x !== t.id))}>
            ✕
          </button>
        </TaskRow>
      ))}
      <input className="task-input" placeholder="Add a task, or find one… use #tags" value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault(); // don't save the whole block
            if (q.trim()) create();
          }
        }} />
      {matches.length > 0 && (
        <div className="task-suggest" role="listbox" aria-label="Existing tasks">
          {matches.map((t) => (
            <button type="button" key={t.id} role="option" aria-selected={false} className="task-suggest-item"
              onClick={() => { onChange([...taskIds, t.id]); setQ(""); }}>
              <span>+ {t.title}</span>
              {t.tags.map((g) => <TagChip key={g} tag={g} />)}
            </button>
          ))}
          {title && <div className="task-suggest-hint">Enter adds “{title}” as a new task</div>}
        </div>
      )}
    </div>
  );
}
