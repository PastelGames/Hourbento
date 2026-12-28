// Repeating time blocks.
//
// A series is a rule ("weekly on Mon and Thu, 7–8am"). Occurrences are written
// into the days as ordinary blocks (marked with the series id), a few weeks
// ahead, so pushing, shrinking and syncing work exactly as for any block. Once
// a day has been filled for a series it is never filled again, so deleting one
// occurrence keeps it deleted. Changing a series replaces the occurrences you
// haven't touched; ones you moved or edited by hand (`edited`) stay as they are.
//

import type { Block } from "./engine";
import type { DayUpdates } from "./store";

/** When a repeat stops: after a day, after some number of times, or (neither) never. */
export type RepeatEnd = {
  /** Last day it can fall on, as a day key. */
  until?: string;
  /** How many times in all, counting the first. */
  count?: number;
};

export type RepeatRule = RepeatEnd & {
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
  location?: string;
  place?: Block["place"];
  travel?: number;
  travelBack?: number;
  trip?: Block["trip"];
  /** Tasks on every occurrence (each task's first id, see blockEntries). */
  taskIds?: string[];
  start: number;
  end: number;
  /** First day, as a day key. */
  from: string;
  /** Last day, if it was cut short ("this and later"). The rule can have its own end too. */
  until?: string;
  rule: RepeatRule;
};

/** What a block and its series share besides title, colour and times; leaves out what's empty. */
export const extras = (x: Block | Series): Pick<Series, "notes" | "url" | "location" | "place" | "travel" | "travelBack" | "trip" | "taskIds"> => ({
  ...(x.notes ? { notes: x.notes } : {}),
  ...(x.url ? { url: x.url } : {}),
  ...(x.location ? { location: x.location } : {}),
  ...(x.place ? { place: x.place } : {}),
  ...(x.trip ? { trip: x.trip } : {}),
  ...(x.travel ? { travel: x.travel } : {}),
  ...(x.travelBack ? { travelBack: x.travelBack } : {}),
  ...(x.taskIds?.length ? { taskIds: x.taskIds } : {}),
});

export type SeriesState = {
  /** Series made from blocks ("repeat this"). */
  list: Series[];
  /** Left over from the old default week; only read once, to convert it. */
  week?: Record<string, { sig: string; from: string }>;
  weekFrom?: string;
  /** Each series is filled up to (and including) this day. */
  filled: Record<string, string>;
};

export const emptyState = (): SeriesState => ({ list: [], filled: {} });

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

/** Does the series have an occurrence on this day? (Leaves out `count`, see lastDay.) */
export function occurs(s: Pick<Series, "from" | "until" | "rule">, key: string): boolean {
  const r = s.rule;
  if (key < s.from || (s.until && key > s.until) || (r.until && key > r.until)) return false;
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

/** The day a series that ends after some number of times has its last one, if that's by `limit`. */
function countEnd({ from, rule }: Pick<Series, "from" | "rule">, limit: string): string | undefined {
  if (!rule.count) return undefined;
  // the block it was made from is the first one, even on a day the rule skips
  let left = rule.count - 1;
  if (left <= 0) return from;
  for (let k = plusDays(from, 1); k <= limit; k = plusDays(k, 1)) {
    if (occurs({ from, rule }, k) && --left === 0) return k;
  }
  return undefined;
}

/** The last day to fill, looking no further than `limit`. */
export function lastDay(s: Pick<Series, "from" | "until" | "rule">, limit: string): string {
  return [s.until, s.rule.until, countEnd(s, limit)].reduce<string>((a, b) => (b && b < a ? b : a), limit);
}

/**
 * The rule as seen from one occurrence, which is what "this and later" starts
 * from: the count is what's left, and a series that was cut short ends there.
 */
export function ruleFrom(s: Pick<Series, "from" | "until" | "rule">, key: string): RepeatRule {
  const { until, count, ...rule } = s.rule;
  const cut = s.until && !(until && until <= s.until) && !countEnd(s, s.until) ? s.until : undefined;
  const end = cut ?? until;
  if (end) return { ...rule, until: maxKey(end, key) }; // one dragged past the end is still the last
  if (!count) return rule;
  let before = 0;
  for (let k = s.from; k < key; k = plusDays(k, 1)) if (k === s.from || occurs(s, k)) before++;
  return { ...rule, count: Math.max(1, count - before) };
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

/**
 * The old default week (tpl-0 … tpl-6) becomes ordinary weekly series. Each
 * keeps its id ("w" + block id) and start day, so weeks already filled stay
 * linked. Blocks it never got round to start on `firstDay`.
 */
export function adoptWeek(state: SeriesState, tpl: Block[][], firstDay: string): SeriesState {
  const { week = {}, weekFrom, ...st } = structuredClone(state);
  tpl.forEach((blocks, weekday) => {
    for (const b of blocks) {
      const id = `w${b.id}`;
      if (st.list.some((s) => s.id === id)) continue;
      st.list.push({
        id, title: b.title, color: b.color, start: b.start, end: b.end,
        from: week[id]?.from ?? maxKey(weekFrom ?? firstDay, firstDay),
        ...(b.notes ? { notes: b.notes } : {}), ...(b.url ? { url: b.url } : {}),
        rule: { freq: "week", every: 1, days: [weekday] },
      });
    }
  });
  return st;
}

export type Regen = { id: string; from: string; remove?: boolean };

/**
 * Bring repeating blocks up to date, up to `until`:
 *  1. take away untouched occurrences of changed series (from their change day);
 *  2. fill days that haven't been filled yet.
 * Returns the new state and the days that change. `today` is a day key.
 */
export function plan(
  state: SeriesState,
  get: (key: string) => Block[],
  today: string,
  until: string,
  regen: Regen[] = [],
): { state: SeriesState; updates: DayUpdates } {
  const st: SeriesState = structuredClone(state);
  const updates: DayUpdates = {};
  const day = (k: string) => updates[k] ?? get(k);
  void today;
  const todo = [...regen];

  // 1. take away untouched occurrences
  const all = st.list;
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

  // 2. fill
  for (const s of all) {
    const start = st.filled[s.id] ? plusDays(st.filled[s.id], 1) : s.from;
    const end = lastDay(s, until);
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
            ...extras(s),
          }];
    }
    st.filled[s.id] = end;
  }

  // forget series that have ended and been filled
  st.list = st.list.filter((s) => !s.until || s.until >= s.from);
  for (const id of Object.keys(st.filled)) if (!st.list.some((x) => x.id === id)) delete st.filled[id];
  return { state: st, updates };
}

/** Fields that make an occurrence "changed by hand" when they differ from before. */
export function changedByHand(prev: Block, next: Block): boolean {
  return prev.start !== next.start || prev.end !== next.end || prev.title !== next.title || prev.color !== next.color
    || (prev.notes ?? "") !== (next.notes ?? "") || (prev.url ?? "") !== (next.url ?? "")
    || (prev.location ?? "") !== (next.location ?? "")
    || prev.place?.lat !== next.place?.lat || prev.place?.lng !== next.place?.lng
    || (prev.travel ?? 0) !== (next.travel ?? 0) || (prev.travelBack ?? 0) !== (next.travelBack ?? 0);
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
