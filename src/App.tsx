import { useCallback, useMemo, useState } from "react";
import type { Block, Mode } from "./engine";
import { Editor } from "./Editor";
import { addDays, dateKey, newId, startOfWeek, useBlockStore, useMode, useView } from "./store";
import { Timeline, type Day, type DayEvent } from "./Timeline";
import { useCalendars, useRangeEvents } from "./calendar";
import { Calendars } from "./Calendars";
import { EventSheet } from "./EventSheet";
import { PaletteContext, usePalettes } from "./palette";
import { Palettes } from "./Palettes";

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
  const events = useRangeEvents(cals.sources, cals.feeds, first, count);
  const days: Day[] = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const d = addDays(first, i);
        const key = dateKey(d);
        return { date: d, key, blocks: store.get(key), events: events[i] };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dateKey(first), count, store.get, events],
  );

  const [open, setOpen] = useState<{ key: string; id: string } | null>(null);
  const openBlock = open && store.get(open.key).find((b) => b.id === open.id);
  const close = useCallback(() => setOpen(null), []);

  const [showCals, setShowCals] = useState(false);
  const [openEvent, setOpenEvent] = useState<DayEvent | null>(null);
  const closeCals = useCallback(() => setShowCals(false), []);
  const closeEvent = useCallback(() => setOpenEvent(null), []);

  const palettes = usePalettes();
  const [showPalettes, setShowPalettes] = useState(false);
  const closePalettes = useCallback(() => setShowPalettes(false), []);

  const go = (n: number) => setDate(addDays(date, n * (week ? 7 : 1)));
  const inView = days.some((d) => d.key === todayKey);

  const addNow = () => {
    // into today if it's on screen, otherwise the selected day
    const target = inView ? new Date() : date;
    const key = dateKey(target);
    const now = new Date();
    const start = key === todayKey ? Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15) : 9 * 60;
    const b: Block = { id: newId(), title: "", start, end: Math.min(24 * 60, start + 60), color: "0" };
    store.setDays({ [key]: [...store.get(key), b] });
    setOpen({ key, id: b.id });
  };

  const title = week
    ? weekTitle(first, addDays(first, 6))
    : { main: date.toLocaleDateString(undefined, { weekday: "long" }),
        sub: date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) };

  return (
    <PaletteContext.Provider value={palettes.active}>
    <div className={`app${week ? " wide" : ""}`}>
      <header className="bar">
        <div className="brand">
          <span className="logo">🌸</span>
          <div>
            <div className="date-main">{title.main}</div>
            <div className="date-sub">{title.sub}</div>
          </div>
        </div>
        <nav className="day-nav">
          <button className="icon-btn" aria-label={week ? "Previous week" : "Previous day"} onClick={() => go(-1)}>‹</button>
          <button className={`chip${inView ? " on" : ""}`} onClick={() => setDate(new Date())}>Today</button>
          <button className="icon-btn" aria-label={week ? "Next week" : "Next day"} onClick={() => go(1)}>›</button>
          <button className="icon-btn" aria-label="Calendars" title="Calendars" onClick={() => setShowCals(true)}>📅</button>
          <button className="icon-btn" aria-label="Colour palettes" title="Colour palettes" onClick={() => setShowPalettes(true)}>🎨</button>
        </nav>
        <div className="seg view-seg" role="radiogroup" aria-label="View">
          {(["day", "week"] as const).map((v) => (
            <button key={v} role="radio" aria-checked={view === v} className={view === v ? "on" : ""}
              onClick={() => setView(v)}>
              {v === "day" ? "Day" : "Week"}
            </button>
          ))}
        </div>
        <div className="seg mode-seg" role="radiogroup" aria-label="Drag mode">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} title={m.hint}
              className={mode === m.id ? "on" : ""} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </header>

      <main className="card">
        <Timeline days={days} mode={mode} week={week}
          onChange={store.setDays}
          onOpen={(key, id) => setOpen({ key, id })}
          onOpenEvent={setOpenEvent}
          onPickDay={(d) => { setDate(d); setView("day"); }} />
      </main>

      <button className="fab" aria-label="Add block" onClick={addNow}>+</button>

      {open && openBlock && (
        <Editor key={open.id} block={openBlock} onClose={close}
          onSave={(b) => { store.setDays({ [open.key]: store.get(open.key).map((x) => (x.id === b.id ? b : x)) }); close(); }}
          onDelete={() => { store.setDays({ [open.key]: store.get(open.key).filter((x) => x.id !== open.id) }); close(); }} />
      )}
      {showCals && <Calendars {...cals} onClose={closeCals} />}
      {openEvent && <EventSheet event={openEvent} onClose={closeEvent} />}
      {showPalettes && <Palettes api={palettes} onClose={closePalettes} />}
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
