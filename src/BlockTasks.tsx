import { Fragment, useState } from "react";
import { blockEntries, hasTag, parseTask, type TaskApi } from "./tasks";
import { flip, SubChip, SubList } from "./SubList";
import { dateKey } from "./store";
import { TagChip, TaskRow } from "./TaskRow";

type Props = {
  api: TaskApi;
  taskIds: string[];
  /** The day the block is on, and its series: a repeating task shows as that day's. */
  day?: string;
  series?: string;
  /** On a repeating block: "one" if changed tasks would be saved for just this one, "later" if for later ones too. */
  repeats?: "one" | "later";
  onChange: (ids: string[]) => void;
  /** Show a task in the tasks view. */
  onOpenTask?: (id: string) => void;
};

/** The Tasks section of the block editor. */
export function BlockTasks({ api, taskIds, day, series, repeats, onChange, onOpenTask }: Props) {
  const [q, setQ] = useState("");
  const attached = blockEntries({ taskIds, series }, api.tasks, day ?? dateKey(new Date()));
  const shown = new Set(attached.map((x) => x.task.id));
  // checklists start open; collapsed ones and collapsed sections, by the block's id for the task
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());

  // Typing also searches open tasks that aren't on this block yet.
  const { title, tags } = parseTask(q);
  const needle = title.toLowerCase();
  const matches =
    q.trim().length === 0
      ? []
      : Object.values(api.tasks)
          .filter((t) => !t.done && !taskIds.includes(t.id) && !shown.has(t.id))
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
      {attached.map(({ id, task: t }) => (
        <Fragment key={id}>
        <TaskRow task={t} onToggle={() => api.toggle(t.id)}
          sub={t.subtasks?.length ? <SubChip task={t} open={!folded.has(id)} onClick={() => setFolded((f) => flip(f, id))} /> : undefined}
          onTitleClick={onOpenTask && (() => onOpenTask(t.id))}>
          <button type="button" className="task-x" aria-label={`Take "${t.title}" off this block`}
            title="Take off this block (keeps the task)" onClick={() => onChange(taskIds.filter((x) => x !== id))}>
            ✕
          </button>
        </TaskRow>
        {!!t.subtasks?.length && !folded.has(id) && (
          <SubList task={t} api={api} onFlip={(x) => setFolded((f) => flip(f, `${id}/${x}`))}
            closed={new Set(t.subtasks.flatMap((x) => (x.section && folded.has(`${id}/${x.section}`) ? [x.section] : [])))} />
        )}
        </Fragment>
      ))}
      {repeats === "one" && <p className="hint">Choose “This and later” below to change the tasks on every one.</p>}
      {repeats === "later" && attached.some((x) => !x.task.repeat) && (
        <p className="hint">Tasks that repeat come back unticked on the next block. Give the others a repeat for that.</p>
      )}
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
