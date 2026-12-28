import { useCallback, useEffect, useMemo, useState } from "react";
import { tails, type Block, type Mode } from "./engine";
import { Editor } from "./Editor";
import { addDays, dateKey, newId, startOfWeek, useBlockStore, useMode, usePanes, useShowDue, useView, useWide, type Panes } from "./store";
import { insertInto, Timeline, type Day, type DayEvent } from "./Timeline";
import { useCalendars, useRangeEvents } from "./calendar";
import { Calendars } from "./Calendars";
import { EventSheet } from "./EventSheet";
import { PaletteContext, taskVars, usePalettes } from "./palette";
import { Palettes } from "./Palettes";
import { useSeries } from "./useSeries";
import type { RepeatInfo } from "./Editor";
import { ruleFrom } from "./series";
import { useUndo } from "./undo";
import { useAccount } from "./cloud";
import { Account, statusText } from "./Account";
import { blockTasks, rootId, TagColorContext, useTagPrefs, useTasks } from "./tasks";
import { TasksView } from "./TasksView";
import { useSavedFilters } from "./filters";
import { unlinked } from "./series";
import { isMobileApp, PHONE_DAYS, usePlaceAlerts, useReminderPrefs, useReminders, useTripRefresh } from "./notify";
import { Reminders } from "./ReminderSheet";
import { usePomodoro } from "./usePomodoro";
import { PomodoroSheet } from "./PomodoroSheet";
import { clock } from "./pomodoro";
import { NEXT, THEME_ICON, THEME_LABEL, useTheme } from "./theme";

/** How many days either side of the ones on screen pushed blocks can run into. */
const SPILL_DAYS = 7;

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "push", label: "Push", hint: "Neighbours slide out of the way" },
  { id: "shrink", label: "Shrink", hint: "Neighbours get shorter (hold Shift while dragging)" },
  { id: "free", label: "Free", hint: "Blocks can overlap (hold Alt while dragging)" },
];

