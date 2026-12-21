// Repeating time blocks.
//
// A series is a rule ("weekly on Mon and Thu, 7–8am"). Occurrences are written
// into the days as ordinary blocks (marked with the series id), a few weeks
// ahead, so pushing, shrinking and syncing work exactly as for any block. Once
// a day has been filled for a series it is never filled again, so deleting one
// occurrence keeps it deleted. Changing a series replaces the occurrences you
// haven't touched; ones you moved or edited by hand (`edited`) stay as they are.
//
// The default week (tpl-0 … tpl-6) is a set of weekly series too: each of its
// blocks repeats every week on its weekday.

import type { Block } from "./engine";
import type { DayUpdates } from "./store";

export type RepeatRule = {
  freq: "day" | "week" | "month";
  every: number;
  /** Daily: Monday to Friday only. */
  weekdays?: boolean;
  /** Weekly: which weekdays (0 = Sunday); the start day's when missing. */
  days?: number[];
  /** Monthly: the nth weekday (1–4, or -1 for the last) instead of the same date. */
  nth?: number;
  nthDow?: number;
};

export type Series = {
  id: string;
  title: string;
  color: string;
  notes?: string;
  url?: string;
  start: number;
  end: number;
  /** First day, as a day key. */
  from: string;
  /** Last day, if it stops. */
  until?: string;
  rule: RepeatRule;
};

export type SeriesState = {
  /** Series made from blocks ("repeat this"). */
  list: Series[];
  /** Default-week blocks seen so far: what they looked like, and when they started repeating. */
  week: Record<string, { sig: string; from: string }>;
  /** The default week repeats from this day on (set when this first ran: the next week). */
  weekFrom?: string;
  /** For each series, the last day that has been filled. */
  filled: Record<string, string>;
};

export const emptyState = (weekFrom?: string): SeriesState => ({ list: [], week: {}, filled: {}, ...(weekFrom ? { weekFrom } : {}) });

// ---------- dates (as day keys, counted in UTC so clock changes don't matter) ----------

const DAY = 86_400_000;
const utc = (k: string) => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);
export const plusDays = (k: string, n: number) => fromUtc(utc(k) + n * DAY);
const between = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
const dow = (k: string) => new Date(utc(k)).getUTCDay();
const parts = (k: string) => k.split("-").map(Number);
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const maxKey = (a: string, b: string) => (a > b ? a : b);

