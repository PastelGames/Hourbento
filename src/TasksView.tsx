import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type ReactNode } from "react";
import * as db from "./db";
import { dateKey, fmtTime, startOfWeek } from "./store";
import {
  contextFor, defaultValue, describe, fieldOf, FIELDS, matches, newRule, opOf, orderLabel, parseInterval, sorter, SORTS, thenOptions, UNITS, useTaskSort, wantsDone,
  type Field, type Filter, type FilterApi, type Order, type Rule, type SortBy, type ValueKind,
} from "./filters";
import {
  allTags, cleanTag, dueLabel, hasTag, inTag, parentTag, parseTask, scheduleIndex, searchTasks, splitPasted, tagColor, tagTree, taskText,
  draftSubs, newSub, tickSub, undraftSubs, PRIORITY_LABEL, repeatEndLabel, repeatLabel, UNIT_WORD, type TagPrefsApi, type Priority, type Repeat, type RepeatUnit, type SubDraft, type Subtask, type Task, type TaskApi,
} from "./tasks";
import { EndPicker, endOf } from "./RepeatPicker";
import { newId } from "./store";
import { ColorPicker } from "./ColorPicker";
import { usePalette } from "./palette";
import { canImportReminders, listTag } from "./appleReminders";
import { ImportRemindersSheet } from "./ImportRemindersSheet";
import { normalizeUrl, openUrl } from "./platform";
import { PlacePicker } from "./PlacePicker";
import { WITHIN, type TaskPlace } from "./places";
import { PlaceHint } from "./PlaceHint";
import { flip, SubChip, SubList } from "./SubList";
import { Check, TagChip, TaskRow } from "./TaskRow";

export type Scope = "all" | "today" | "upcoming";

