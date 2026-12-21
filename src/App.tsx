import { useCallback, useState } from "react";
import type { Block, Mode } from "./engine";
import { Editor } from "./Editor";
import { dateKey, newId, useDay, useMode } from "./store";
import { Timeline, type DayEvent } from "./Timeline";
import { useCalendars, useDayEvents } from "./calendar";
import { Calendars } from "./Calendars";
import { EventSheet } from "./EventSheet";

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "push", label: "Push", hint: "Neighbours slide out of the way" },
  { id: "shrink", label: "Shrink", hint: "Neighbours get shorter (hold Shift while dragging)" },
  { id: "free", label: "Free", hint: "Blocks can overlap (hold Alt while dragging)" },
];

export default function App() {
  const [date, setDate] = useState(() => new Date());
  const key = dateKey(date);
  const isToday = key === dateKey(new Date());
  const [blocks, setBlocks] = useDay(key);
  const [mode, setMode] = useMode();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = blocks.find((b) => b.id === openId);

  const shift = (days: number) => {
    const d = new Date(date);
    d.setDate(d.getDate() + days);
    setDate(d);
  };

  const addNow = () => {
    const now = new Date();
    const start = isToday ? Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15) : 9 * 60;
    const b: Block = { id: newId(), title: "", start, end: start + 60, color: "pink" };
    setBlocks([...blocks, b]);
    setOpenId(b.id);
  };

  const close = useCallback(() => setOpenId(null), []);

  const cals = useCalendars();
  const events = useDayEvents(cals.sources, cals.feeds, date);
  const [showCals, setShowCals] = useState(false);
  const [openEvent, setOpenEvent] = useState<DayEvent | null>(null);
  const closeCals = useCallback(() => setShowCals(false), []);
  const closeEvent = useCallback(() => setOpenEvent(null), []);

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <span className="logo">🌸</span>
          <div>
            <div className="date-main">{date.toLocaleDateString(undefined, { weekday: "long" })}</div>
            <div className="date-sub">{date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</div>
          </div>
        </div>
        <nav className="day-nav">
          <button className="icon-btn" aria-label="Previous day" onClick={() => shift(-1)}>‹</button>
          <button className={`chip${isToday ? " on" : ""}`} onClick={() => setDate(new Date())}>Today</button>
          <button className="icon-btn" aria-label="Next day" onClick={() => shift(1)}>›</button>
          <button className="icon-btn" aria-label="Calendars" title="Calendars" onClick={() => setShowCals(true)}>📅</button>
        </nav>
        <div className="seg" role="radiogroup" aria-label="Drag mode">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={mode === m.id} title={m.hint}
              className={mode === m.id ? "on" : ""} onClick={() => setMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
      </header>

      <main className="card">
        <Timeline blocks={blocks} events={events} date={date} mode={mode} isToday={isToday}
          onChange={setBlocks} onOpen={setOpenId} onOpenEvent={setOpenEvent} />
      </main>

      <button className="fab" aria-label="Add block" onClick={addNow}>+</button>

      {open && (
        <Editor key={open.id} block={open} onClose={close}
          onSave={(b) => { setBlocks(blocks.map((x) => (x.id === b.id ? b : x))); close(); }}
          onDelete={() => { setBlocks(blocks.filter((x) => x.id !== open.id)); close(); }} />
      )}
      {showCals && <Calendars {...cals} onClose={closeCals} />}
      {openEvent && <EventSheet event={openEvent} onClose={closeEvent} />}
    </div>
  );
}