/** Does the series have an occurrence on this day? */
export function occurs(s: Pick<Series, "from" | "until" | "rule">, key: string): boolean {
  if (key < s.from || (s.until && key > s.until)) return false;
  const r = s.rule;
  const n = Math.max(1, Math.floor(r.every) || 1);
  const wd = dow(key);
  switch (r.freq) {
    case "day":
      if (r.weekdays) return wd >= 1 && wd <= 5;
      return between(s.from, key) % n === 0;
    case "week": {
      const days = r.days?.length ? r.days : [dow(s.from)];
      if (!days.includes(wd)) return false;
      const weeks = Math.floor(between(plusDays(s.from, -dow(s.from)), plusDays(key, -wd)) / 7);
      return weeks % n === 0;
    }
    case "month": {
      const [y0, m0, d0] = parts(s.from);
      const [y, m, d] = parts(key);
      if (((y - y0) * 12 + (m - m0)) % n !== 0) return false;
      if (r.nth !== undefined && r.nthDow !== undefined) {
        if (wd !== r.nthDow) return false;
        return r.nth === -1 ? d + 7 > daysIn(y, m) : Math.ceil(d / 7) === r.nth;
      }
      return d === Math.min(d0, daysIn(y, m)); // the 31st falls on the last day of short months
    }
  }
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DOW_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NTH = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", [-1]: "last" } as Record<number, string>;

/** "Every weekday", "Weekly on Mon, Thu", "Every 2 weeks on Tue", "Monthly on the last Friday"… */
export function ruleLabel(r: RepeatRule, from: string): string {
  const n = Math.max(1, Math.floor(r.every) || 1);
  switch (r.freq) {
    case "day":
      if (r.weekdays) return "Every weekday";
      return n === 1 ? "Every day" : `Every ${n} days`;
    case "week": {
      const days = (r.days?.length ? [...r.days] : [dow(from)]).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      const list = days.length === 7 ? "every day" : days.map((d) => DOW[d]).join(", ");
      return `${n === 1 ? "Weekly" : `Every ${n} weeks`} on ${list}`;
    }
    case "month": {
      const lead = n === 1 ? "Monthly" : `Every ${n} months`;
      if (r.nth !== undefined && r.nthDow !== undefined) return `${lead} on the ${NTH[r.nth]} ${DOW_LONG[r.nthDow]}`;
      return `${lead} on day ${parts(from)[2]}`;
    }
  }
}

/** Which "nth weekday" a date is: the 2nd Tuesday, or the last one. */
export function nthOf(key: string): { nth: number; last: boolean; dow: number } {
  const [y, m, d] = parts(key);
  return { nth: Math.ceil(d / 7), last: d + 7 > daysIn(y, m), dow: dow(key) };
}

export const occurrenceId = (seriesId: string, key: string) => `${seriesId}_${key.replace(/-/g, "")}`;

/** Default-week block ids become series ids with this prefix. */
export const weekSeriesId = (blockId: string) => `w${blockId}`;
export const isWeekSeries = (id: string) => id.startsWith("w");

const sig = (b: Block, weekday: number) => JSON.stringify([weekday, b.title, b.color, b.start, b.end, b.notes ?? "", b.url ?? ""]);

/** The default week as series (only once it has a start day). */
export function weekSeries(state: SeriesState, tpl: Block[][]): Series[] {
  if (!state.weekFrom) return [];
  const out: Series[] = [];
  tpl.forEach((blocks, weekday) => {
    for (const b of blocks) {
      const id = weekSeriesId(b.id);
      const from = state.week[id]?.from;
      if (!from) continue;
      out.push({
        id, title: b.title, color: b.color, start: b.start, end: b.end, from,
        ...(b.notes ? { notes: b.notes } : {}), ...(b.url ? { url: b.url } : {}),
        rule: { freq: "week", every: 1, days: [weekday] },
      });
    }
  });
  return out;
}

export type Regen = { id: string; from: string; remove?: boolean };

/**
 * Bring repeating blocks up to date, up to `until`:
 *  1. notice default-week blocks that were added, changed or removed;
 *  2. take away untouched occurrences of changed series (from their change day);
 *  3. fill days that haven't been filled yet.
 * Returns the new state and the days that change. `today` is a day key.
 */
export function plan(
  state: SeriesState,
  get: (key: string) => Block[],
  tpl: Block[][],
  today: string,
  until: string,
  regen: Regen[] = [],
): { state: SeriesState; updates: DayUpdates } {
  const st: SeriesState = structuredClone(state);
  const updates: DayUpdates = {};
  const day = (k: string) => updates[k] ?? get(k);
  const tomorrow = plusDays(today, 1);
  const todo = [...regen];

  // 1. the default week
  if (st.weekFrom) {
    const seen = new Set<string>();
    tpl.forEach((blocks, weekday) => {
      for (const b of blocks) {
        const id = weekSeriesId(b.id);
        seen.add(id);
        const s = sig(b, weekday);
        const prev = st.week[id];
        if (!prev) st.week[id] = { sig: s, from: maxKey(st.weekFrom!, today) };
        else if (prev.sig !== s) {
          // changes apply from tomorrow; today stays as it is
          todo.push({ id, from: maxKey(prev.from, tomorrow) });
          prev.sig = s;
        }
      }
    });
    for (const id of Object.keys(st.week)) {
      if (seen.has(id)) continue;
      todo.push({ id, from: maxKey(st.week[id].from, tomorrow), remove: true });
      delete st.week[id];
    }
  }

  // 2. take away untouched occurrences
  const all = [...st.list, ...weekSeries(st, tpl)];
  for (const r of todo) {
    const last = st.filled[r.id];
    if (last) {
      for (let k = r.from; k <= last; k = plusDays(k, 1)) {
        const blocks = day(k);
        if (blocks.some((b) => b.series === r.id && !b.edited)) updates[k] = blocks.filter((b) => !(b.series === r.id && !b.edited));
      }
    }
    if (r.remove || !all.some((s) => s.id === r.id)) delete st.filled[r.id];
    else if (last && last >= r.from) st.filled[r.id] = plusDays(r.from, -1);
  }

  // 3. fill
  for (const s of all) {
    const start = st.filled[s.id] ? plusDays(st.filled[s.id], 1) : s.from;
    const end = s.until && s.until < until ? s.until : until;
    if (end < start) continue;
    for (let k = start; k <= end; k = plusDays(k, 1)) {
      if (!occurs(s, k)) continue;
      const blocks = day(k);
      if (blocks.some((b) => b.series === s.id)) continue;
      // the same block is already there (say, the default week applied by hand before): adopt it
      const twin = blocks.find((b) => !b.series && b.title === s.title && b.start === s.start && b.end === s.end);
      updates[k] = twin
        ? blocks.map((b) => (b === twin ? { ...b, series: s.id } : b))
        : [...blocks, {
            id: occurrenceId(s.id, k), title: s.title, color: s.color, start: s.start, end: s.end, series: s.id,
            ...(s.notes ? { notes: s.notes } : {}), ...(s.url ? { url: s.url } : {}),
          }];
    }
    st.filled[s.id] = end;
  }

  // forget series that have ended and been filled
  st.list = st.list.filter((s) => !s.until || s.until >= s.from);
  for (const id of Object.keys(st.filled)) if (!st.list.some((x) => x.id === id) && !st.week[id]) delete st.filled[id];
  return { state: st, updates };
}

/** Fields that make an occurrence "changed by hand" when they differ from before. */
export function changedByHand(prev: Block, next: Block): boolean {
  return prev.start !== next.start || prev.end !== next.end || prev.title !== next.title || prev.color !== next.color
    || (prev.notes ?? "") !== (next.notes ?? "") || (prev.url ?? "") !== (next.url ?? "");
}

/**
 * Mark occurrences that were moved or edited, so changing the series later
 * leaves them alone. `prev` is every block of the days being written.
 */
export function markEdited(updates: DayUpdates, prev: (key: string) => Block[]): DayUpdates {
  const before = new Map<string, { b: Block; k: string }>();
  for (const k of Object.keys(updates)) for (const b of prev(k)) before.set(b.id, { b, k });
  const out: DayUpdates = {};
  for (const [k, blocks] of Object.entries(updates)) {
    out[k] = blocks.map((b) => {
      if (!b.series || b.edited) return b;
      const p = before.get(b.id);
      if (!p || p.b.series !== b.series) return b;
      return p.k !== k || changedByHand(p.b, b) ? { ...b, edited: true } : b;
    });
  }
  return out;
}

/** A plain copy of a block: not part of any series. */
export const unlinked = (b: Block): Block => {
  const { series: _s, edited: _e, ...rest } = b;
  return rest;
};
