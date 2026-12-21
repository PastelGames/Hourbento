import { useEffect, useMemo, useRef, useState, type FocusEvent, type ReactNode } from "react";
import * as db from "./db";
import { dateKey, fmtTime } from "./store";
import {
  allTags, byDue, dueLabel, parseTask, scheduleIndex, taskText,
  PRIORITY_LABEL, repeatLabel, type PinApi, type Priority, type Repeat, type RepeatUnit, type Subtask, type Task, type TaskApi,
} from "./tasks";
import { newId } from "./store";
import { normalizeUrl, openUrl } from "./platform";
import { Check, TagChip, TaskRow } from "./TaskRow";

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
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const stopSelecting = () => { setSelecting(false); setPicked(new Set()); };
  const sel: SelectApi = {
    active: selecting,
    has: (id) => picked.has(id),
    toggle: (id) => {
      setSelecting(true);
      setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    },
  };
  useEffect(() => {
    if (!selecting) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && stopSelecting();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [selecting]);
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
          <span className="spacer" />
          {selecting ? (
            <>
              <button type="button" className="btn ghost small"
                onClick={() => setPicked(new Set([...open, ...(showDone ? done : [])].map((t) => t.id)))}>Select all</button>
              <button type="button" className="btn tonal small" onClick={stopSelecting}>Cancel</button>
            </>
          ) : (
            all.length > 0 && <button type="button" className="btn ghost small" title="Select several tasks (or Ctrl/Cmd-click a task)"
              onClick={() => setSelecting(true)}>Select</button>
          )}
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
              {s.tasks.map((t) => <Row key={t.id} task={t} api={api} sel={sel} where={where(t)} draggable={canDrag} showDue={scope === "all" || s.key === "overdue"} />)}
            </div>
          ))}
          {done.length > 0 && (
            <>
              <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                {showDone ? "▾" : "▸"} Done ({done.length})
              </button>
              {showDone && done.map((t) => <Row key={t.id} task={t} api={api} sel={sel} where={where(t)} />)}
            </>
          )}
        </div>
        {selecting && (
          <BulkBar api={api} ids={[...picked].filter((id) => api.tasks[id])} allTags={tags}
            onDone={stopSelecting} />
        )}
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

type Draft = {
  text: string; due: string; time: string; priority?: Priority; notes: string; url: string;
  repeat?: Repeat; custom: boolean; subs: Subtask[]; newSub: string;
};

export type SelectApi = { active: boolean; has: (id: string) => boolean; toggle: (id: string) => void };

