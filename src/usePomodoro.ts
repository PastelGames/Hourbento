// The pomodoro timer. Its state lives on this device (so a reload or closing
// the app doesn't lose it); the log and the settings sync.
//
// Focus → (logged when the timer ends) → "Focus done": take a short or long
// break, or keep working and log until you stop → break → next focus.

import { useCallback, useEffect, useState } from "react";
import * as db from "./db";
import { show } from "./notify";
import { DEFAULT_POMO, focusMinutes, isLogKey, logKey, nextBreak, type PomoLog, type PomoSettings } from "./pomodoro";
import { dateKey, newId } from "./store";

export type Timer =
  | { phase: "idle"; round: number }
  | { phase: "focus"; round: number; start: number; end: number; label?: string; blockId?: string; pausedAt?: number; paused: number }
  /** Focus time is up and logged; overtime counts from `end` until you choose. */
  | { phase: "ended"; round: number; start: number; end: number; label?: string; paused: number; logId: string; logDay: string; extended?: boolean }
  | { phase: "break"; round: number; kind: "short" | "long"; start: number; end: number; pausedAt?: number; paused: number };

const TIMER_KEY = "planner:pomo-timer";
const loadTimer = (): Timer => {
  try {
    return JSON.parse(localStorage.getItem(TIMER_KEY) ?? "") as Timer;
  } catch {
    return { phase: "idle", round: 0 };
  }
};

/** Every logged session, by day. */
export function readLogs(): Record<string, PomoLog[]> {
  const out: Record<string, PomoLog[]> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)?.replace(/^planner:/, "");
    if (k && isLogKey(k)) {
      const list = db.read<PomoLog[]>(k, []);
      if (list.length) out[k.slice(5)] = list;
    }
  }
  return out;
}