type Props = {
  api: TaskApi;
  pins: TagPrefsApi;
  filters: FilterApi;
  onOpenDay: (d: Date) => void;
  /** Rows can be dragged onto the time blocks (side by side). */
  canDrag?: boolean;
  /** A task tapped on the plan: bring it into view. Cleared with onFocused. */
  focus?: string | null;
  onFocused?: () => void;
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
export function TasksView({ api, pins, filters, onOpenDay, canDrag, focus, onFocused }: Props) {
  const [scope, setScope] = useState<Scope>("all");
  const [filter, setFilter] = useState<string[]>([]);
  const [showDone, setShowDone] = useState(false);
  const palette = usePalette();
  const [coloring, setColoring] = useState<string | null>(null); // the tag whose colour is being picked
  const [railOpen, setRailOpen] = useState(false); // narrow layouts: the full tag list
  const [importing, setImporting] = useState(false);
  // search: across all tasks, whatever list or filter is open
  const [query, setQuery] = useState<string | null>(null);
  const searching = query !== null;
  const q = query?.trim() ?? "";
  const stopSearch = () => setQuery(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.closest("input, textarea, select, [contenteditable]") !== null);
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setQuery((v) => v ?? ""); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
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
  const scheduled = useMemo(() => scheduleIndex(api.tasks), [api.tasks, dayEdits]);

  // custom filters: the one being looked at, and the one being edited (live preview)
  const [activeId, setActiveId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Filter | null>(null);
  const saved = filters.list.find((f) => f.id === activeId) ?? null;
  const active = draft ?? saved;
  const ctx = contextFor(new Date(), startOfWeek(new Date()), (id) => !!scheduled.get(id)?.length);
  const leaveFilter = () => { setActiveId(null); setDraft(null); };
  const openFilter = (f: Filter) => { setDraft(null); setActiveId(f.id); setFilter([]); setRailOpen(false); };
  /** A new filter, starting from what's on screen. */
  const startFilter = () => {
    const rules: Rule[] = filter.map((g) => ({ ...newRule("tag"), value: g }));
    if (scope === "today") rules.push({ ...newRule("due"), op: "by-today" });
    if (scope === "upcoming") rules.push({ ...newRule("due"), op: "any" });
    if (!rules.length) rules.push(newRule("tag", tags));
    setDraft({ id: newId(), name: "", match: "all", rules, sort: "due" });
    setActiveId(null);
    setRailOpen(false);
  };
  const pinnedFilters = filters.list.filter((f) => f.pinned);
  const otherFilters = filters.list.filter((f) => !f.pinned);
  const filterCount = (f: Filter) => all.filter((t) => (wantsDone(f) || !t.done) && matches(t, f, ctx)).length;

  const matching = searching
    ? searchTasks(all, q)
    : active
    ? all.filter((t) => matches(t, active, ctx))
    : all.filter((t) => inScope(t) && filter.every((g) => hasTag(t, g)));
  const [listOrder, setListOrder] = useTaskSort();
  // a filter has its own sort, saved with it
  const order: Order = active ? { sort: active.sort, then: active.then } : listOrder;
  const open = matching.filter((t) => !t.done).sort(sorter(order.sort, order.then));
  // a filter for finished tasks shows them without opening "Done"
  const doneOpen = showDone || (!!active && wantsDone(active)) || (searching && !!q);
  const done = matching.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));

  const toggleTag = (g: string) => { leaveFilter(); stopSearch(); 
    // a tag and one inside it: the one just picked replaces the other
    setFilter((f) => (f.includes(g) ? f.filter((x) => x !== g) : [...f.filter((x) => !inTag(x, g) && !inTag(g, x)), g]));
  };
  const pickScope = (s: Scope) => { setScope(s); setFilter([]); leaveFilter(); stopSearch(); };

  // Show a task tapped on the plan: go to the full list, then scroll to it and flash it.
  const listRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (!focus) return;
    pickScope("all");
    setRailOpen(false);
    stopSelecting();
    if (api.tasks[focus]?.done) setShowDone(true);
    setTarget({ id: focus });
    onFocused?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  useEffect(() => {
    if (!target) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-task="${CSS.escape(target.id)}"]`);
    row?.scrollIntoView({ block: "center" });
    row?.animate([{ backgroundColor: "var(--accent-soft)" }, { backgroundColor: "var(--accent-soft)", offset: 0.6 }, {}], 1800);
  }, [target]);

  // Sections: by pinned filter and tag in "All" (a task goes in the first that fits), by day in Today/Upcoming.
  const sections: { key: string; head: ReactNode; tasks: Task[] }[] = [];
  if (searching) {
    sections.push({ key: "~all", head: null, tasks: open });
  } else if (!active && scope === "all" && filter.length === 0 && (pinned.length > 0 || pinnedFilters.length > 0)) {
    const left = new Set(open);
    for (const f of pinnedFilters) {
      const ts = open.filter((t) => left.has(t) && matches(t, f, ctx));
      ts.forEach((t) => left.delete(t));
      if (ts.length) sections.push({
        key: "f:" + f.id, tasks: ts,
        head: <button type="button" className="section-filter" title="Open this filter" onClick={() => openFilter(f)}>🔎 {f.name}</button>,
      });
    }
    for (const g of pinned) {
      const ts = open.filter((t) => left.has(t) && hasTag(t, g)
        && !pinned.some((p) => p !== g && inTag(p, g) && hasTag(t, p))); // a pinned subtag keeps its own
      ts.forEach((t) => left.delete(t));
      if (ts.length) sections.push({ key: g, head: <TagChip tag={g} />, tasks: ts });
    }
    if (left.size) sections.push({ key: "~rest", head: "Everything else", tasks: open.filter((t) => left.has(t)) });
  } else if (!active && scope !== "all") {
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
    // days stay in order however the tasks in them are sorted
    const at = (k: string) => (k === "overdue" ? "" : k);
    sections.sort((a, b) => (at(a.key) < at(b.key) ? -1 : 1));
  } else {
    sections.push({ key: "~all", head: null, tasks: open });
  }

  const where = (t: Task) => {
    const s = scheduled.get(t.id);
    if (!s?.length) return null;
    // on a repeating block: its next day, counted once. Otherwise the last block it's on.
    const next = s.find((x) => x.series && x.day >= today);
    const at = next ?? s[s.length - 1];
    const more = new Set(s.map((x) => x.series ?? `${x.day} ${x.start}`)).size - 1;
    const label = parseDay(at.day).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
    return (
      <button type="button" className="task-when" title="Show this day" onClick={() => onOpenDay(parseDay(at.day))}>
        ⏱ {label} · {at.title} {fmtTime(at.start)}{more > 0 ? ` (+${more})` : ""}
      </button>
    );
  };

  const title = searching ? "Search" : active ? active.name.trim() || "New filter" : SCOPES.find((s) => s.id === scope)!.label;
  // new tasks in a filter get its tags (and today, if it's about today), so they show up in it
  const addTags = active ? (active.match === "all" ? active.rules.filter((r) => r.field === "tag" && r.op === "has" && cleanTag(r.value ?? "")).map((r) => cleanTag(r.value!)) : []) : filter;
  const addDue = active
    ? active.match === "all" && active.rules.some((r) => r.field === "due" && (r.op === "today" || r.op === "by-today")) ? today : undefined
    : scope === "today" ? today : undefined;

  const tagItem = (g: string, isPinned: boolean, depth = 0) => (
    <Fragment key={g}>
    <li className={`rail-item tag${depth ? " sub" : ""}${filter.includes(g) ? " on" : ""}`}
      style={{ "--depth": depth } as CSSProperties}>
      <button type="button" className="rail-main" aria-pressed={filter.includes(g)} title={`#${g}`} onClick={() => toggleTag(g)}>
        <TagChip tag={g} />
        <span className="rail-count">{openCount((t) => hasTag(t, g)) || ""}</span>
      </button>
      <span className="rail-actions">
        {isPinned && (
          <>
            <button type="button" aria-label={`Move #${g} up`} title="Move up" onClick={() => pins.move(g, -1)}>↑</button>
            <button type="button" aria-label={`Move #${g} down`} title="Move down" onClick={() => pins.move(g, 1)}>↓</button>
          </>
        )}
        <button type="button" className="pick-color" aria-expanded={coloring === g} aria-label={`Colour of #${g}`} title="Colour"
          onClick={() => setColoring(coloring === g ? null : g)}>🎨</button>
        <button type="button" className={`pin${isPinned ? " on" : ""}`} aria-pressed={isPinned}
          aria-label={isPinned ? `Unpin #${g}` : `Pin #${g}`} title={isPinned ? "Unpin" : "Pin"} onClick={() => pins.toggle(g)}>
          📌
        </button>
      </span>
    </li>
    {coloring === g && (
      <li className="tag-color">
        <ColorPicker value={tagColor(g, pins.colors, palette.colors.length)} onChange={(c) => pins.setColor(g, c)} />
        <button type="button" className="btn ghost small" disabled={!Object.hasOwn(pins.colors, g)} onClick={() => pins.setColor(g)}>
          {parentTag(g) ? `Same as #${parentTag(g)}` : "Automatic"}
        </button>
      </li>
    )}
    </Fragment>
  );

  const filterItem = (f: Filter, i: number, n: number) => (
    <li key={f.id} className={`rail-item filter${activeId === f.id ? " on" : ""}`}>
      <button type="button" className="rail-main" aria-current={activeId === f.id} title={f.rules.map(describe).join(f.match === "any" ? " or " : ", ")}
        onClick={() => openFilter(f)}>
        <span className="rail-icon" aria-hidden>🔎</span>
        <span className="rail-label">{f.name}</span>
        <span className="rail-count">{filterCount(f) || ""}</span>
      </button>
      <span className="rail-actions">
        {i > 0 && <button type="button" aria-label={`Move ${f.name} up`} title="Move up" onClick={() => filters.move(f.id, -1)}>↑</button>}
        {i < n - 1 && <button type="button" aria-label={`Move ${f.name} down`} title="Move down" onClick={() => filters.move(f.id, 1)}>↓</button>}
        <button type="button" aria-label={`Edit ${f.name}`} title="Edit" onClick={() => { openFilter(f); setDraft(structuredClone(f)); }}>✎</button>
        <button type="button" className={`pin${f.pinned ? " on" : ""}`} aria-pressed={!!f.pinned}
          aria-label={f.pinned ? `Unpin ${f.name}` : `Pin ${f.name}`} title={f.pinned ? "Unpin" : "Pin"} onClick={() => filters.togglePin(f.id)}>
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
            <li key={s.id} className={`rail-item scope${!active && scope === s.id && filter.length === 0 ? " on" : ""}`}>
              <button type="button" className="rail-main" aria-current={!active && scope === s.id && filter.length === 0}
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
        {(pinnedFilters.length > 0 || pinned.length > 0) && (
          <>
            <div className="rail-head">Pinned</div>
            <ul className="rail-list">
              {pinnedFilters.map((f, i) => filterItem(f, i, pinnedFilters.length))}
              {pinned.map((g) => tagItem(g, true))}
            </ul>
          </>
        )}
        <div className="rail-head">Filters</div>
        <ul className="rail-list">
          {otherFilters.map((f, i) => filterItem(f, i, otherFilters.length))}
          <li className={`rail-item new-filter${draft && !saved ? " on" : ""}`}>
            <button type="button" className="rail-main" onClick={startFilter}>
              <span className="rail-icon" aria-hidden>＋</span>
              <span className="rail-label">New filter</span>
            </button>
          </li>
          {canImportReminders() && (
            <li className="rail-item new-filter">
              <button type="button" className="rail-main" onClick={() => { setImporting(true); setRailOpen(false); }}>
                <span className="rail-icon" aria-hidden>📥</span>
                <span className="rail-label">Import Reminders</span>
              </button>
            </li>
          )}
        </ul>
        {others.length > 0 && (
          <>
            <div className="rail-head">Tags</div>
            <ul className="rail-list">{tagTree(others).map(({ tag, depth }) => tagItem(tag, false, depth))}</ul>
          </>
        )}
        {tags.length > 0 && (
          <button type="button" className="rail-more" aria-expanded={railOpen} onClick={() => setRailOpen(!railOpen)}>
            {railOpen ? "Done" : "📌 Edit tags"}
          </button>
        )}
      </nav>

      <section className="task-main-col">
        <header className="tasks-head">
          <h2>{title}</h2>
          {active && !draft && !searching && (
            <span className="rule-chips">
              {active.rules.map((r, i) => (
                <span key={r.id} className="rule-chip">{i > 0 && active.match === "any" && <em>or </em>}{describe(r)}</span>
              ))}
            </span>
          )}
          {!searching && filter.map((g) => <TagChip key={g} tag={g} on onClick={() => toggleTag(g)} />)}
          {!searching && filter.length > 0 && <button type="button" className="btn ghost small" onClick={() => setFilter([])}>Clear</button>}
          <span className="spacer" />
          {!selecting && !draft && !searching && all.length > 0 && (
            <button type="button" className="btn ghost small search-btn" aria-label="Search tasks" title="Search tasks (/)"
              onClick={() => setQuery("")}>🔍</button>
          )}
          {!selecting && !draft && !searching && all.length > 0 && (
            <SortMenu order={order} onChange={(o) => (saved ? filters.put({ ...saved, ...o }) : setListOrder(o))} />
          )}
          {!selecting && !draft && !searching && (saved
            ? <>
                <button type="button" className={`btn ghost small pin-btn${saved.pinned ? " on" : ""}`} aria-pressed={!!saved.pinned}
                  title={saved.pinned ? "Unpin: take it out of Pinned and All tasks" : "Pin: keep it with your pinned tags, and give it a section in All tasks"}
                  onClick={() => filters.togglePin(saved.id)}>📌 {saved.pinned ? "Pinned" : "Pin"}</button>
                <button type="button" className="btn ghost small" onClick={() => setDraft(structuredClone(saved))}>Edit filter</button>
              </>
            : <button type="button" className="btn ghost small" title="Show tasks by any property, and save it" onClick={startFilter}>+ Filter</button>)}
          {selecting ? (
            <>
              <button type="button" className="btn ghost small"
                onClick={() => setPicked(new Set([...open, ...(doneOpen ? done : [])].map((t) => t.id)))}>Select all</button>
              <button type="button" className="btn tonal small" onClick={stopSelecting}>Cancel</button>
            </>
          ) : (
            all.length > 0 && <button type="button" className="btn ghost small" title="Select several tasks (or Ctrl/Cmd-click a task)"
              onClick={() => setSelecting(true)}>Select</button>
          )}
        </header>

        {draft ? (
          <FilterEditor draft={draft} onChange={setDraft} tags={tags} count={open.length + (wantsDone(draft) ? done.length : 0)}
            isNew={!filters.list.some((f) => f.id === draft.id)}
            onSave={() => { filters.put({ ...draft, name: draft.name.trim() || "Untitled filter" }); setActiveId(draft.id); setDraft(null); }}
            onCancel={() => setDraft(null)}
            onDelete={() => { filters.remove(draft.id); leaveFilter(); }} />
        ) : searching ? (
          <form className="task-search" role="search" onSubmit={(e) => e.preventDefault()}>
            <input className="field" type="search" autoFocus value={query ?? ""} aria-label="Search all tasks"
              placeholder="Search all tasks: words, #tags…" enterKeyHint="search" autoCapitalize="none"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); stopSearch(); } }} />
            <button type="button" className="btn tonal" onClick={stopSearch}>Done</button>
          </form>
        ) : (
          <AddTask key={active?.id ?? scope} filter={addTags} defaultDue={addDue} onAdd={api.add} />
        )}

        <div className="task-list" ref={listRef}>
          {canDrag && open.length > 0 && <p className="hint drag-hint">Drag a task onto the plan to set its time or make a block for it.</p>}
          {searching && (
            <p className="hint search-summary" aria-live="polite">
              {!q ? "Finds words in titles, descriptions, #tags, subtasks and links, across all your tasks."
                : matching.length === 0 ? `No tasks match “${q}”.`
                : `${matching.length} ${matching.length === 1 ? "task" : "tasks"}${done.length ? ` (${done.length} done)` : ""}`}
            </p>
          )}
          {open.length === 0 && !searching && (
            <p className="hint empty">
              {all.length === 0
                ? "No tasks yet. Add one above, or from inside a block. Tags like #work or #home sort them; pin a tag to give it its own section."
                : active ? (wantsDone(active) ? "No open tasks match. Finished ones are below." : "No tasks match this filter.")
                : scope === "today" ? "Nothing due today. ✨" : "Nothing open here."}
            </p>
          )}
          {sections.map((s) => (
            <div key={s.key} className="task-section">
              {s.head && <div className={`section-head${s.key === "overdue" ? " overdue" : ""}`}>{s.head}<span>{s.tasks.length}</span></div>}
              {s.tasks.map((t) => <Row key={t.id} task={t} api={api} sel={sel} reveal={target?.id === t.id ? target : undefined} where={where(t)} draggable={canDrag} showDue={!!active || scope === "all" || s.key === "overdue"} />)}
            </div>
          ))}
          {done.length > 0 && (
            <>
              <button type="button" className="done-toggle" aria-expanded={doneOpen} onClick={() => setShowDone(!doneOpen)}>
                {doneOpen ? "▾" : "▸"} Done ({done.length})
              </button>
              {doneOpen && done.map((t) => <Row key={t.id} task={t} api={api} sel={sel} reveal={target?.id === t.id ? target : undefined} where={where(t)} />)}
            </>
          )}
        </div>
        {selecting && (
          <BulkBar api={api} ids={[...picked].filter((id) => api.tasks[id])} allTags={tags}
            onDone={stopSelecting} />
        )}
      </section>
      {importing && <ImportRemindersSheet api={api} onClose={() => setImporting(false)} />}
    </div>
  );
}

