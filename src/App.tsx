import { useCallback, useEffect, useMemo, useState } from "react";
import { DEFAULT_BOUNDS, insertBlock, type Block, type Mode } from "./engine";
import { Editor } from "./Editor";
import { addDays, dateKey, newId, startOfWeek, useBlockStore, useMode, usePanes, useView, useWide, type Panes } from "./store";
import { Timeline, timedFor, type Day, type DayEvent } from "./Timeline";
import { useCalendars, useRangeEvents } from "./calendar";
import { Calendars } from "./Calendars";
import { EventSheet } from "./EventSheet";
import { PaletteContext, usePalettes } from "./palette";
import { Palettes } from "./Palettes";
import { captureWeek, tplKey } from "./template";
import { useSeries } from "./useSeries";
import { isWeekSeries } from "./series";
import type { RepeatInfo } from "./Editor";
import { WeekTemplate, weekOf } from "./WeekTemplate";
import { useAccount } from "./cloud";
import { Account, statusText } from "./Account";
import { usePinnedTags, useTasks } from "./tasks";
import { TasksView } from "./TasksView";
import { useSavedFilters } from "./filters";
import { unlinked } from "./series";
import { useReminderPrefs, useReminders } from "./notify";
import { Reminders } from "./ReminderSheet";
import { NEXT, THEME_ICON, THEME_LABEL, useTheme } from "./theme";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "push", label: "Push", hint: "Neighbours slide out of the way" },
  { id: "shrink", label: "Shrink", hint: "Neighbours get shorter (hold Shift while dragging)" },
  { id: "free", label: "Free", hint: "Blocks can overlap (hold Alt while dragging)" },
];