/** A soft two-note chime, so a finished timer is noticed without a notification. */
function chime() {
  try {
    const ctx = new AudioContext();
    [660, 880].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      o.type = "sine";
      const t = ctx.currentTime + i * 0.18;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch {
    /* no audio */
  }
}

export function usePomodoro() {
  const [settings, setSettingsState] = useState<PomoSettings>(() => ({ ...DEFAULT_POMO, ...db.read<Partial<PomoSettings>>("pomodoro", {}) }));
  const [timer, setTimerState] = useState<Timer>(loadTimer);
  const [now, setNow] = useState(Date.now());
  const [logs, setLogs] = useState(readLogs);

  const setTimer = useCallback((t: Timer) => {
    setTimerState(t);
    localStorage.setItem(TIMER_KEY, JSON.stringify(t));
  }, []);
  const setSettings = useCallback((s: PomoSettings) => { setSettingsState(s); db.write("pomodoro", s); }, []);

  // logs and settings from other devices
  useEffect(() => db.subscribe((keys) => {
    if (keys.some(isLogKey)) setLogs(readLogs());
    if (keys.includes("pomodoro")) setSettingsState({ ...DEFAULT_POMO, ...db.read<Partial<PomoSettings>>("pomodoro", {}) });
  }), []);

  // ---------- the log ----------
  const addLog = useCallback((l: Omit<PomoLog, "id">): { id: string; day: string } => {
    const entry: PomoLog = { id: newId(), ...l };
    const day = dateKey(new Date(l.start));
    db.write(logKey(day), [...db.read<PomoLog[]>(logKey(day), []), entry]);
    return { id: entry.id, day };
  }, []);
  const updateLog = useCallback((day: string, id: string, patch: Partial<PomoLog>) => {
    db.write(logKey(day), db.read<PomoLog[]>(logKey(day), []).map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);
  const removeLog = useCallback((day: string, id: string) => {
    db.write(logKey(day), db.read<PomoLog[]>(logKey(day), []).filter((l) => l.id !== id));
  }, []);

  // ---------- the clock ----------
  const running = (timer.phase === "focus" || timer.phase === "break") && !timer.pausedAt;
  const ticking = running || timer.phase === "ended";
  useEffect(() => {
    if (!ticking) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    const wake = () => setNow(Date.now());
    document.addEventListener("visibilitychange", wake);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", wake); };
  }, [ticking]);

  // time's up
  useEffect(() => {
    if (!running || now < timer.end) return;
    if (timer.phase === "focus") {
      const { id, day } = addLog({
        start: timer.start, end: timer.end, minutes: focusMinutes(timer.start, timer.end, timer.paused),
        source: "timer", ...(timer.label ? { label: timer.label } : {}), ...(timer.blockId ? { blockId: timer.blockId } : {}),
      });
      const round = timer.round + 1;
      setTimer({ phase: "ended", round, start: timer.start, end: timer.end, label: timer.label, paused: timer.paused, logId: id, logDay: day });
      const b = nextBreak(round, settings);
      chime();
      void show({ id: `pomo-${timer.start}`, title: "Focus done 🍅", body: `Logged. Time for a ${b.minutes}-minute ${b.kind} break, or keep going.` });
    } else if (timer.phase === "break") {
      setTimer({ phase: "idle", round: timer.round });
      chime();
      void show({ id: `pomo-break-${timer.start}`, title: "Break's over", body: "Ready for the next one?" });
    }
  }, [now, running, timer, settings, addLog, setTimer]);

  // ---------- actions ----------
  const startFocus = (label?: string, blockId?: string) => {
    const t = Date.now();
    setNow(t);
    setTimer({ phase: "focus", round: timer.round, start: t, end: t + settings.focus * 60_000, paused: 0,
      ...(label?.trim() ? { label: label.trim() } : {}), ...(blockId ? { blockId } : {}) });
  };
  const pause = () => {
    if ((timer.phase === "focus" || timer.phase === "break") && !timer.pausedAt) setTimer({ ...timer, pausedAt: Date.now() });
  };
  const resume = () => {
    if ((timer.phase === "focus" || timer.phase === "break") && timer.pausedAt) {
      const gap = Date.now() - timer.pausedAt;
      const { pausedAt: _p, ...rest } = timer;
      setNow(Date.now());
      setTimer({ ...rest, end: timer.end + gap, paused: timer.paused + gap });
    }
  };
  /** Stop focus early; log what was done (if `log`), or throw it away. */
  const stopFocus = (log: boolean) => {
    if (timer.phase !== "focus") return;
    const t = timer.pausedAt ?? Date.now();
    const minutes = focusMinutes(timer.start, t, timer.paused);
    if (log && minutes >= 1) {
      addLog({ start: timer.start, end: t, minutes, source: "timer", ...(timer.label ? { label: timer.label } : {}), ...(timer.blockId ? { blockId: timer.blockId } : {}) });
      setTimer({ phase: "idle", round: timer.round + 1 });
    } else setTimer({ phase: "idle", round: timer.round });
  };
  /** Kept working after the bell: the logged session runs until now. */
  const logUntilNow = () => {
    if (timer.phase !== "ended") return;
    const t = Date.now();
    updateLog(timer.logDay, timer.logId, { end: t, minutes: focusMinutes(timer.start, t, timer.paused) });
    setTimer({ ...timer, end: t, extended: true });
  };
  const startBreak = (kind: "short" | "long", minutes: number) => {
    const t = Date.now();
    setNow(t);
    setTimer({ phase: "break", kind, round: kind === "long" ? 0 : timer.round, start: t, end: t + Math.max(1, minutes) * 60_000, paused: 0 });
  };
  const finish = () => setTimer({ phase: "idle", round: timer.phase === "break" && timer.kind === "long" ? 0 : timer.round });
  const resetRound = () => setTimer(timer.phase === "idle" ? { phase: "idle", round: 0 } : { ...timer, round: 0 });

  /** Log a time block as a pomodoro (or take it back). */
  const logBlock = (b: { id: string; title: string; start: number; end: number }, day: string) => {
    const [y, m, d] = day.split("-").map(Number);
    const at = (min: number) => new Date(y, m - 1, d, 0, min).getTime();
    addLog({ start: at(b.start), end: at(b.end), minutes: b.end - b.start, source: "block", blockId: b.id, ...(b.title.trim() ? { label: b.title.trim() } : {}) });
  };
  const blockLog = (blockId: string, day: string) => (logs[day] ?? []).find((l) => l.blockId === blockId && l.source === "block");

  return {
    settings, setSettings, timer, now, logs,
    startFocus, pause, resume, stopFocus, logUntilNow, startBreak, finish, resetRound,
    addLog, removeLog, logBlock, blockLog,
  };
}
export type PomoApi = ReturnType<typeof usePomodoro>;
