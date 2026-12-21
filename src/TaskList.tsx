import { useEffect, useMemo, useState } from "react";
import { fmtTime } from "./store";
import { allTags, parseTask, scheduleIndex, taskText, type Task, type TaskApi } from "./tasks";
import { TagChip, TaskRow } from "./TaskRow";

type Props = { api: TaskApi; onClose: () => void; onOpenDay: (d: Date) => void };

const dayLabel = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return { date, text: date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) };
};

export function TaskList({ api, onClose, onOpenDay }: Props) {
  const [filter, setFilter] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [showDone, setShowDone] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (editing ? setEditing(null) : onClose());
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose, editing]);

  const tags = allTags(api.tasks);
  // Recomputed whenever tasks change, which is when attaching tends to change too.
  const scheduled = useMemo(() => scheduleIndex(), [api.tasks]);

  const matching = Object.values(api.tasks).filter((t) => filter.every((g) => t.tags.includes(g)));
  const open = matching.filter((t) => !t.done).sort((a, b) => b.created - a.created);
  const done = matching.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));

  const toggleTag = (g: string) => setFilter((f) => (f.includes(g) ? f.filter((x) => x !== g) : [...f, g]));

  const add = () => {
    if (api.add(text, filter)) setText(""); // new tasks get the tags you're looking at
  };

  const saveEdit = (t: Task) => {
    if (!editing) return;
    const { title, tags } = parseTask(editing.text);
    if (title) api.update({ ...t, title, tags });
    setEditing(null);
  };

  const where = (t: Task) => {
    const s = scheduled.get(t.id);
    if (!s?.length) return null;
    const first = s[s.length - 1]; // latest
    const { date, text } = dayLabel(first.day);
    return (
      <button type="button" className="task-when" onClick={() => { onOpenDay(date); onClose(); }}>
        📅 {text} · {first.title} {fmtTime(first.start)}{s.length > 1 ? ` (+${s.length - 1})` : ""}
      </button>
    );
  };

  const row = (t: Task) =>
    editing?.id === t.id ? (
      <form key={t.id} className="task-edit" onSubmit={(e) => { e.preventDefault(); saveEdit(t); }}>
        <input className="field" autoFocus value={editing.text} aria-label="Task and #tags"
          onChange={(e) => setEditing({ id: t.id, text: e.target.value })} onBlur={() => saveEdit(t)} />
      </form>
    ) : (
      <TaskRow key={t.id} task={t} onToggle={() => api.toggle(t.id)} sub={where(t)}
        onTitleClick={() => setEditing({ id: t.id, text: taskText(t) })}>
        <button type="button" className="task-x" aria-label={`Delete "${t.title}"`} title="Delete task"
          onClick={() => api.remove(t.id)}>✕</button>
      </TaskRow>
    );

  return (
    <div className="scrim" onPointerDown={onClose}>
      <div className="sheet tasks-sheet" onPointerDown={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <h2 className="sheet-title">Tasks</h2>

        <form className="task-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="field" placeholder={filter.length ? `New task (gets ${filter.map((g) => "#" + g).join(" ")})` : "New task… use #tags"}
            value={text} onChange={(e) => setText(e.target.value)} aria-label="New task" />
          <button type="submit" className="btn primary" disabled={!parseTask(text).title}>Add</button>
        </form>

        {tags.length > 0 && (
          <div className="tag-filter" role="group" aria-label="Filter by tag">
            <button type="button" className={`tag-chip all${filter.length === 0 ? " on" : ""}`} onClick={() => setFilter([])}>All</button>
            {tags.map((g) => <TagChip key={g} tag={g} on={filter.includes(g)} onClick={() => toggleTag(g)} />)}
          </div>
        )}

        <div className="task-list">
          {open.length === 0 && (
            <p className="hint">
              {Object.keys(api.tasks).length === 0
                ? "No tasks yet. Add one above, or from inside a block. Tags like #work or #home are how you sort them."
                : "Nothing open here."}
            </p>
          )}
          {open.map(row)}
          {done.length > 0 && (
            <>
              <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                {showDone ? "▾" : "▸"} Done ({done.length})
              </button>
              {showDone && done.map(row)}
            </>
          )}
        </div>

        <div className="row actions">
          <span className="hint">Tap a task to rename it or change its #tags.</span>
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