export default function App() {
  const [date, setDate] = useState(() => new Date());
  const [view, setView] = useView();
  // Editing the default week: the week view, showing the template days.
  const [editingTpl, setEditingTpl] = useState(false);
  const [showTpl, setShowTpl] = useState(false);
  const closeTpl = useCallback(() => setShowTpl(false), []);
  const week = view === "week" || editingTpl;
  const [mode, setMode] = useMode();
  const store = useBlockStore();

  const todayKey = dateKey(new Date());
  const first = editingTpl ? startOfWeek(new Date()) : week ? startOfWeek(date) : date;
  const count = week ? 7 : 1;

  const cals = useCalendars();
  const events = useRangeEvents(cals.sources, cals.feeds, first, count);
  const days: Day[] = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const d = addDays(first, i);
        const key = editingTpl ? tplKey(d.getDay()) : dateKey(d);
        return { date: d, key, blocks: store.get(key), events: editingTpl ? [] : events[i] };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dateKey(first), count, store.get, events, editingTpl],
  );

  const [open, setOpen] = useState<{ key: string; id: string } | null>(null);
  const openBlock = open && store.get(open.key).find((b) => b.id === open.id);
  const close = useCallback(() => setOpen(null), []);

  const [showCals, setShowCals] = useState(false);
  const [openEvent, setOpenEvent] = useState<DayEvent | null>(null);
  const closeCals = useCallback(() => setShowCals(false), []);
  const closeEvent = useCallback(() => setOpenEvent(null), []);

  const account = useAccount();
  // repeating blocks only fill days once this device is up to date
  const [syncedOnce, setSyncedOnce] = useState(false);
  useEffect(() => { if (account.status.state === "synced") setSyncedOnce(true); }, [account.status.state]);
  const canFill = account.ready && (!account.email || syncedOnce);
  const series = useSeries(store.setDays, canFill && !editingTpl, dateKey(addDays(first, count - 1)));
  const [showAccount, setShowAccount] = useState(false);
  const closeAccount = useCallback(() => setShowAccount(false), []);

  const tasks = useTasks();
  const pins = usePinnedTags();
  const savedFilters = useSavedFilters();
  const [panesPref, setPanes] = usePanes();
  const canSplit = useWide(960);
  // side by side needs room; on a narrow window "both" shows the time blocks
  const panes: Panes = editingTpl ? "plan" : panesPref === "both" && !canSplit ? "plan" : panesPref;
  const showPlan = panes !== "tasks";
  const showTaskPane = panes !== "plan";

  const palettes = usePalettes();
  const [showPalettes, setShowPalettes] = useState(false);
  const closePalettes = useCallback(() => setShowPalettes(false), []);

  // reminders: today's and tomorrow's events, whatever is on screen
  const [theme, setTheme] = useTheme();
  const [remindPrefs, setRemindPrefs] = useReminderPrefs();
  const [showRemind, setShowRemind] = useState(false);
  const closeRemind = useCallback(() => setShowRemind(false), []);
  const soonEvents = useRangeEvents(cals.sources, cals.feeds, new Date(new Date().setHours(0, 0, 0, 0)), 2);
  const flatSoon = useMemo(() => soonEvents.flat(), [soonEvents]);
  const taskList = useMemo(() => Object.values(tasks.tasks), [tasks.tasks]);
  const upcomingReminders = useReminders(remindPrefs, taskList, flatSoon);

  /** How the open block repeats, for the editor. */
  const repeatInfo = (sid?: string): RepeatInfo => {
    if (!sid) return { kind: "none" };
    if (isWeekSeries(sid) && findTpl(sid)) return { kind: "week" };
    const s = series.state?.list.find((x) => x.id === sid);
    return s ? { kind: "series", rule: s.rule, from: s.from } : { kind: "none" };
  };
  const findTpl = (sid: string) => {
    for (let d = 0; d < 7; d++) {
      const block = store.get(tplKey(d)).find((b) => `w${b.id}` === sid);
      if (block) return { key: tplKey(d), block };
    }
    return null;
  };

  const go = (n: number) => setDate(addDays(date, n * (week ? 7 : 1)));
  const inView = days.some((d) => d.key === todayKey);

  /** Save the open block as edited, put a copy right after it, and open the copy.
   *  Always pushes: a copy shouldn't squash the plans after it. */
  const duplicate = (b: Block) => {
    if (!open) return;
    const len = b.end - b.start;
    // after it if it fits before midnight, otherwise just before it
    const start = b.end + len <= 24 * 60 ? b.end : Math.max(0, b.start - len);
    const copy: Block = { ...unlinked(b), id: newId(), start, end: start + len };
    const day = days.find((d) => d.key === open.key);
    const others = store.get(open.key).map((x) => (x.id === b.id ? b : x));
    store.setDays({ [open.key]: insertBlock(others, copy, "push", DEFAULT_BOUNDS, day ? timedFor(day) : []) });
    setOpen({ key: open.key, id: copy.id });
  };

  const addNow = () => {
    // into today if it's on screen, otherwise the selected day
    const target = inView ? new Date() : date;
    const key = editingTpl ? tplKey(date.getDay()) : dateKey(target);
    const now = new Date();
    const start = key === todayKey ? Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15) : 9 * 60;
    const b: Block = { id: newId(), title: "", start, end: Math.min(24 * 60, start + 60), color: "0" };
    store.setDays({ [key]: [...store.get(key), b] });
    setOpen({ key, id: b.id });
  };

  // the week the template sheet applies to: the one on screen (or around the selected day)
  const tplDates = weekOf(startOfWeek(date));

  const openTasks = Object.values(tasks.tasks).filter((t) => !t.done);
  const dueToday = openTasks.filter((t) => t.due && t.due <= todayKey).length;
  const title = panes === "tasks"
    ? { main: "Tasks", sub: `${openTasks.length} open${dueToday ? ` · ${dueToday} due today` : ""}` }
    : editingTpl
    ? { main: "Default week", sub: "Your usual week, ready to drop into any week" }
    : week
    ? weekTitle(first, addDays(first, 6))
    : { main: date.toLocaleDateString(undefined, { weekday: "long" }),
        sub: date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) };

  return (
    <PaletteContext.Provider value={palettes.active}>
    <div className={`app${week || panes === "both" ? " wide" : ""}${editingTpl ? " tpl-mode" : ""} panes-${panes}`}>
      <header className="bar">
        <div className="brand">
          <span className="logo">🌸</span>
          <div>
            <div className="date-main">{title.main}</div>
            <div className="date-sub">{title.sub}</div>
          </div>
        </div>
        <nav className="day-nav">
          {editingTpl ? (
            <button className="chip on" onClick={() => { setEditingTpl(false); setShowTpl(true); }}>Done editing</button>
          ) : (<>
          {showPlan && <>
          <button className="icon-btn" aria-label={week ? "Previous week" : "Previous day"} onClick={() => go(-1)}>‹</button>
          <button className={`chip${inView ? " on" : ""}`} onClick={() => setDate(new Date())}>Today</button>
          <button className="icon-btn" aria-label={week ? "Next week" : "Next day"} onClick={() => go(1)}>›</button>
          <button className="icon-btn" aria-label="Calendars" title="Calendars" onClick={() => setShowCals(true)}>📅</button>
          <button className="icon-btn" aria-label="Default week" title="Default week" onClick={() => setShowTpl(true)}>📋</button>
          </>}
          <button className="icon-btn" aria-label="Colour palettes" title="Colour palettes" onClick={() => setShowPalettes(true)}>🎨</button>
          <button className="icon-btn theme-btn" aria-label={`Appearance: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[NEXT[theme]]}`}
            title={`${THEME_LABEL[theme]} (tap for ${THEME_LABEL[NEXT[theme]].toLowerCase()})`} onClick={() => setTheme(NEXT[theme])}>
            {THEME_ICON[theme]}
          </button>
          <button className={`icon-btn remind-btn${remindPrefs.on ? " on" : ""}`} aria-label={`Reminders ${remindPrefs.on ? "on" : "off"}`}
            title={remindPrefs.on ? "Reminders on" : "Reminders"} onClick={() => setShowRemind(true)}>
            {remindPrefs.on ? "🔔" : "🔕"}
          </button>
          {account.configured && (
            <button className="icon-btn sync-btn" aria-label={`Sync: ${statusText(account.status)}`}
              title={account.email ? statusText(account.status) : "Sign in to sync"} onClick={() => setShowAccount(true)}>
              ☁️<span className={`sync-dot s-${account.status.state}`} />
            </button>
          )}
          </>)}
        </nav>
        {!editingTpl && <div className="seg pane-seg" role="radiogroup" aria-label="Show">
          {([["plan", "Plan"], ["tasks", "Tasks"], ...(canSplit ? [["both", "Both"]] : [])] as [Panes, string][]).map(([p, label]) => (
            <button key={p} role="radio" aria-checked={panes === p} className={panes === p ? "on" : ""}
              title={p === "both" ? "Time blocks and tasks side by side" : undefined} onClick={() => setPanes(p)}>
              {label}
            </button>
          ))}
        </div>}
        {!editingTpl && showPlan && <div className="seg view-seg" role="radiogroup" aria-label="View">
          {(["day", "week"] as const).map((v) => (
            <button key={v} role="radio" aria-checked={view === v} className={view === v ? "on" : ""}
              onClick={() => setView(v)}>
              {v === "day" ? "Day" : "Week"}
            </button>
          ))}
        </div>}
        {showPlan && <div className="seg mode-seg" role="radiogroup" aria-label="Drag mode">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} title={m.hint}
              className={mode === m.id ? "on" : ""} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>}
      </header>

      <div className="panes">
      {showPlan && <main className="card">
        <Timeline days={days} mode={mode} week={week}
          onChange={store.setDays}
          onOpen={(key, id) => setOpen({ key, id })}
          onOpenEvent={setOpenEvent}
          tasks={tasks.tasks} onToggleTask={tasks.toggle}
          onPickDay={editingTpl ? undefined : (d) => { setDate(d); setView("day"); }} />
      </main>}
      {showTaskPane && (
        <aside className="card tasks-pane" aria-label="Tasks">
          <TasksView api={tasks} pins={pins} filters={savedFilters} canDrag={panes === "both"}
            onOpenDay={(d) => { setDate(d); setView("day"); if (panes === "tasks") setPanes("plan"); }} />
        </aside>
      )}
      </div>

      {showPlan && <button className="fab" aria-label="Add block" onClick={addNow}>+</button>}

      {open && openBlock && (
        <Editor key={open.id} block={openBlock} tasks={tasks} onClose={close} onDuplicate={duplicate}
          dayKey={editingTpl ? undefined : open.key} repeat={editingTpl ? undefined : repeatInfo(openBlock.series)}
          onSave={(b, scope) => {
            const put = (nb: typeof b) => store.setDays({ [open.key]: store.get(open.key).map((x) => (x.id === nb.id ? nb : x)) });
            if (!scope || scope.kind === "one") put(b);
            else if (scope.kind === "make") series.repeat(b, open.key, scope.rule);
            else if (scope.kind === "later") series.changeFrom(b.series!, open.key, b, scope.rule);
            else {
              // change the default week's block too (its future, untouched weeks follow)
              const t = findTpl(b.series!);
              if (t) store.setDays({ [t.key]: store.get(t.key).map((x) => (x.id === t.block.id ? { ...x, title: b.title, color: b.color, start: b.start, end: b.end, notes: b.notes, url: b.url } : x)) });
              put(b);
            }
            close();
          }}
          onDelete={(scope) => {
            if (scope === "later" && openBlock.series) series.deleteFrom(openBlock.series, open.key, open.id);
            else {
              if (scope === "week" && openBlock.series) {
                const t = findTpl(openBlock.series);
                if (t) store.setDays({ [t.key]: store.get(t.key).filter((x) => x.id !== t.block.id) });
              }
              store.setDays({ [open.key]: store.get(open.key).filter((x) => x.id !== open.id) });
            }
            close();
          }} />
      )}
      {showCals && <Calendars {...cals} onClose={closeCals} />}
      {openEvent && <EventSheet event={openEvent} onClose={closeEvent} />}
      {showPalettes && <Palettes api={palettes} onClose={closePalettes} />}
      {showRemind && <Reminders prefs={remindPrefs} onChange={setRemindPrefs} upcoming={upcomingReminders} onClose={closeRemind} />}
      {showAccount && <Account account={account} onClose={closeAccount} />}
      {showTpl && (
        <WeekTemplate get={store.get} dates={tplDates} onClose={closeTpl}
          repeatsFrom={series.state?.weekFrom} waiting={!canFill}
          onEdit={() => { setShowTpl(false); setEditingTpl(true); }}
          onSaveWeek={() => store.setDays(captureWeek(tplDates, store.get))}
          onStartNow={series.startWeekNow} />
      )}
    </div>
    </PaletteContext.Provider>
  );
}

function weekTitle(a: Date, b: Date) {
  const sameMonth = a.getMonth() === b.getMonth();
  const sameYear = a.getFullYear() === b.getFullYear();
  const main = sameMonth
    ? a.toLocaleDateString(undefined, { month: "long" })
    : `${a.toLocaleDateString(undefined, { month: "short" })} – ${b.toLocaleDateString(undefined, { month: "short" })}`;
  const sub = `${a.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ${b.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  return { main, sub };
}