function Row({ task, api, where, showDue = true, draggable, sel }: {
  task: Task; api: TaskApi; where: ReactNode; showDue?: boolean; draggable?: boolean; sel?: SelectApi;
}) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const [open, setOpen] = useState(false); // subtasks shown under the row
  const [quick, setQuick] = useState("");
  const form = useRef<HTMLFormElement>(null);

  const startEdit = () => setEdit({
    text: taskText(task), due: task.due ?? "", time: task.dueTime !== undefined ? toTime(task.dueTime) : "", priority: task.priority, notes: task.notes ?? "", url: task.url ?? "",
    repeat: task.repeat, custom: !!task.repeat && !REPEATS.some((x) => x.key === repeatKey(task.repeat)),
    subs: task.subtasks ?? [], newSub: "",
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
      const subs = [...edit.subs, ...(edit.newSub.trim() ? [{ id: newId(), title: edit.newSub, done: false }] : [])]
        .map((x) => ({ ...x, title: x.title.trim() })).filter((x) => x.title);
      if (subs.length) next.subtasks = subs; else delete next.subtasks;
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
        <div className="sub-edit" aria-label="Subtasks">
          {edit.subs.map((x, i) => (
            <div key={x.id} className="sub-row">
              <Check done={x.done} label={x.title || "Subtask"}
                onToggle={() => setEdit({ ...edit, subs: edit.subs.map((y, j) => (j === i ? { ...y, done: !y.done } : y)) })} />
              <input className="sub-input" value={x.title} aria-label="Subtask"
                onChange={(e) => setEdit({ ...edit, subs: edit.subs.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)) })} />
              <button type="button" className="task-x" aria-label={`Remove subtask ${x.title}`}
                onClick={() => setEdit({ ...edit, subs: edit.subs.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <input className="sub-input add" placeholder="+ Add a subtask" value={edit.newSub} aria-label="New subtask"
            onChange={(e) => setEdit({ ...edit, newSub: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // add it, don't save yet
              if (edit.newSub.trim()) setEdit({ ...edit, subs: [...edit.subs, { id: newId(), title: edit.newSub.trim(), done: false }], newSub: "" });
            }} />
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
                else {
                  const r = REPEATS.find((x) => x.key === k)?.r;
                  // keep "after I finish it" when switching between presets
                  setEdit({ ...edit, custom: false, repeat: r && edit.repeat?.from ? { ...r, from: edit.repeat.from } : r });
                }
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
        {edit.repeat && (
          <div className="task-edit-row">
            <div className="prio-seg" role="radiogroup" aria-label="Repeat from">
              {([["due", "On schedule"], ["done", "After I finish it"]] as const).map(([f, label]) => {
                const on = (edit.repeat!.from ?? "due") === f;
                return (
                  <button key={f} type="button" role="radio" aria-checked={on} className={on ? "on" : ""}
                    onClick={() => {
                      const r = { ...edit.repeat! };
                      if (f === "done") r.from = "done"; else delete r.from;
                      setEdit({ ...edit, repeat: r });
                    }}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {edit.repeat && (
          <p className="hint repeat-hint">
            {edit.repeat.from === "done"
              ? "The next one is due counting from the day you tick this off."
              : "The next one keeps to the schedule, counting from the due date."}
            {!edit.due && " Starts today."}
          </p>
        )}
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
  const subs = task.subtasks ?? [];
  if (subs.length) meta.unshift(
    <button key="subs" type="button" className={`sub-chip${open ? " open" : ""}${subs.every((x) => x.done) ? " all" : ""}`}
      aria-expanded={open} title={open ? "Hide subtasks" : "Show subtasks"} onClick={() => setOpen(!open)}>
      ☑ {subs.filter((x) => x.done).length}/{subs.length}
    </button>,
  );
  if (where) meta.push(<span key="where" style={{ display: "contents" }}>{where}</span>);

  const selecting = sel?.active;
  return (
    <>
      <TaskRow task={task} onToggle={() => api.toggle(task.id)} draggable={draggable && !task.done}
        desc={task.notes} sub={meta.length ? <>{meta}</> : undefined}
        select={selecting ? { on: sel!.has(task.id), onToggle: () => sel!.toggle(task.id) } : undefined}
        // ctrl/cmd-click starts selecting
        onTitleClick={(e) => (e && (e.ctrlKey || e.metaKey) && sel ? sel.toggle(task.id) : startEdit())} />
      {open && !selecting && (
        <div className="sub-list">
          {subs.map((x) => (
            <div key={x.id} className={`sub-row${x.done ? " done" : ""}`}>
              <Check done={x.done} label={x.title} onToggle={() => api.toggleSub(task.id, x.id)} />
              <span>{x.title}</span>
            </div>
          ))}
          <input className="sub-input add" placeholder="+ Add a subtask" value={quick} aria-label={`New subtask for ${task.title}`}
            onChange={(e) => setQuick(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && quick.trim()) { api.addSub(task.id, quick); setQuick(""); } }} />
        </div>
      )}
    </>
  );
}

const linkHost = (u: string) => {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "link"; }
};
/** Actions for the selected tasks. */
function BulkBar({ api, ids, allTags: tagList, onDone }: {
  api: TaskApi; ids: string[]; allTags: string[]; onDone: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tag, setTag] = useState("");
  const tasks = ids.map((id) => api.tasks[id]);
  const n = ids.length;
  const anyOpen = tasks.some((t) => !t.done);
  const anyDone = tasks.some((t) => t.done);
  const theirTags = [...new Set(tasks.flatMap((t) => t.tags))];
  const today = dateKey(new Date());
  const inDays = (d: number) => { const x = new Date(); x.setDate(x.getDate() + d); return dateKey(x); };

  const setDue = (due: string | null) => api.updateMany(ids, (t) => {
    const next = { ...t };
    if (due) next.due = due;
    else if (!t.repeat) { delete next.due; delete next.dueTime; } // repeating tasks keep a date
    return next;
  });
  const setPriority = (p?: Priority) => api.updateMany(ids, (t) => {
    const next = { ...t };
    if (p) next.priority = p; else delete next.priority;
    return next;
  });
  const addTag = (raw: string) => {
    const g = raw.replace(/^#/, "").trim().toLowerCase();
    if (!/^[\p{L}\p{N}_-]+$/u.test(g)) return;
    api.updateMany(ids, (t) => (t.tags.includes(g) ? null : { ...t, tags: [...t.tags, g] }));
    setTag("");
  };
  const removeTag = (g: string) => api.updateMany(ids, (t) => (t.tags.includes(g) ? { ...t, tags: t.tags.filter((x) => x !== g) } : null));

  return (
    <div className="bulk-bar" role="toolbar" aria-label="Selected tasks">
      <div className="bulk-count">{n === 0 ? "Tap tasks to select them" : `${n} selected`}</div>
      {n > 0 && (
        <div className="bulk-actions">
          {anyOpen && (
            <button type="button" className="btn primary small"
              onClick={() => { tasks.filter((t) => !t.done).forEach((t) => api.toggle(t.id)); onDone(); }}>✓ Complete</button>
          )}
          {anyDone && (
            <button type="button" className="btn ghost small"
              onClick={() => tasks.filter((t) => t.done).forEach((t) => api.toggle(t.id))}>Reopen</button>
          )}
          <select className="repeat-select" aria-label="Set due date" value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "pick") return;
              setDue(v === "none" ? null : v);
            }}>
            <option value="" disabled>📅 Due…</option>
            <option value={today}>Today</option>
            <option value={inDays(1)}>Tomorrow</option>
            <option value={inDays(7)}>In a week</option>
            <option value="none">No date</option>
          </select>
          <label className="due-pick small" title="Pick a due date">
            <span aria-hidden>📆</span>
            <input type="date" value="" aria-label="Pick a due date" onChange={(e) => e.target.value && setDue(e.target.value)} />
          </label>
          <select className="repeat-select" aria-label="Set priority" value=""
            onChange={(e) => setPriority(e.target.value === "0" ? undefined : (Number(e.target.value) as Priority))}>
            <option value="" disabled>⚑ Priority…</option>
            <option value="1">High</option>
            <option value="2">Medium</option>
            <option value="3">Low</option>
            <option value="0">None</option>
          </select>
          <form className="bulk-tag" onSubmit={(e) => { e.preventDefault(); addTag(tag); }}>
            <input className="sub-input" list="bulk-tags" placeholder="+ #tag" value={tag} aria-label="Add a tag"
              onChange={(e) => setTag(e.target.value)} />
            <datalist id="bulk-tags">{tagList.map((g) => <option key={g} value={g} />)}</datalist>
          </form>
          {theirTags.length > 0 && (
            <select className="repeat-select" aria-label="Remove a tag" value="" onChange={(e) => e.target.value && removeTag(e.target.value)}>
              <option value="" disabled>– Remove tag…</option>
              {theirTags.map((g) => <option key={g} value={g}>#{g}</option>)}
            </select>
          )}
          <button type="button" className="btn ghost small" onClick={() => { ids.forEach((id) => api.duplicate(id)); onDone(); }}>Duplicate</button>
          <button type="button" className={`btn small ${confirmDelete ? "danger-solid" : "ghost danger"}`}
            onClick={() => {
              if (!confirmDelete) { setConfirmDelete(true); return; }
              ids.forEach((id) => api.remove(id));
              onDone();
            }}
            onBlur={() => setConfirmDelete(false)}>
            {confirmDelete ? `Delete ${n}?` : "Delete"}
          </button>
        </div>
      )}
    </div>
  );
}