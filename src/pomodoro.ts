// Pomodoro: settings, the log, and stats. Pure, so it can be tested; the timer
// itself is in usePomodoro.ts.
//
// The log is kept per day ("pomo-2026-12-21": a list of sessions) so it syncs
// in small pieces. Settings sync as "pomodoro".

export type PomoSettings = {
  /** Minutes. */
  focus: number;
  short: number;
  long: number;
  /** Focus sessions before a long break. */
  every: number;
};
export const DEFAULT_POMO: PomoSettings = { focus: 25, short: 5, long: 15, every: 4 };

export type PomoLog = {
  id: string;
  /** Epoch ms. */
  start: number;
  end: number;
  /** Focus minutes (pauses left out). */
  minutes: number;
  label?: string;
  /** Logged from a time block. */
  blockId?: string;
  source: "timer" | "block" | "manual";
};

export const logKey = (dayKey: string) => `pomo-${dayKey}`;
export const isLogKey = (k: string) => /^pomo-\d{4}-\d{2}-\d{2}$/.test(k);

/** The break after this many finished focus sessions in the current round. */
export function nextBreak(doneInRound: number, s: PomoSettings): { kind: "short" | "long"; minutes: number } {
  const every = Math.max(1, Math.floor(s.every) || 1);
  return doneInRound > 0 && doneInRound % every === 0 ? { kind: "long", minutes: s.long } : { kind: "short", minutes: s.short };
}

/** "12:05", or "1:02:05" past an hour. */
export function clock(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? h + ":" : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

/** "1h 35m", "40m". */
export function minutesLabel(min: number): string {
  const m = Math.round(min);
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`;
}

const keyOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const shift = (key: string, n: number) => {
  const [y, m, d] = key.split("-").map(Number);
  return keyOf(new Date(y, m - 1, d + n).getTime());
};

export type PomoStats = {
  today: { sessions: number; minutes: number };
  /** The 7 days of the week given (first day first). */
  week: { key: string; sessions: number; minutes: number }[];
  weekTotal: { sessions: number; minutes: number };
  /** Days in a row with at least one session, up to today (or yesterday, if none yet today). */
  streak: number;
  total: { sessions: number; minutes: number };
  /** Minutes by label, most first. */
  labels: { label: string; sessions: number; minutes: number }[];
  /** Newest first. */
  recent: PomoLog[];
};

export function stats(byDay: Record<string, PomoLog[]>, now: Date, weekStart: string): PomoStats {
  const today = keyOf(now.getTime());
  const sum = (list: PomoLog[]) => ({ sessions: list.length, minutes: list.reduce((a, l) => a + l.minutes, 0) });
  const all = Object.values(byDay).flat();
  const week = Array.from({ length: 7 }, (_, i) => {
    const key = shift(weekStart, i);
    return { key, ...sum(byDay[key] ?? []) };
  });
  let streak = 0;
  let k = (byDay[today]?.length ?? 0) > 0 ? today : shift(today, -1);
  while ((byDay[k]?.length ?? 0) > 0) { streak++; k = shift(k, -1); }
  const labels = new Map<string, { label: string; sessions: number; minutes: number }>();
  for (const l of all) {
    const name = l.label?.trim() || "No label";
    const e = labels.get(name.toLowerCase()) ?? { label: name, sessions: 0, minutes: 0 };
    e.sessions++; e.minutes += l.minutes;
    labels.set(name.toLowerCase(), e);
  }
  return {
    today: sum(byDay[today] ?? []),
    week,
    weekTotal: week.reduce((a, d) => ({ sessions: a.sessions + d.sessions, minutes: a.minutes + d.minutes }), { sessions: 0, minutes: 0 }),
    streak,
    total: sum(all),
    labels: [...labels.values()].sort((a, b) => b.minutes - a.minutes),
    recent: [...all].sort((a, b) => b.end - a.end).slice(0, 12),
  };
}

/** Minutes of focus between two times, leaving out pauses. */
export const focusMinutes = (start: number, end: number, paused = 0) => Math.max(0, Math.round((end - start - paused) / 60000));
