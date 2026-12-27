import { useState } from "react";
import { groupSubs, type Task, type TaskApi } from "./tasks";
import { Check } from "./TaskRow";

/** The set with `x` added, or removed if it was in it. */
export const flip = (set: ReadonlySet<string>, x: string): ReadonlySet<string> => {
  const next = new Set(set);
  if (!next.delete(x)) next.add(x);
  return next;
};

/** The add box in the checklist under a task. */
function QuickSub({ label, onAdd }: { label: string; onAdd: (title: string) => void }) {
  const [text, setText] = useState("");
  return (
    <input className="sub-input add" placeholder="+ Add a subtask" value={text} aria-label={label}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault(); // inside the block editor: don't save the block
        if (text.trim()) { onAdd(text); setText(""); }
      }} />
  );
}

/** The chip that opens a task's checklist: "☑ 2/4". */
export function SubChip({ task, open, onClick }: { task: Task; open: boolean; onClick: () => void }) {
  const subs = task.subtasks ?? [];
  return (
    <button type="button" className={`sub-chip${open ? " open" : ""}${subs.every((x) => x.done) ? " all" : ""}`}
      aria-expanded={open} title={open ? "Hide subtasks" : "Show subtasks"} onClick={onClick}>
      ☑ {subs.filter((x) => x.done).length}/{subs.length}<span className="sub-caret" aria-hidden />
    </button>
  );
}

/** A task's checklist, by section. `closed`: names of the collapsed sections. */
export function SubList({ task, api, closed, onFlip }: {
  task: Task; api: TaskApi; closed: ReadonlySet<string>; onFlip: (section: string) => void;
}) {
  const subs = task.subtasks ?? [];
  const groups = subs.length ? groupSubs(subs) : [{ section: undefined, items: subs }];
  return (
    <div className="sub-list">
      {groups.map(({ section, items }) => (
        <div key={section ?? ""} className="sub-group" role="group" aria-label={section ?? "Subtasks"}>
          {section && (
            <button type="button" className="sub-head" aria-expanded={!closed.has(section)} onClick={() => onFlip(section)}>
              <span className="sub-caret" aria-hidden />
              <span>{section}</span>
              <span className="sub-count">{items.filter((x) => x.done).length}/{items.length}</span>
            </button>
          )}
          {!(section && closed.has(section)) && items.map((x) => (
            <div key={x.id} className={`sub-row${x.done ? " done" : ""}`}>
              <Check done={x.done} priority={x.priority} label={x.title} onToggle={() => api.toggleSub(task.id, x.id)} />
              <span>{x.title}</span>
            </div>
          ))}
          {!(section && closed.has(section)) && <QuickSub label={`New subtask for ${section ?? task.title}`} onAdd={(title) => api.addSub(task.id, title, section)} />}
        </div>
      ))}
    </div>
  );
}