function RuleValue({ kind, value, tags, onChange }: {
  kind?: ValueKind; value?: string; tags: string[]; onChange: (v: string) => void;
}) {
  switch (kind) {
    case "tag":
      return (
        <>
          <input className="field rule-value" list="filter-tags" value={value ? "#" + value : ""} placeholder="#tag" aria-label="Tag"
            onChange={(e) => onChange(e.target.value.replace(/^#+/, "").replace(/\s+/g, "").toLowerCase())} />
          <datalist id="filter-tags">{tags.map((g) => <option key={g} value={"#" + g} />)}</datalist>
        </>
      );
    case "date":
      return <input className="field rule-value" type="date" value={value ?? ""} aria-label="Date" onChange={(e) => onChange(e.target.value)} />;
    case "days":
      return (
        <span className="rule-days">
          <input className="field rule-value" type="number" min={1} max={999} value={value ?? ""} aria-label="Days"
            onChange={(e) => onChange(e.target.value)} />
          days
        </span>
      );
    case "priority":
      return (
        <select className="field rule-value" value={value ?? "1"} aria-label="Priority" onChange={(e) => onChange(e.target.value)}>
          {([1, 2, 3] as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
      );
    case "unit":
      return (
        <select className="field rule-value" value={value ?? "week"} aria-label="Repeat unit" onChange={(e) => onChange(e.target.value)}>
          {UNITS.map((u) => <option key={u} value={u}>{UNIT_WORD[u][0]}</option>)}
        </select>
      );
    case "interval": {
      const iv = parseInterval(value);
      return (
        <span className="rule-days">
          <input className="field rule-value" type="number" min={1} max={99} value={iv.every} aria-label="Repeat every"
            onChange={(e) => onChange(`${Math.max(1, Number(e.target.value) || 1)}-${iv.unit}`)} />
          <select className="field rule-value" value={iv.unit} aria-label="Repeat unit"
            onChange={(e) => onChange(`${iv.every}-${e.target.value}`)}>
            {UNITS.map((u) => <option key={u} value={u}>{UNIT_WORD[u][iv.every === 1 ? 0 : 1]}</option>)}
          </select>
        </span>
      );
    }
    case "text":
      return <input className="field rule-value" value={value ?? ""} placeholder="words…" aria-label="Text" onChange={(e) => onChange(e.target.value)} />;
    default:
      return null;
  }
}

/** "Sort by" and, where it makes a difference, "then by". */
function SortFields({ order, onChange }: { order: Order; onChange: (o: Order) => void }) {
  const then = thenOptions(order.sort);
  return (
    <>
      <label className="filter-sort">
        Sort by
        <select className="field" value={order.sort} onChange={(e) => onChange({ sort: e.target.value as SortBy, then: undefined })}>
          {SORTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </label>
      {then.length > 0 && (
        <label className="filter-sort">
          Then by
          <select className="field" value={order.then ?? ""} onChange={(e) => onChange({ sort: order.sort, then: (e.target.value || undefined) as SortBy | undefined })}>
            {then.map((x) => <option key={x.id ?? ""} value={x.id ?? ""}>{x.label}</option>)}
          </select>
        </label>
      )}
    </>
  );
}

/** The sort button above a list, and its popover. */
function SortMenu({ order, onChange }: { order: Order; onChange: (o: Order) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", esc); };
  }, [open]);
  const label = orderLabel(order);
  return (
    <div className="sort-pick" ref={root}>
      <button type="button" className={`btn small ${order.sort === "due" && !order.then ? "ghost" : "tonal"}`} aria-expanded={open}
        aria-label={`Sort: ${label}`} title={`Sorted by ${label}`} onClick={() => setOpen(!open)}>
        ↕<span className="sort-label"> {label}</span>
      </button>
      {open && <div className="sort-pop" role="group" aria-label="Sort"><SortFields order={order} onChange={onChange} /></div>}
    </div>
  );
}

function FilterEditor({ draft, onChange, tags, count, isNew, onSave, onCancel, onDelete }: {
  draft: Filter; onChange: (f: Filter) => void; tags: string[]; count: number; isNew: boolean;
  onSave: () => void; onCancel: () => void; onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const setRule = (id: string, patch: Partial<Rule>) =>
    onChange({ ...draft, rules: draft.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onCancel]);

  return (
    <form className="filter-edit" noValidate onSubmit={(e) => { e.preventDefault(); onSave(); }}>
      <input className="field filter-name" autoFocus={isNew} value={draft.name} aria-label="Filter name"
        placeholder="Name this filter, e.g. Work this week" onChange={(e) => onChange({ ...draft, name: e.target.value })} />
      <div className="filter-match">
        Show tasks that match
        <select className="field" value={draft.match} aria-label="Match"
          onChange={(e) => onChange({ ...draft, match: e.target.value as Filter["match"] })}>
          <option value="all">all</option>
          <option value="any">any</option>
        </select>
        of these:
      </div>
      <ul className="rule-list">
        {draft.rules.map((r) => {
          const op = opOf(r);
          return (
            <li key={r.id} className="rule-row">
              <select className="field" value={r.field} aria-label="Property"
                onChange={(e) => { const n = newRule(e.target.value as Field, tags); setRule(r.id, { field: n.field, op: n.op, value: n.value }); }}>
                {FIELDS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
              </select>
              <select className="field" value={op.id} aria-label="Condition"
                onChange={(e) => {
                  const o = fieldOf(r.field).ops.find((x) => x.id === e.target.value)!;
                  setRule(r.id, { op: o.id, value: o.value === op.value ? r.value : defaultValue(o.value, tags) });
                }}>
                {fieldOf(r.field).ops.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <RuleValue kind={op.value} value={r.value} tags={tags} onChange={(v) => setRule(r.id, { value: v })} />
              <button type="button" className="icon-btn small rule-remove" aria-label={`Remove “${describe(r)}”`} title="Remove"
                onClick={() => onChange({ ...draft, rules: draft.rules.filter((x) => x.id !== r.id) })}>×</button>
            </li>
          );
        })}
        {draft.rules.length === 0 && <li className="hint">No conditions: every task matches.</li>}
      </ul>
      <button type="button" className="btn ghost small rule-add"
        onClick={() => onChange({ ...draft, rules: [...draft.rules, newRule("tag", tags)] })}>+ Add condition</button>
      <div className="filter-foot">
        <SortFields order={draft} onChange={(o) => onChange({ ...draft, ...o })} />
        <span className="filter-count">{count} {count === 1 ? "task matches" : "tasks match"}</span>
        <span className="spacer" />
        {!isNew && (confirm
          ? <button type="button" className="btn danger-solid small" onClick={onDelete}>Delete filter?</button>
          : <button type="button" className="btn ghost small danger" onClick={() => setConfirm(true)}>Delete</button>)}
        <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn primary small">{isNew ? "Save filter" : "Save"}</button>
      </div>
    </form>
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
  // pasting several lines (copied from a screenshot with Live Text, a recipe, an email…) adds one task each
  const [pasted, setPasted] = useState<string[] | null>(null);
  const [listName, setListName] = useState("");
  const listTagName = listName.split("/").map(listTag).filter(Boolean).join("/");
  const addPasted = () => {
    if (!pasted) return;
    const extra = listTagName ? [...filter, listTagName] : filter;
    // newest first in the list, so give the first line the latest time: they show in pasted order
    const base = Date.now();
    pasted.forEach((line, i) => onAdd(line, extra, effectiveDue || undefined, prio, base + pasted.length - i));
    setPasted(null); setListName(""); setDue(""); setPrio(undefined);
  };
  return (
    <>
    <form className="task-add" onSubmit={(e) => {
      e.preventDefault();
      if (onAdd(text, filter, effectiveDue || undefined, prio)) { setText(""); setDue(""); setPrio(undefined); }
    }}>
      <input className="field" value={text} onChange={(e) => setText(e.target.value)} aria-label="New task"
        onPaste={(e) => {
          const lines = splitPasted(e.clipboardData.getData("text"));
          if (lines.length < 2) return; // one line: paste into the field as usual
          e.preventDefault();
          setPasted(lines);
        }}
        placeholder={filter.length ? `New task (gets ${filter.map((g) => "#" + g).join(" ")})` : "New task… #tags, !1 for high priority"} />
      <button type="button" className={`prio-pick${shownPrio ? ` p${shownPrio}` : ""}`}
        title={`Priority: ${shownPrio ? PRIORITY_LABEL[shownPrio] : "none"} (or type !1, !2, !3)`}
        aria-label={`Priority: ${shownPrio ? PRIORITY_LABEL[shownPrio] : "none"}`}
        onClick={() => setPrio(nextPrio)}>
        {shownPrio ? `!${shownPrio}` : "⚑"}
      </button>
      <label className={`due-pick${effectiveDue ? " set" : ""}`} title="Due date">
        <span aria-hidden>{effectiveDue ? dueLabel(effectiveDue).text : "📅"}</span>
        <input type="date" value={effectiveDue} aria-label="Due date" onChange={(e) => setDue(e.target.value)} />
      </label>
      <button type="submit" className="btn primary" disabled={!ok}>Add</button>
    </form>
    {pasted && (
      <div className="paste-preview" role="dialog" aria-label={`Add ${pasted.length} tasks`}>
        <div className="paste-head">
          <strong>Add {pasted.length} tasks</strong>
          <label className="paste-tag">
            <span aria-hidden>#</span>
            <input className="field" value={listName} placeholder="list name (optional)" aria-label="Tag them with"
              autoCapitalize="none" onChange={(e) => setListName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPasted(); } }} />
          </label>
        </div>
        <ol className="paste-lines">
          {pasted.slice(0, 6).map((l, i) => <li key={i}>{l}</li>)}
          {pasted.length > 6 && <li className="paste-more">and {pasted.length - 6} more</li>}
        </ol>
        <p className="hint">
          {[listTagName && `Tagged #${listTagName}`, filter.length > 0 && `with ${filter.map((g) => "#" + g).join(" ")}`,
            effectiveDue && `due ${dueLabel(effectiveDue).text.toLowerCase()}`, prio && `${PRIORITY_LABEL[prio].toLowerCase()} priority`]
            .filter(Boolean).join(", ") || "One task per line, in this order."}
        </p>
        <div className="row actions">
          <span className="spacer" />
          <button type="button" className="btn ghost small" onClick={() => setPasted(null)}>Cancel</button>
          <button type="button" className="btn primary small" onClick={addPasted}>Add {pasted.length} tasks</button>
        </div>
      </div>
    )}
    </>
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
  text: string; due: string; time: string; priority?: Priority; notes: string; url: string; place?: TaskPlace;
  repeat?: Repeat; custom: boolean; subs: SubEditing;
};

/** `adding`: what's typed in each section's add box, by section id ("" = no section). */
type SubEditing = SubDraft & { adding: Record<string, string> };

/** Tapping a flag: none, high, medium, low, none. */
const nextPrio = (p?: Priority) => (p === undefined ? 1 : p === 3 ? undefined : ((p + 1) as Priority));

/** Turn what's typed in a section's add box into a subtask. */
function addTyped(d: SubEditing, section: string): SubEditing {
  const x = newSub(d.adding[section] ?? "", section);
  if (!x) return d;
  return { ...d, subs: [...d.subs, x], adding: { ...d.adding, [section]: "" } };
}

/** The subtasks part of the edit form: rename, move between sections, add, remove. */
function SubEdit({ value: d, onChange, closed: closedNames }: {
  value: SubEditing; onChange: (d: SubEditing) => void;
  /** Names of the sections collapsed in the list: they start collapsed here too. */
  closed: ReadonlySet<string>;
}) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set(d.sections.filter((s) => closedNames.has(s.name)).map((s) => s.id)));
  const [newSection, setNewSection] = useState("");
  const [fresh, setFresh] = useState(""); // section just added: type its first subtask
  const change = (id: string, c: Partial<Subtask>) => onChange({ ...d, subs: d.subs.map((y) => (y.id === id ? { ...y, ...c } : y)) });
  const removeSection = (id: string) => onChange({
    ...d, sections: d.sections.filter((s) => s.id !== id),
    subs: d.subs.map((y) => (y.section === id ? { ...y, section: undefined } : y)),
  });
  const addSection = () => {
    const name = newSection.trim();
    if (!name) return;
    const id = newId();
    onChange({ ...d, sections: [...d.sections, { id, name }] });
    setFresh(id);
    setNewSection("");
  };
  return (
    <div className="sub-edit" role="group" aria-label="Subtasks">
      {[{ id: "", name: "" }, ...d.sections].map((s) => (
        <div key={s.id} className="sub-group">
          {s.id && (
            <div className="sub-row">
              <button type="button" className="sub-fold" aria-expanded={!closed.has(s.id)}
                aria-label={`${closed.has(s.id) ? "Show" : "Hide"} subtasks in ${s.name || "Untitled"}`}
                onClick={() => setClosed((c) => flip(c, s.id))}>
                <span className="sub-caret" aria-hidden />
              </button>
              <input className="sub-input sub-head" value={s.name} aria-label="Section name"
                onChange={(e) => onChange({ ...d, sections: d.sections.map((y) => (y.id === s.id ? { ...y, name: e.target.value } : y)) })} />
              <button type="button" className="task-x" aria-label={`Remove section ${s.name}`} title="Remove section (keeps its subtasks)"
                onClick={() => removeSection(s.id)}>✕</button>
            </div>
          )}
          {!closed.has(s.id) && d.subs.filter((x) => (x.section ?? "") === s.id).map((x) => (
            <div key={x.id} className="sub-row">
              <Check done={x.done} priority={x.priority} label={x.title || "Subtask"} onToggle={() => onChange({ ...d, subs: d.subs.map((y) => (y.id === x.id ? tickSub(y) : y)) })} />
              <input className="sub-input" value={x.title} aria-label="Subtask" onChange={(e) => change(x.id, { title: e.target.value })} />
              <button type="button" className={`prio-pick sub-prio${x.priority ? ` p${x.priority}` : ""}`}
                title={`Priority: ${x.priority ? PRIORITY_LABEL[x.priority] : "none"}`}
                aria-label={`Priority of ${x.title || "subtask"}: ${x.priority ? PRIORITY_LABEL[x.priority] : "none"}`}
                onClick={() => change(x.id, { priority: nextPrio(x.priority) })}>
                {x.priority ? `!${x.priority}` : "⚑"}
              </button>
              {d.sections.length > 0 && (
                <select className="sub-move" value={s.id} aria-label={`Section for ${x.title || "subtask"}`} title="Move to a section"
                  onChange={(e) => change(x.id, { section: e.target.value || undefined })}>
                  <option value="">No section</option>
                  {d.sections.map((o) => <option key={o.id} value={o.id}>{o.name || "Untitled"}</option>)}
                </select>
              )}
              <button type="button" className="task-x" aria-label={`Remove subtask ${x.title}`}
                onClick={() => onChange({ ...d, subs: d.subs.filter((y) => y.id !== x.id) })}>✕</button>
            </div>
          ))}
          {!closed.has(s.id) && <input className="sub-input add" placeholder="+ Add a subtask" value={d.adding[s.id] ?? ""} autoFocus={!!s.id && s.id === fresh}
            aria-label={s.name ? `New subtask in ${s.name}` : "New subtask"}
            onChange={(e) => onChange({ ...d, adding: { ...d.adding, [s.id]: e.target.value } })}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault(); // add it, don't save yet
              onChange(addTyped(d, s.id));
            }} />}
        </div>
      ))}
      <input className="sub-input add" placeholder="+ Add a section" value={newSection} aria-label="New section"
        onChange={(e) => setNewSection(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          addSection();
        }} />
    </div>
  );
}

export type SelectApi = { active: boolean; has: (id: string) => boolean; toggle: (id: string) => void };

function Row({ task, api, where, showDue = true, draggable, sel, reveal }: {
  task: Task; api: TaskApi; where: ReactNode; showDue?: boolean; draggable?: boolean; sel?: SelectApi;
  /** Set (to a new object each time) when the task was opened from the plan: show its subtasks. */
  reveal?: object;
}) {
  const [edit, setEdit] = useState<Draft | null>(null);
  const [open, setOpen] = useState(false); // subtasks shown under the row
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set()); // collapsed sections, by name
  useEffect(() => { if (reveal && task.subtasks?.length) setOpen(true); }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps
  const form = useRef<HTMLFormElement>(null);

  const startEdit = () => setEdit({
    text: taskText(task), due: task.due ?? "", time: task.dueTime !== undefined ? toTime(task.dueTime) : "", priority: task.priority, notes: task.notes ?? "", url: task.url ?? "", place: task.place,
    repeat: task.repeat, custom: !!task.repeat && !REPEATS.some((x) => x.key === repeatKey(task.repeat)),
    subs: { ...draftSubs(task.subtasks ?? []), adding: {} },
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
      for (const [k, v] of [["due", due], ["priority", p], ["notes", notes], ["url", url], ["repeat", edit.repeat],
        ["place", edit.place?.name.trim() ? { ...edit.place, name: edit.place.name.trim() } : undefined]] as const) {
        if (v) (next as Record<string, unknown>)[k] = v; else delete (next as Record<string, unknown>)[k];
      }
      if (due && edit.time) next.dueTime = fromTime(edit.time); else delete next.dueTime;
      // keep anything still typed in an add box
      const subs = undraftSubs(["", ...edit.subs.sections.map((x) => x.id)].reduce(addTyped, edit.subs));
      if (subs.length) next.subtasks = subs; else delete next.subtasks;
      api.update(next);
    }
    setEdit(null);
  };
  // Save when you leave the edit form: a press outside it, or focus moving to
  // something outside it (Tab). Not on focus just going away: iOS does that when
  // you tap a button in the form (Delete, a priority) or put the keyboard away.
  const saveRef = useRef(save);
  saveRef.current = save;
  const editing = !!edit;
  useEffect(() => {
    if (!editing) return;
    const down = (e: PointerEvent) => {
      if (!form.current?.contains(e.target as Node)) saveRef.current();
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [editing]);
  const blur = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && !form.current?.contains(to)) save();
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
        <PlacePicker value={edit.place} placeholder="Remind me at a place"
          onChange={(p) => setEdit((e) => e && { ...e, place: p && { ...p, on: e.place?.on ?? "arrive", ...(e.place?.within ? { within: e.place.within } : {}) } })} />
        {edit.place && (
          <div className="task-edit-row">
            <div className="prio-seg" role="radiogroup" aria-label="Remind when">
              {([["arrive", "When I arrive"], ["leave", "When I leave"]] as const).map(([on, label]) => (
                <button key={on} type="button" role="radio" aria-checked={edit.place!.on === on} className={edit.place!.on === on ? "on" : ""}
                  onClick={() => setEdit({ ...edit, place: { ...edit.place!, on } })}>{label}</button>
              ))}
            </div>
            <label className="due-field">
              <select className="repeat-select" aria-label="How near" value={edit.place.within ?? WITHIN}
                onChange={(e) => setEdit({ ...edit, place: { ...edit.place!, within: Number(e.target.value) } })}>
                {[[100, "within 100 m"], [150, "within 150 m"], [300, "within 300 m"], [1000, "within 1 km"], [5000, "within 5 km"]].map(([m, l]) => <option key={m} value={m}>{l}</option>)}
              </select>
            </label>
          </div>
        )}
        {edit.place && <PlaceHint place={edit.place} />}
        <SubEdit value={edit.subs} onChange={(subs) => setEdit({ ...edit, subs })} closed={closed} />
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
                  // keep "after I finish it" and the end when switching between presets
                  setEdit({ ...edit, custom: false, repeat: r && { ...r, ...(edit.repeat?.from ? { from: edit.repeat.from } : {}), ...endOf(edit.repeat) } });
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
          <div className="task-edit-row">
            <div className="due-field repeat-ends">
              <EndPicker from={edit.due || dateKey(new Date())} value={edit.repeat} field="repeat-select" number="repeat-n"
                onChange={(end) => {
                  const { until: _u, count: _c, ...rest } = edit.repeat!;
                  setEdit({ ...edit, repeat: { ...rest, ...end } });
                }} />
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
  if (task.repeat) meta.push(<span key="rep" className="repeat-chip" title="Repeats">🔁 {[repeatLabel(task.repeat), !task.done && repeatEndLabel(task.repeat)].filter(Boolean).join(", ")}</span>);
  if (task.url) meta.push(
    <button key="url" type="button" className="task-link" title={task.url} aria-label={`Open link for ${task.title}`}
      onClick={() => openUrl(task.url!)}>🔗 {linkHost(task.url)}</button>,
  );
  if (task.place) meta.push(
    <span key="place" className="repeat-chip" title={task.place.address}>📍 {task.place.on === "arrive" ? "Arriving at" : "Leaving"} {task.place.name}</span>,
  );
  const subs = task.subtasks ?? [];
  if (subs.length) meta.unshift(<SubChip key="subs" task={task} open={open} onClick={() => setOpen(!open)} />);
  if (where) meta.push(<span key="where" style={{ display: "contents" }}>{where}</span>);

  const selecting = sel?.active;
  return (
    <>
      <TaskRow task={task} onToggle={() => api.toggle(task.id)} draggable={draggable && !task.done}
        desc={task.notes} sub={meta.length ? <>{meta}</> : undefined}
        select={selecting ? { on: sel!.has(task.id), onToggle: () => sel!.toggle(task.id) } : undefined}
        // ctrl/cmd-click starts selecting
        onTitleClick={(e) => (e && (e.ctrlKey || e.metaKey) && sel ? sel.toggle(task.id) : startEdit())} />
      {open && !selecting && <SubList task={task} api={api} closed={closed} onFlip={(x) => setClosed((c) => flip(c, x))} />}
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
    const g = cleanTag(raw.trim().replace(/^#/, ""));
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