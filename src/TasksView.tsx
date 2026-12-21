import { useEffect, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react";
import * as db from "./db";
import { dateKey, fmtTime } from "./store";
import {
  allTags, byDue, dueLabel, parseTask, scheduleIndex, taskText,
  PRIORITY_LABEL, type PinApi, type Priority, type Task, type TaskApi,
} from "./tasks";
import { TagChip, TaskRow } from "./TaskRow";

export type Scope = "all" | "today" | "upcoming";

type Props = {
  api: TaskApi;
  pins: PinApi;
  onOpenDay: (d: Date) => void;
  /** Rows can be dragged onto the time blocks (side by side). */
  canDrag?: boolean;
};

const SCOPES: { id: Scope; label: string; icon: string }[] = [
  { id: "all", label: "All tasks", icon: "🌸" },
  { id: "today", label: "Today", icon: "☀️" },
  { id: "upcoming", label: "Upcoming", icon: "🗓️" },
];

const parseDay = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export function DueChip({ due }: { due: string }) {
  const { text, tone } = dueLabel(due);
  return <span className={`due-chip ${tone}`}>{text}</span>;
}

/** The tasks view: a sidebar of views and tags, and the list. */
export function TasksView({ api, pins, onOpenDay, canDrag }: Props) {
  const [scope, setScope] = useState<Scope>("all");
  const [filter, setFilter] = useState<string[]>([]);
  const [showDone, setShowDone] = useState(false);
  const [railOpen, setRailOpen] = useState(false); // narrow layouts: the full tag list
  const today = dateKey(new Date());

  const all = Object.values(api.tasks);
  const tags = allTags(api.tasks);
  const pinned = pins.pinned.filter((g) => tags.includes(g));
  const others = tags.filter((g) => !pinned.includes(g));
  const openCount = (pred: (t: Task) => boolean) => all.filter((t) => !t.done && pred(t)).length;
  const inScope = (t: Task) => (scope === "today" ? !!t.due && t.due <= today : scope === "upcoming" ? !!t.due : true);
  // where tasks are planned changes when blocks change, so re-read on any day edit
  const [dayEdits, setDayEdits] = useState(0);
  useEffect(() => db.subscribe((keys) => {
    if (keys.some((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))) setDayEdits((n) => n + 1);
  }), []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const scheduled = useMemo(() => scheduleIndex(), [api.tasks, dayEdits]);

  const matching = all.filter((t) => inScope(t) && filter.every((g) => t.tags.includes(g)));
  const open = matching.filter((t) => !t.done).sort(byDue);
  const done = matching.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));

  const toggleTag = (g: string) => setFilter((f) => (f.includes(g) ? f.filter((x) => x !== g) : [...f, g]));
  const pickScope = (s: Scope) => { setScope(s); setFilter([]); };

  // Sections: by pinned tag in "All", by day in Today/Upcoming.
  const sections: { key: string; head: ReactNode; tasks: Task[] }[] = [];
  if (scope === "all" && filter.length === 0 && pinned.length > 0) {
    const left = new Set(open);
    for (const g of pinned) {
      const ts = open.filter((t) => left.has(t) && t.tags.includes(g));
      ts.forEach((t) => left.delete(t));
      if (ts.length) sections.push({ key: g, head: <TagChip tag={g} />, tasks: ts });
    }
    if (left.size) sections.push({ key: "~rest", head: "Everything else", tasks: open.filter((t) => left.has(t)) });
  } else if (scope !== "all") {
    for (const t of open) {
      const k = t.due! < today ? "overdue" : t.due!;
      let s = sections.find((x) => x.key === k);
      if (!s) {
        const head = k === "overdue" ? "Overdue"
          : k === today ? "Today"
          : `${dueLabel(k).text}${dueLabel(k).tone === "soon" && k !== today ? " · " + parseDay(k).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""}`;
        s = { key: k, head, tasks: [] };
        sections.push(s);
      }
      s.tasks.push(t);
    }
  } else {
    sections.push({ key: "~all", head: null, tasks: open });
  }

  const where = (t: Task) => {
    const s = scheduled.get(t.id);
    if (!s?.length) return null;
    const last = s[s.length - 1];
    const label = parseDay(last.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    return (
      <button type="button" className="task-when" title="Show this day" onClick={() => onOpenDay(parseDay(last.day))}>
        ⏱ {label} · {last.title} {fmtTime(last.start)}{s.length > 1 ? ` (+${s.length - 1})` : ""}
      </button>
    );
  };

  const title = SCOPES.find((s) => s.id === scope)!.label;

  const tagItem = (g: string, isPinned: boolean) => (
    <li key={g} className={`rail-item tag${filter.includes(g) ? " on" : ""}`}>
      <button type="button" className="rail-main" aria-pressed={filter.includes(g)} onClick={() => toggleTag(g)}>
        <TagChip tag={g} />
        <span className="rail-count">{openCount((t) => t.tags.includes(g)) || ""}</span>
      </button>
      <span className="rail-actions">
        {isPinned && (
          <>
            <button type="button" aria-label={`Move #${g} up`} title="Move up" onClick={() => pins.move(g, -1)}>↑</button>
            <button type="button" aria-label={`Move #${g} down`} title="Move down" onClick={() => pins.move(g, 1)}>↓</button>
          </>
        )}
        <button type="button" className={`pin${isPinned ? " on" : ""}`} aria-pressed={isPinned}
          aria-label={isPinned ? `Unpin #${g}` : `Pin #${g}`} title={isPinned ? "Unpin" : "Pin"} onClick={() => pins.toggle(g)}>
          📌
        </button>
      </span>
    </li>
  );

  return (
    <div className="tasks-view">
      <nav className={`rail${railOpen ? " open" : ""}`} aria-label="Task lists">
        <ul className="rail-list">
          {SCOPES.map((s) => (
            <li key={s.id} className={`rail-item scope${scope === s.id && filter.length === 0 ? " on" : ""}`}>
              <button type="button" className="rail-main" aria-current={scope === s.id && filter.length === 0}
                onClick={() => pickScope(s.id)}>
                <span className="rail-icon" aria-hidden>{s.icon}</span>
                <span className="rail-label">{s.label}</span>
                <span className="rail-count">
                  {openCount((t) => (s.id === "today" ? !!t.due && t.due <= today : s.id === "upcoming" ? !!t.due : true)) || ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {pinned.length > 0 && (
          <>
            <div className="rail-head">Pinned</div>
            <ul className="rail-list">{pinned.map((g) => tagItem(g, true))}</ul>
          </>
        )}
        {others.length > 0 && (
          <>
            <div className="rail-head">Tags</div>
            <ul className="rail-list">{others.map((g) => tagItem(g, false))}</ul>
          </>
        )}
        {tags.length > 0 && (
          <button type="button" className="rail-more" aria-expanded={railOpen} onClick={() => setRailOpen(!railOpen)}>
            {railOpen ? "Done" : "📌 Pin tags"}
          </button>
        )}
      </nav>

      <section className="task-main-col">
        <header className="tasks-head">
          <h2>{title}</h2>
          {filter.map((g) => <TagChip key={g} tag={g} on onClick={() => toggleTag(g)} />)}
          {filter.length > 0 && <button type="button" className="btn ghost small" onClick={() => setFilter([])}>Clear</button>}
        </header>

        <AddTask filter={filter} defaultDue={scope === "today" ? today : undefined} onAdd={api.add} />

        <div className="task-list">
          {canDrag && open.length > 0 && <p className="hint drag-hint">Drag a task onto a block, or onto empty time to plan it.</p>}
          {open.length === 0 && (
            <p className="hint empty">
              {all.length === 0
                ? "No tasks yet. Add one above, or from inside a block. Tags like #work or #home sort them; pin a tag to give it its own section."
                : scope === "today" ? "Nothing due today. ✨" : "Nothing open here."}
            </p>
          )}
          {sections.map((s) => (
            <div key={s.key} className="task-section">
              {s.head && <div className={`section-head${s.key === "overdue" ? " overdue" : ""}`}>{s.head}<span>{s.tasks.length}</span></div>}
              {s.tasks.map((t) => <Row key={t.id} task={t} api={api} where={where(t)} draggable={canDrag} showDue={scope === "all" || s.key === "overdue"} />)}
            </div>
          ))}
          {done.length > 0 && (
            <>
              <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                {showDone ? "▾" : "▸"} Done ({done.length})
              </button>
              {showDone && done.map((t) => <Row key={t.id} task={t} api={api} where={where(t)} />)}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function AddTask({ filter, defaultDue, onAdd }: {
  filter: string[]; defaultDue?: string; onAdd: TaskApi["add"];
}) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [prio, setPrio] = useState<Priority | undefined>();
  const effectiveDue = due || defaultDue || "";
  const typed = parseTask(text).priority;
  const shownPrio = typed ?? prio;
  const ok = !!parseTask(text).title;
  return (
    <form className="task-add" onSubmit={(e) => {
      e.preventDefault();
      if (onAdd(text, filter, effectiveDue || undefined, prio)) { setText(""); setDue(""); setPrio(undefined); }
    }}>
      <input className="field" value={text} onChange={(e) => setText(e.target.value)} aria-label="New task"
        placeholder={filter.length ? `New task (gets ${filter.map((g) => "#" + g).join(" ")})` : "New task… #tags, !1 for high priority"} />
      <button type="button" className={`prio-pick${shownPrio ? ` p${shownPrio}` : ""}`}
        title={`Priority: ${shownPrio ? PRIORITY_LABEL[shownPrio] : "none"} (or type !1, !2, !3)`}
        aria-label={`Priority: ${shownPrio ? PRIORITY_LABEL[shownPrio] : "none"}`}
        onClick={() => setPrio((p) => (p === undefined ? 1 : p === 3 ? undefined : ((p + 1) as Priority)))}>
        {shownPrio ? `!${shownPrio}` : "⚑"}
      </button>
      <label className={`due-pick${effectiveDue ? " set" : ""}`} title="Due date">
        <span aria-hidden>{effectiveDue ? dueLabel(effectiveDue).text : "📅"}</span>
        <input type="date" value={effectiveDue} aria-label="Due date" onChange={(e) => setDue(e.target.value)} />
      </label>
      <button type="submit" className="btn primary" disabled={!ok}>Add</button>
    </form>
  );
}

function Row({ task, api, where, showDue = true, draggable }: {
  task: Task; api: TaskApi; where: ReactNode; showDue?: boolean; draggable?: boolean;
}) {
  const [edit, setEdit] = useState<{ text: string; due: string; priority?: Priority } | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const save = () => {
    if (!edit) return;
    const { title, tags, priority: typed } = parseTask(edit.text);
    if (title) {
      const next: Task = { ...task, title, tags };
      if (edit.due) next.due = edit.due; else delete next.due;
      const p = typed ?? edit.priority;
      if (p) next.priority = p; else delete next.priority;
      api.update(next);
    }
    setEdit(null);
  };
  // save when focus leaves the whole edit form (not when moving to its date field)
  const blur = (e: FocusEvent) => {
    if (!form.current?.contains(e.relatedTarget as Node)) save();
  };

  if (edit) {
    return (
      <form ref={form} className="task-edit" onBlur={blur}
        onSubmit={(e) => { e.preventDefault(); save(); }}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEdit(null))}>
        <input className="field" autoFocus value={edit.text} aria-label="Task and #tags"
          onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
        <div className="task-edit-row">
          <label className="due-field">
            <span>Due</span>
            <input type="date" value={edit.due} onChange={(e) => setEdit({ ...edit, due: e.target.value })} />
          </label>
          {edit.due && <button type="button" className="btn ghost small" onClick={() => setEdit({ ...edit, due: "" })}>No date</button>}
        </div>
        <div className="task-edit-row">
          <div className="prio-seg" role="radiogroup" aria-label="Priority">
            {([undefined, 1, 2, 3] as (Priority | undefined)[]).map((p) => (
              <button key={p ?? 0} type="button" role="radio" aria-checked={edit.priority === p}
                className={`${p ? `p${p}` : ""}${edit.priority === p ? " on" : ""}`}
                onClick={() => setEdit({ ...edit, priority: p })}>
                {p ? PRIORITY_LABEL[p] : "None"}
              </button>
            ))}
          </div>
          <span className="spacer" />
          <button type="button" className="btn ghost small danger" onClick={() => api.remove(task.id)}>Delete</button>
          <button type="submit" className="btn primary small">Save</button>
        </div>
      </form>
    );
  }

  return (
    <TaskRow task={task} onToggle={() => api.toggle(task.id)} draggable={draggable && !task.done}
      sub={(showDue && task.due && !task.done) || where ? <>{showDue && task.due && !task.done && <DueChip due={task.due} />}{where}</> : undefined}
      onTitleClick={() => setEdit({ text: taskText(task), due: task.due ?? "", priority: task.priority })} />
  );
}