export default function App() {
  const [date, setDate] = useState(() => new Date());
  const [view, setView] = useView();
  const week = view === "week";
  const [mode, setMode] = useMode();
  const store = useBlockStore();

  const todayKey = dateKey(new Date());
  const first = week ? startOfWeek(date) : date;
  const count = week ? 7 : 1;

  const cals = useCalendars();
  const events = useRangeEvents(cals.sources, cals.feeds, addDays(first, -SPILL_DAYS), count + 2 * SPILL_DAYS);
  const span: Day[] = useMemo(
    () =>
      Array.from({ length: count + 2 * SPILL_DAYS }, (_, i) => {
        const d = addDays(first, i - SPILL_DAYS);
        const key = dateKey(d);
        return { date: d, key, blocks: store.get(key), events: events[i] };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dateKey(first), count, store.get, events],
  );
  const earlier = useMemo(() => span.slice(0, SPILL_DAYS), [span]);
  const days = useMemo(() => span.slice(SPILL_DAYS, SPILL_DAYS + count), [span, count]);
  const later = useMemo(() => span.slice(SPILL_DAYS + count), [span, count]);

  const [open, setOpen] = useState<{ key: string; id: string } | null>(null);
  const openBlock = open && store.get(open.key).find((b) => b.id === open.id);
  const close = useCallback(() => setOpen(null), []);

  // blocks picked to move together; null when not selecting
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const selectedCount = selected ? days.reduce((n, d) => n + d.blocks.filter((b) => selected.has(b.id)).length, 0) : 0;

  const [showCals, setShowCals] = useState(false);
  const [openEvent, setOpenEvent] = useState<DayEvent | null>(null);
  const closeCals = useCallback(() => setShowCals(false), []);
  const closeEvent = useCallback(() => setOpenEvent(null), []);

  const account = useAccount();
  // repeating blocks only fill days once this device is up to date
  const [syncedOnce, setSyncedOnce] = useState(false);
  useEffect(() => { if (account.status.state === "synced") setSyncedOnce(true); }, [account.status.state]);
  const canFill = account.ready && (!account.email || syncedOnce);
  const series = useSeries(store.setDays, canFill, dateKey(addDays(first, count + SPILL_DAYS - 1)));
  const [showAccount, setShowAccount] = useState(false);
  const closeAccount = useCallback(() => setShowAccount(false), []);

  const tasks = useTasks();
  const pins = useTagPrefs();
  const savedFilters = useSavedFilters();
  const [panesPref, setPanes] = usePanes();
  const [showDue, setShowDue] = useShowDue();
  const canSplit = useWide(960);
  // side by side needs room; on a narrow window "both" shows the time blocks
  const panes: Panes = panesPref === "both" && !canSplit ? "plan" : panesPref;
  const showPlan = panes !== "tasks";
  const showTaskPane = panes !== "plan";
  // only what's on screen can be selected
  useEffect(() => setSelected(null), [days[0].key, count, showPlan]);

  // a task tapped on the plan opens in the tasks view: beside the plan if there's room
  const [focusTask, setFocusTask] = useState<string | null>(null);
  const openTask = (id: string) => {
    setFocusTask(id);
    if (!showTaskPane) setPanes(canSplit ? "both" : "tasks");
  };

  const palettes = usePalettes();
  const [showPalettes, setShowPalettes] = useState(false);
  const closePalettes = useCallback(() => setShowPalettes(false), []);

  // reminders: today's and tomorrow's events, whatever is on screen
  const [theme, setTheme] = useTheme();
  const pomo = usePomodoro();
  const [showPomo, setShowPomo] = useState(false);
  const closePomo = useCallback(() => setShowPomo(false), []);
  const pt = pomo.timer;
  const pomoPill = pt.phase === "focus" ? { icon: "🍅", text: clock(pt.end - (pt.pausedAt ?? pomo.now)), cls: "focus" }
    : pt.phase === "break" ? { icon: "☕", text: clock(pt.end - (pt.pausedAt ?? pomo.now)), cls: "break" }
    : pt.phase === "ended" ? { icon: "🍅", text: "Done", cls: "ended" } : null;
  // what's planned right now: the timer suggests it as the label
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const nowBlock = [...store.get(todayKey), ...tails(store.get(dateKey(addDays(new Date(), -1))))]
    .find((b) => b.start <= nowMin && b.end > nowMin && b.title.trim());
  const [remindPrefs, setRemindPrefs] = useReminderPrefs();
  const [showRemind, setShowRemind] = useState(false);
  const closeRemind = useCallback(() => setShowRemind(false), []);
  const soonEvents = useRangeEvents(cals.sources, cals.feeds, new Date(new Date().setHours(0, 0, 0, 0)), isMobileApp() ? PHONE_DAYS : 2);
  const flatSoon = useMemo(() => soonEvents.flat(), [soonEvents]);
  const taskList = useMemo(() => Object.values(tasks.tasks), [tasks.tasks]);
  const upcomingReminders = useReminders(remindPrefs, taskList, flatSoon);
  usePlaceAlerts(remindPrefs.on && remindPrefs.places, taskList, tasks.updateMany);
  useTripRefresh();

  /** How the open block repeats, for the editor. */
  const repeatInfo = (sid: string | undefined, key: string): RepeatInfo => {
    if (!sid) return { kind: "none" };
    const s = series.state?.list.find((x) => x.id === sid);
    return s ? { kind: "series", rule: ruleFrom(s, key), from: s.from } : { kind: "none" };
  };

  // undo (Ctrl/Cmd+Z or the button): go to the day it changed if that's off screen
  const undo = useUndo((keys) => {
    if (!showPlan || !keys.length || keys.some((k) => days.some((d) => d.key === k))) return;
    const [y, m, d] = keys[0].split("-").map(Number);
    setDate(new Date(y, m - 1, d));
  });

  const go = (n: number) => setDate(addDays(date, n * (week ? 7 : 1)));
  const inView = days.some((d) => d.key === todayKey);

  /** The block with that day's tasks themselves, for when it stops being part of a series. */
  const onItsOwn = (b: Block, key: string): Block =>
    b.taskIds ? { ...b, taskIds: blockTasks(b, tasks.tasks, key).map((t) => t.id) } : b;
  /** The block with tasks as a series keeps them: by the first of each repeating task. */
  const forSeries = (b: Block): Block =>
    b.taskIds ? { ...b, taskIds: b.taskIds.map((id) => (tasks.tasks[id] ? rootId(tasks.tasks[id]) : id)) } : b;

  /** Save the open block as edited, put a copy right after it, and open the copy.
   *  Always pushes: a copy shouldn't squash the plans after it. */
  const duplicate = (b: Block) => {
    if (!open) return;
    const len = b.end - b.start;
    // after it if it fits before midnight, otherwise just before it, with room to travel between them
    const gap = (b.travel ?? 0) + (b.travelBack ?? 0);
    const start = b.end + gap + len <= 24 * 60 ? b.end + gap : Math.max(0, b.start - gap - len);
    const copy: Block = { ...unlinked(onItsOwn(b, open.key)), id: newId(), start, end: start + len };
    const i = span.findIndex((d) => d.key === open.key);
    if (i < 0) return;
    const saved = span.map((d, j) => (j === i ? { ...d, blocks: d.blocks.map((x) => (x.id === b.id ? b : x)) } : d));
    store.setDays(insertInto(saved, i, copy, "push"));
    setOpen({ key: open.key, id: copy.id });
  };

  const addNow = () => {
    setSelected(null);
    // into today if it's on screen, otherwise the selected day
    const target = inView ? new Date() : date;
    const key = dateKey(target);
    const now = new Date();
    const start = key === todayKey ? Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15) : 9 * 60;
    const b: Block = { id: newId(), title: "", start, end: Math.min(24 * 60, start + 60), color: "0" };
    store.setDays({ [key]: [...store.get(key), b] });
    setOpen({ key, id: b.id });
  };


  const openTasks = Object.values(tasks.tasks).filter((t) => !t.done);
  const dueToday = openTasks.filter((t) => t.due && t.due <= todayKey).length;
  const title = panes === "tasks"
    ? { main: "Tasks", sub: `${openTasks.length} open${dueToday ? ` · ${dueToday} due today` : ""}` }
    : week
    ? weekTitle(first, addDays(first, 6))
    : { main: date.toLocaleDateString(undefined, { weekday: "long" }),
        sub: date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) };

  return (
    <PaletteContext.Provider value={palettes.active}>
    <TagColorContext.Provider value={pins.colors}>
    <div className={`app${week || panes === "both" ? " wide" : ""} panes-${panes}`}>
      <header className="bar">
        <div className="brand">
          <span className="logo">🍱</span>
          <div>
            <div className="date-main">{title.main}</div>
            <div className="date-sub">{title.sub}</div>
          </div>
        </div>
        <nav className="day-nav">
          <>
          {showPlan && <>
          <button className="icon-btn" aria-label={week ? "Previous week" : "Previous day"} onClick={() => go(-1)}>‹</button>
          <button className={`chip${inView ? " on" : ""}`} onClick={() => setDate(new Date())}>Today</button>
          <button className="icon-btn" aria-label={week ? "Next week" : "Next day"} onClick={() => go(1)}>›</button>
          <button className="icon-btn" aria-label="Calendars" title="Calendars" onClick={() => setShowCals(true)}>📅</button>
          </>}
          <button className="icon-btn" aria-label="Colours" title="Colours" onClick={() => setShowPalettes(true)}>🎨</button>
          <button className={`icon-btn pomo-btn${pomoPill ? " running " + pomoPill.cls : ""}`} onClick={() => setShowPomo(true)}
            aria-label={pomoPill ? `Pomodoro: ${pomoPill.text}` : "Pomodoro timer"} title="Pomodoro">
            {pomoPill ? <><span aria-hidden>{pomoPill.icon}</span><span className="pomo-pill-time">{pomoPill.text}</span></> : "🍅"}
          </button>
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
          </>
        </nav>
        {<div className="seg pane-seg" role="radiogroup" aria-label="Show">
          {([["plan", "Plan"], ["tasks", "Tasks"], ...(canSplit ? [["both", "Both"]] : [])] as [Panes, string][]).map(([p, label]) => (
            <button key={p} role="radio" aria-checked={panes === p} className={panes === p ? "on" : ""}
              title={p === "both" ? "Time blocks and tasks side by side" : undefined} onClick={() => setPanes(p)}>
              {label}
            </button>
          ))}
        </div>}
        {showPlan && <div className="seg view-seg" role="radiogroup" aria-label="View">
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
        {showPlan && <button className={`chip select-chip${selected ? " on" : ""}`} aria-pressed={!!selected}
          title="Pick several blocks and move them together (or Shift-click them)"
          onClick={() => setSelected(selected ? null : new Set())}>Select</button>}
        {showPlan && <button className={`chip select-chip${showDue ? " on" : ""}`} aria-pressed={showDue}
          title={showDue ? "Hide due tasks on the plan" : "Show due tasks on the plan"}
          onClick={() => setShowDue(!showDue)}>Due tasks</button>}
      </header>

      <div className="panes">
      {showPlan && <main className="card" style={taskVars(palettes.taskColor, palettes.active)}>
        <Timeline days={days} earlier={earlier} later={later} mode={mode} week={week}
          onChange={store.setDays} selected={selected} onSelect={setSelected}
          onOpen={(key, id) => setOpen({ key, id })}
          onOpenEvent={setOpenEvent}
          tasks={tasks.tasks} showDue={showDue} onToggleTask={tasks.toggle} onOpenTask={openTask}
          onSetTaskTime={(id, due, dueTime) => {
            tasks.updateMany([id], (t) => ({ ...t, due, dueTime }));
            setShowDue(true); // or it would vanish where it was dropped
          }}
          onPickDay={(d) => { setDate(d); setView("day"); }} />
      </main>}
      {showTaskPane && (
        <aside className="card tasks-pane" aria-label="Tasks">
          <TasksView api={tasks} pins={pins} filters={savedFilters} canDrag={panes === "both"}
            focus={focusTask} onFocused={() => setFocusTask(null)}
            onOpenDay={(d) => { setDate(d); setView("day"); if (panes === "tasks") setPanes("plan"); }} />
        </aside>
      )}
      </div>

      {showPlan && <button className="fab" aria-label="Add block" onClick={addNow}>+</button>}

      {selected && (
        <div className="select-pill" role="status">
          <span>{selectedCount === 0 ? "Tap blocks to select them" : selectedCount === 1 ? "1 selected" : `${selectedCount} selected · drag one to move all`}</span>
          <button type="button" onClick={() => setSelected(null)}>Done</button>
        </div>
      )}

      {undo.visible && (
        <div className="undo-pill" role="group" aria-label="Undo and redo">
          {undo.canUndo && <button type="button" title="Undo (Ctrl/Cmd+Z)" onClick={undo.undo}>Undo</button>}
          {undo.canRedo && <button type="button" title="Redo (Shift+Ctrl/Cmd+Z)" onClick={undo.redo}>Redo</button>}
        </div>
      )}

      {open && openBlock && (
        <Editor key={open.id} block={openBlock} tasks={tasks} onClose={close} onDuplicate={duplicate} onOpenTask={openTask}
          dayKey={open.key} repeat={repeatInfo(openBlock.series, open.key)}
          pomo={{
            logged: !!pomo.blockLog(openBlock.id, open.key),
            onFocus: (b) => {
              store.setDays({ [open.key]: store.get(open.key).map((x) => (x.id === b.id ? b : x)) });
              if (pomo.timer.phase !== "focus") pomo.startFocus(b.title, b.id);
              close(); setShowPomo(true);
            },
            onLog: (b) => pomo.logBlock(b, open.key),
            onUnlog: () => { const l = pomo.blockLog(openBlock.id, open.key); if (l) pomo.removeLog(open.key, l.id); },
          }}
          onSave={(b, scope) => {
            const put = (nb: typeof b) => store.setDays({ [open.key]: store.get(open.key).map((x) => (x.id === nb.id ? nb : x)) });
            if (!scope || scope.kind === "one") put(b);
            else if (scope.kind === "make") series.repeat(forSeries(b), open.key, scope.rule);
            else series.changeFrom(b.series!, open.key, scope.rule ? forSeries(b) : onItsOwn(b, open.key), scope.rule);
            close();
          }}
          onDelete={(scope) => {
            if (scope === "later" && openBlock.series) series.deleteFrom(openBlock.series, open.key, open.id);
            else store.setDays({ [open.key]: store.get(open.key).filter((x) => x.id !== open.id) });
            close();
          }} />
      )}
      {showCals && <Calendars {...cals} onClose={closeCals} />}
      {openEvent && <EventSheet event={openEvent} onClose={closeEvent} />}
      {showPalettes && <Palettes api={palettes} onClose={closePalettes} />}
      {showPomo && <PomodoroSheet pomo={pomo} onClose={closePomo}
        suggestion={pt.phase === "focus" ? undefined : nowBlock ? { label: nowBlock.title.trim(), blockId: nowBlock.id } : undefined} />}
      {showRemind && <Reminders prefs={remindPrefs} onChange={setRemindPrefs} upcoming={upcomingReminders} onClose={closeRemind} />}
      {showAccount && <Account account={account} onClose={closeAccount} />}
    </div>
    </TagColorContext.Provider>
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
