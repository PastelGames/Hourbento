import { useEffect, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react";
import * as db from "./db";
import { dateKey, fmtTime } from "./store";
import {
  allTags, byDue, dueLabel, parseTask, scheduleIndex, taskText,
  PRIORITY_LABEL, repeatLabel, type PinApi, type Priority, type Repeat, type RepeatUnit, type Task, type TaskApi,
} from "./tasks";
import { normalizeUrl, openUrl } from "./platform";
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

export function DueChip({ due, time }: { due: string; time?: number }) {
  const { text, tone } = dueLabel(due, new Date(), time);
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

const REPEATS: { key: string; label: string; r?: Repeat }[] = [
  { key: "", label: "Doesn't repeat" },
  { key: "1-day", label: "Daily", r: { every: 1, unit: "day" } },
  { key: "1-weekday", label: "Weekdays", r: { every: 1, unit: "weekday" } },
  { key: "1-week", label: "Weekly", r: { every: 1, unit: "week" } },
  { key: "2-week", label: "Every 2 weeks", r: { every: 2, unit: "week" } },
  { key: "1-month", label: "Monthly", r: { every: 1, unit: "month" } },
  { key: "1-year", label: "Yearly", r: { every: 1, unit: "year" } },
  { key: "custom", label: "Custom…" },
];
const repeatKey = (r?: Repeat) => (r ? `${r.every}-${r.unit}` : "");

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

type Draft = { text: string; due: string; time: string; priority?: Priority; notes: string; url: string; repeat?: Repeat; custom: boolean };

function Row({ task, api, where, showDue = true, draggable }: {
  task: Task; api: TaskApi; where: ReactNode; showDue?: boolean; draggable?: boolean;
}) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const startEdit = () => setEdit({
    text: taskText(task), due: task.due ?? "", time: task.dueTime !== undefined ? toTime(task.dueTime) : "", priority: task.priority, notes: task.notes ?? "", url: task.url ?? "",
    repeat: task.repeat, custom: !!task.repeat && !REPEATS.some((x) => x.key === repeatKey(task.repeat)),
  });

  const save = () => {
    if (!edit) return;
    const { title, tags, priority: typed } = parseTask(edit.text);
    if (title) {
      const next: Task = { ...task, title, tags };
      const p = typed ?? edit.priority;
      const notes = edit.notes.trim();
      const url = normalizeUrl(edit.url);
      // a repeat counts from the due date, so it needs one
      const due = edit.due || (edit.repeat ? dateKey(new Date()) : "");
      for (const [k, v] of [["due", due], ["priority", p], ["notes", notes], ["url", url], ["repeat", edit.repeat]] as const) {
        if (v) (next as Record<string, unknown>)[k] = v; else delete (next as Record<string, unknown>)[k];
      }
      if (due && edit.time) next.dueTime = fromTime(edit.time); else delete next.dueTime;
      api.update(next);
    }
    setEdit(null);
  };
  // save when focus leaves the whole edit form (not when moving between its fields)
  const blur = (e: FocusEvent) => {
    if (!form.current?.contains(e.relatedTarget as Node)) save();
  };

  if (edit) {
    const sel = edit.custom ? "custom" : repeatKey(edit.repeat);
    return (
      <form ref={form} className="task-edit" onBlur={blur} noValidate
        onSubmit={(e) => { e.preventDefault(); save(); }}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setEdit(null))}>
        <input className="field" autoFocus value={edit.text} aria-label="Task and #tags"
          onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
        <textarea className="field task-notes-input" rows={2} placeholder="Description" value={edit.notes}
          aria-label="Description" onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
        <div className="link-row">
          <span className="link-icon" aria-hidden>🔗</span>
          <input className="link-input" type="url" inputMode="url" placeholder="Add a link" value={edit.url}
            aria-label="Link" onChange={(e) => setEdit({ ...edit, url: e.target.value })} />
          {edit.url.trim() && (
            <button type="button" className="btn ghost small" onClick={() => openUrl(normalizeUrl(edit.url))}>Open</button>
          )}
        </div>
        <div className="task-edit-row">
          <label className="due-field">
            <span>Due</span>
            <input type="date" value={edit.due} onChange={(e) => setEdit({ ...edit, due: e.target.value })} />
          </label>
          <label className="due-field">
            <input type="time" step={300} value={edit.time} aria-label="Due time"
              onChange={(e) => setEdit({ ...edit, time: e.target.value, due: edit.due || (e.target.value ? dateKey(new Date()) : "") })} />
          </label>
          {edit.time && <button type="button" className="btn ghost small" onClick={() => setEdit({ ...edit, time: "" })}>No time</button>}
          {edit.due && !edit.time && !edit.repeat && <button type="button" className="btn ghost small" onClick={() => setEdit({ ...edit, due: "" })}>No date</button>}
          <label className="due-field">
            <span aria-hidden>🔁</span>
            <select className="repeat-select" value={sel} aria-label="Repeat"
              onChange={(e) => {
                const k = e.target.value;
                if (k === "custom") setEdit({ ...edit, custom: true, repeat: edit.repeat ?? { every: 3, unit: "day" } });
                else setEdit({ ...edit, custom: false, repeat: REPEATS.find((x) => x.key === k)?.r });
              }}>
              {REPEATS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            </select>
          </label>
          {edit.custom && edit.repeat && (
            <span className="due-field">
              every
              <input type="number" min={1} max={365} className="repeat-n" value={edit.repeat.every} aria-label="Repeat every"
                onChange={(e) => setEdit({ ...edit, repeat: { ...edit.repeat!, every: Math.max(1, Math.min(365, Number(e.target.value) || 1)) } })} />
              <select className="repeat-select" value={edit.repeat.unit} aria-label="Repeat unit"
                onChange={(e) => setEdit({ ...edit, repeat: { ...edit.repeat!, unit: e.target.value as RepeatUnit } })}>
                <option value="day">days</option>
                <option value="weekday">weekdays</option>
                <option value="week">weeks</option>
                <option value="month">months</option>
                <option value="year">years</option>
              </select>
            </span>
          )}
        </div>
        {edit.repeat && !edit.due && <p className="hint repeat-hint">Starts today. Ticking it off makes the next one.</p>}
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
          <button type="button" className="btn ghost small" title="Save, and add a copy of this task"
            onClick={() => { save(); api.duplicate(task.id); }}>Duplicate</button>
          <button type="submit" className="btn primary small">Save</button>
        </div>
      </form>
    );
  }

  const meta: ReactNode[] = [];
  if (showDue && task.due && !task.done) meta.push(<DueChip key="due" due={task.due} time={task.dueTime} />);
  else if (!showDue && task.dueTime !== undefined && !task.done) meta.push(<span key="time" className="due-chip soon">{fmtTime(task.dueTime)}</span>);
  if (task.repeat) meta.push(<span key="rep" className="repeat-chip" title="Repeats">🔁 {repeatLabel(task.repeat)}</span>);
  if (task.url) meta.push(
    <button key="url" type="button" className="task-link" title={task.url} aria-label={`Open link for ${task.title}`}
      onClick={() => openUrl(task.url!)}>🔗 {linkHost(task.url)}</button>,
  );
  if (where) meta.push(<span key="where" style={{ display: "contents" }}>{where}</span>);

  return (
    <TaskRow task={task} onToggle={() => api.toggle(task.id)} draggable={draggable && !task.done}
      desc={task.notes} sub={meta.length ? <>{meta}</> : undefined} onTitleClick={startEdit} />
  );
}

const linkHost = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "link"; }
};