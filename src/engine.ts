// Layout engine: applies a drag (move / resize) to a day's blocks and resolves
// collisions in the direction of travel, like Obsidian Day Planner.
//
// - push:   neighbours in the way slide along (cascading).
// - shrink: neighbours in the way get shorter; once at minimum length they slide.
// - free:   nothing else moves; overlaps are allowed.
//
// Every call works from the snapshot taken at drag start, so dragging back
// restores neighbours to where they were.

import type { Located, Trip } from "./places";

export type Block = {
  id: string;
  title: string;
  start: number; // minutes from midnight
  end: number; // past 24 * 60 when it runs into the next day; it's kept on the day it starts
  color: string;
  notes?: string;
  url?: string;
  /** Where it is: an address, a place's name, or a link. */
  location?: string;
  /** The place on the map, when `location` was picked rather than typed. */
  place?: Located;
  /** Minutes to get there, just before it starts. */
  travel?: number;
  /** Minutes to get back, just after it ends. */
  travelBack?: number;
  /** Set when the travel time is an estimate, so it can be kept up to date. */
  trip?: Trip;
  /** Tasks attached to this block (see tasks.ts). */
  taskIds?: string[];
  /** An occurrence of a repeating block (see series.ts). */
  series?: string;
  /** That occurrence was moved or edited by hand, so series changes leave it alone. */
  edited?: boolean;
};

export type Mode = "push" | "shrink" | "free";
export type EditKind = "move" | "resize-start" | "resize-end";
export type Edit = { kind: EditKind; id: string; delta: number };

export type Bounds = {
  min: number;
  dayStart: number;
  dayEnd: number;
  /** Let pushed neighbours run past the start or end of the day (see acrossDays, which moves them on). */
  spill?: boolean;
};
export const DEFAULT_BOUNDS: Bounds = { min: 15, dayStart: 0, dayEnd: 24 * 60 };

/** A fixed span (e.g. a calendar event) that pushed blocks flow around. */
export type Wall = { start: number; end: number };

// ---------- travel ----------

/**
 * A block together with its travel, as far as that fits in the day. The rest of
 * the engine works on blocks widened like this, so travel takes up time as the
 * block itself does; `travel` and `travelBack` say how much of it is travel.
 */
export function widen(b: Block): Block {
  if (!b.travel && !b.travelBack) return b;
  const travel = Math.min(b.travel ?? 0, Math.max(0, b.start - DEFAULT_BOUNDS.dayStart));
  const travelBack = Math.min(b.travelBack ?? 0, b.end > DEFAULT_BOUNDS.dayEnd ? Infinity : DEFAULT_BOUNDS.dayEnd - b.end);
  return { ...b, start: b.start - travel, end: b.end + travelBack, travel, travelBack };
}

/** When a widened block itself starts and ends. Order goes by these: travel may overlap a neighbour. */
const first = (b: Block) => b.start + (b.travel ?? 0);
const last = (b: Block) => b.end - (b.travelBack ?? 0);

/** The shortest a widened block can get: only the block itself shrinks. */
const least = (o: Block, b: Bounds) => b.min + (o.travel ?? 0) + (o.travelBack ?? 0);

/**
 * Run `edit` on the days with every block widened by its travel, and give back
 * ordinary blocks. `added`: a block the edit puts in that isn't in `days`.
 * Days that don't change come back as the same array.
 */
export function withTravel(days: Block[][], edit: (widened: Block[][]) => Block[][], added?: Block): Block[][] {
  const own = new Map([...days.flat(), ...(added ? [added] : [])].map((b) => [b.id, b]));
  const wide = days.map((d) => (d.some((b) => b.travel || b.travelBack) ? d.map(widen) : d));
  return edit(wide).map((d, i) => {
    if (d === wide[i]) return days[i];
    return d.map((b) => {
      const o = own.get(b.id);
      if (!o || (!o.travel && !o.travelBack)) return b;
      return { ...b, start: first(b), end: last(b), travel: o.travel, travelBack: o.travelBack };
    });
  });
}

/**
 * Walls a block must avoid: ones it doesn't already overlap. A block that sits
 * on top of an event (placed there on purpose, or the event arrived later)
 * isn't flung past it the moment it's nudged.
 */
const wallsFor = (fixed: Wall[], o: Block) => fixed.filter((f) => !(f.start < o.end && f.end > o.start));

/** Earliest start >= `start` where `dur` minutes fit between walls (sorted by start). */
function fitDown(start: number, dur: number, walls: Wall[]) {
  for (const f of walls) {
    if (f.end <= start) continue;
    if (f.start >= start + dur) break;
    start = f.end;
  }
  return start;
}

/** Latest end <= `end` where `dur` minutes fit between walls. */
function fitUp(end: number, dur: number, walls: Wall[]) {
  for (let i = walls.length - 1; i >= 0; i--) {
    const f = walls[i];
    // Sorted by start, not end, so a long earlier wall can still reach here: no early break.
    if (f.start >= end || f.end <= end - dur) continue;
    end = f.start;
  }
  return end;
}

/** First start >= `start` such that [start, end) crosses no wall. */
function clearDown(start: number, end: number, walls: Wall[]) {
  for (const f of walls) if (f.start < end && f.end > start) start = Math.max(start, f.end);
  return start;
}

/** Last end <= `end` such that [start, end) crosses no wall. */
function clearUp(start: number, end: number, walls: Wall[]) {
  for (const f of walls) if (f.start < end && f.end > start) end = Math.min(end, f.start);
  return end;
}

function tryEdit(snapshot: Block[], edit: Edit, mode: Mode, b: Bounds, fixed: Wall[]): Block[] | null {
  const orig = snapshot.find((x) => x.id === edit.id);
  if (!orig) return snapshot;
  const active = { ...orig };
  if (edit.kind === "move") {
    active.start += edit.delta;
    active.end += edit.delta;
  } else if (edit.kind === "resize-end") {
    active.end = Math.max(orig.start + least(orig, b), orig.end + edit.delta);
  } else {
    active.start = Math.min(orig.end - least(orig, b), orig.start + edit.delta);
  }
  // one that already runs past midnight can keep doing so
  if (active.start < b.dayStart || (orig.end > b.dayEnd ? first(active) >= b.dayEnd : active.end > b.dayEnd)) return null;

  const out = new Map<string, Block>(snapshot.map((x) => [x.id, { ...x }]));
  out.set(active.id, active);

  if (mode !== "free") {
    const others = snapshot.filter((x) => x.id !== orig.id);
    if (active.end > orig.end) {
      // travelling down: resolve blocks that start at/after the original start
      pushDown(out, others.filter((x) => first(x) >= first(orig)), active.end, mode, b, fixed);
    } else if (active.start < orig.start) {
      // travelling up: resolve blocks that end at/before the original end
      pushUp(out, others.filter((x) => last(x) <= last(orig)), active.start, mode, b, fixed);
    }
  }
  return inBounds(snapshot.map((x) => out.get(x.id)!), b);
}

const inBounds = (blocks: Block[], b: Bounds) =>
  blocks.every((x) => b.spill || (x.start >= b.dayStart && x.end <= b.dayEnd)) ? blocks : null;

/** Push (or shrink) `list` downward so nothing starts before `cursor`, cascading. */
function pushDown(out: Map<string, Block>, list: Block[], cursor: number, mode: Mode, b: Bounds, fixed: Wall[]) {
  for (const o of [...list].sort((p, q) => first(p) - first(q) || p.end - q.end)) {
    if (o.start >= cursor) continue;
    const n = out.get(o.id)!;
    const walls = wallsFor(fixed, o);
    if (mode === "push") {
      n.start = fitDown(cursor, o.end - o.start, walls);
      n.end = n.start + (o.end - o.start);
    } else {
      // shrink from the top, starting after any wall in the way
      const s = clearDown(cursor, o.end, walls);
      if (o.end - s >= least(o, b)) {
        n.start = s;
      } else {
        n.start = fitDown(s, least(o, b), walls);
        n.end = n.start + least(o, b);
      }
    }
    cursor = n.end;
  }
}

/** Mirror of pushDown: nothing in `list` may end after `cursor`. */
function pushUp(out: Map<string, Block>, list: Block[], cursor: number, mode: Mode, b: Bounds, fixed: Wall[]) {
  for (const o of [...list].sort((p, q) => last(q) - last(p) || q.start - p.start)) {
    if (o.end <= cursor) continue;
    const n = out.get(o.id)!;
    const walls = wallsFor(fixed, o);
    if (mode === "push") {
      n.end = fitUp(cursor, o.end - o.start, walls);
      n.start = n.end - (o.end - o.start);
    } else {
      const e = clearUp(o.start, cursor, walls);
      if (e - o.start >= least(o, b)) {
        n.end = e;
      } else {
        n.end = fitUp(e, least(o, b), walls);
        n.start = n.end - least(o, b);
      }
    }
    cursor = n.start;
  }
}

/**
 * Drop a block into a day it didn't come from (moving between days). There's
 * no direction of travel, so neighbours that start at/after it are pushed down
 * and ones that start before it are pushed up. If that can't fit in the day,
 * the block is placed without pushing (it may overlap).
 */
export function insertBlock(
  snapshot: Block[],
  block: Block,
  mode: Mode,
  bounds: Bounds = DEFAULT_BOUNDS,
  fixed: Wall[] = [],
): Block[] {
  const others = snapshot.filter((x) => x.id !== block.id);
  const placed = [...others, block];
  if (mode === "free") return placed;
  const walls = [...fixed].sort((p, q) => p.start - q.start || p.end - q.end);
  const out = new Map<string, Block>(placed.map((x) => [x.id, { ...x }]));
  pushDown(out, others.filter((x) => first(x) >= first(block)), block.end, mode, bounds, walls);
  pushUp(out, others.filter((x) => first(x) < first(block)), block.start, mode, bounds, walls);
  return inBounds(placed.map((x) => out.get(x.id)!), bounds) ?? placed;
}

/**
 * Apply an edit. If it would push something off the day, the delta is pulled
 * back toward zero until everything fits. In push/shrink modes, neighbours
 * flow around `fixed` spans; the dragged block itself may go anywhere.
 */
export function applyEdit(
  snapshot: Block[],
  edit: Edit,
  mode: Mode,
  bounds: Bounds = DEFAULT_BOUNDS,
  fixed: Wall[] = [],
): Block[] {
  const walls = [...fixed].sort((p, q) => p.start - q.start || p.end - q.end);
  const step = edit.delta > 0 ? -1 : 1;
  for (let d = edit.delta; ; d += step) {
    const r = tryEdit(snapshot, { ...edit, delta: d }, mode, bounds, walls);
    if (r) return r;
    if (d === 0) return snapshot;
  }
}

// ---------- moving several blocks at once ----------

/** A block of the group: where it was (null if it comes from another day) and where it's going. */
type Mover = { was: Block | null; now: Block };

/** Push (or shrink) `others` down out of the group's way. The group itself never gives. */
function settleDown(others: Block[], movers: Mover[], mode: Mode, b: Bounds, walls: Wall[]): Block[] {
  let cursor = -Infinity;
  const out = new Map<string, Block>();
  for (const o of [...others].sort((p, q) => first(p) - first(q) || p.end - q.end)) {
    // below every member that was above it, above the rest where it fits
    const above = movers.filter((m) => first(m.was ?? m.now) <= first(o));
    const below = movers.filter((m) => first(m.was ?? m.now) > first(o) && !(m.was && m.was.start < o.end));
    const floor = Math.max(cursor, ...above.map((m) => m.now.end));
    if (o.start >= floor) continue;
    const avoid = [...wallsFor(walls, o), ...below.map((m) => m.now)].sort((p, q) => p.start - q.start || p.end - q.end);
    const n = { ...o };
    if (mode === "push") {
      n.start = fitDown(floor, o.end - o.start, avoid);
      n.end = n.start + (o.end - o.start);
    } else {
      const s = clearDown(floor, o.end, avoid);
      if (o.end - s >= least(o, b)) {
        n.start = s;
      } else {
        n.start = fitDown(s, least(o, b), avoid);
        n.end = n.start + least(o, b);
      }
    }
    out.set(o.id, n);
    cursor = n.end;
  }
  return others.map((o) => out.get(o.id) ?? o);
}

/** The day upside down, so pushing up is pushing down. */
const flip = <T extends Wall>(x: T): T => ({ ...x, start: 0 - x.end, end: 0 - x.start, ...flipTravel(x) });

/** Upside down, the way there comes after and the way back before. */
const flipTravel = ({ travel, travelBack }: Partial<Block>) => (travel || travelBack ? { travel: travelBack, travelBack: travel } : {});

function settleUp(others: Block[], movers: Mover[], mode: Mode, b: Bounds, walls: Wall[]): Block[] {
  const flipped = movers.map((m) => ({ was: m.was && flip(m.was), now: flip(m.now) }));
  return settleDown(others.map(flip), flipped, mode, b, walls.map(flip)).map(flip);
}

/**
 * Move several blocks together, on one day or across the days shown: all by the
 * same number of minutes and days, keeping their spacing. Neighbours make way as
 * for a single block. The move is cut short where the group (or, within a day,
 * something it pushes) would leave the day or the days given. Days that don't
 * change come back as the same array.
 */
export function moveGroup(
  days: Block[][],
  ids: ReadonlySet<string>,
  move: { delta: number; days: number },
  mode: Mode,
  bounds: Bounds = DEFAULT_BOUNDS,
  fixed: Wall[][] = [],
): Block[][] {
  const groups = days.map((d) => d.filter((x) => ids.has(x.id)));
  const all = groups.flat();
  if (!all.length) return days;
  const used = groups.flatMap((g, i) => (g.length ? [i] : []));
  const shift = Math.min(days.length - 1 - used[used.length - 1], Math.max(-used[0], move.days));
  // ones that already run past midnight can keep doing so
  const room = (x: Block) => (x.end > bounds.dayEnd ? Math.max(0, bounds.dayEnd - bounds.min - first(x)) : bounds.dayEnd - x.end);
  const delta = Math.min(...all.map(room),
    Math.max(bounds.dayStart - Math.min(...all.map((x) => x.start)), move.delta));
  const by = (x: Block, d: number): Block => ({ ...x, start: x.start + d, end: x.end + d });

  if (shift !== 0) {
    return days.map((day, i) => {
      const arrivals = (groups[i - shift] ?? []).map((x) => by(x, delta));
      if (!arrivals.length && !groups[i].length) return day;
      const others = day.filter((x) => !ids.has(x.id));
      const placed = [...others, ...arrivals];
      if (mode === "free" || !arrivals.length) return placed;
      // no direction of travel: what starts before the group goes up, the rest down
      const edge = Math.min(...arrivals.map((x) => x.start));
      const lead = Math.min(...arrivals.map(first));
      const movers = arrivals.map((now) => ({ was: null, now }));
      const walls = fixed[i] ?? [];
      const top = settleUp(others.filter((x) => first(x) < lead), [{ was: null, now: { ...arrivals[0], start: edge, end: bounds.dayEnd, travel: 0, travelBack: 0 } }], mode, bounds, walls);
      const rest = settleDown(others.filter((x) => first(x) >= lead), movers, mode, bounds, walls);
      return inBounds([...top, ...rest, ...arrivals], bounds) ?? placed;
    });
  }

  const at = (d: number): Block[][] | null => {
    const out: Block[][] = [];
    for (const [i, day] of days.entries()) {
      if (!groups[i].length) { out.push(day); continue; }
      const movers = groups[i].map((was) => ({ was, now: by(was, d) }));
      let others = day.filter((x) => !ids.has(x.id));
      if (mode !== "free") others = (d > 0 ? settleDown : settleUp)(others, movers, mode, bounds, fixed[i] ?? []);
      const placed = new Map([...others, ...movers.map((m) => m.now)].map((x) => [x.id, x]));
      const next = inBounds(day.map((x) => placed.get(x.id)!), bounds);
      if (!next) return null;
      out.push(next);
    }
    return out;
  };
  for (let d = delta; d !== 0; d -= Math.sign(d)) {
    const r = at(d);
    if (r) return r;
  }
  return days;
}

// ---------- pushing into the next or previous day ----------

/**
 * Run an edit on consecutive `days`, moving neighbours it pushes past midnight
 * to the start of the next day (or, pushed up, the end of the previous one),
 * where they push in turn. Pushing never splits a block over two days, and one that
 * was shrunk on the way gets its length back. A block that already runs past midnight
 * stays on its day until its start is pushed over, and the next day keeps clear of it.
 * `held` blocks (the ones being dragged) don't give way. If the pushing would
 * run past the days given, the edit stops at the edge of the day instead.
 * `edit` gets the walls to use, and returns all the days; ones that don't change come back as the same array.
 */
export function acrossDays(
  days: Block[][],
  held: ReadonlySet<string>,
  mode: Mode,
  fixed: Wall[][],
  edit: (bounds: Bounds, walls: Wall[][]) => Block[][],
): Block[][] {
  if (mode === "free") return edit(DEFAULT_BOUNDS, fixed);
  // what runs over from the day before is in the way too
  const withTails = (ds: Block[][], skip?: ReadonlySet<string>) =>
    ds.map((_, i) => [...(fixed[i] ?? []), ...tails(ds[i - 1] ?? []).filter((t) => !skip?.has(t.id))]);
  const walls = withTails(days, held);
  const down = carryDown(edit({ ...DEFAULT_BOUNDS, spill: true }, walls), days, held, mode, fixed, true);
  return (down && carryUp(down, days, held, mode, withTails(down))) ?? edit(DEFAULT_BOUNDS, walls);
}

/** What of a day's blocks runs into the next day, as the next day sees it. */
export const tails = (day: Block[]): Block[] =>
  day.filter((x) => x.end > DEFAULT_BOUNDS.dayEnd).map((x) => ({ ...x, start: 0, end: x.end - DEFAULT_BOUNDS.dayEnd, travel: undefined }));

/** The days in reverse, each upside down, so carrying up is carrying down. */
const flipDays = <T extends Wall>(days: T[][]): T[][] =>
  days.map((d) => d.map((x) => ({ ...x, start: DEFAULT_BOUNDS.dayEnd - x.end, end: DEFAULT_BOUNDS.dayEnd - x.start, ...flipTravel(x) }))).reverse();

function carryUp(edited: Block[][], before: Block[][], held: ReadonlySet<string>, mode: Mode, fixed: Wall[][]): Block[][] | null {
  const flipped = flipDays(edited);
  const walls = flipDays(edited.map((_, i) => fixed[i] ?? []));
  const r = carryDown(flipped, before, held, mode, walls, false);
  if (!r) return null;
  const back = flipDays(r);
  const last = r.length - 1;
  return edited.map((d, i) => (r[last - i] === flipped[last - i] ? d : back[i]));
}

/** `overnight`: blocks that ran past midnight before, or are held, may still do so. */
function carryDown(edited: Block[][], before: Block[][], held: ReadonlySet<string>, mode: Mode, fixed: Wall[][], overnight: boolean): Block[][] | null {
  const b = DEFAULT_BOUNDS;
  const length = new Map(before.flat().map((x) => [x.id, x.end - x.start]));
  const ran = new Set(before.flat().filter((x) => x.end > b.dayEnd).map((x) => x.id));
  const out = [...edited];
  for (let i = 0; i < out.length; i++) {
    const past = out[i].filter((x) => x.end > b.dayEnd).sort((p, q) => first(p) - first(q) || p.end - q.end);
    const stay = past.filter((x) => overnight && (ran.has(x.id) || held.has(x.id)) && first(x) < b.dayEnd);
    const over = past.filter((x) => !stay.includes(x));
    // one that now runs further into the next day pushes there too
    const grew = stay.some((x) => x.end > (before[i].find((o) => o.id === x.id)?.end ?? 0));
    if (!over.length && !grew) continue;
    if (i + 1 === out.length) return null;
    if (over.length) out[i] = out[i].filter((x) => !over.includes(x));

    const next = out[i + 1];
    const walls = [...(fixed[i + 1] ?? []), ...next.filter((x) => held.has(x.id))].sort((p, q) => p.start - q.start || p.end - q.end);
    let cursor = Math.max(b.dayStart, ...stay.map((x) => x.end - b.dayEnd));
    const arrivals = over.map((o) => {
      const len = length.get(o.id) ?? o.end - o.start;
      const start = fitDown(cursor, len, walls);
      cursor = start + len;
      return { ...o, start, end: cursor };
    });
    const moved = new Map(next.map((x) => [x.id, { ...x }]));
    // anything that's over before the first one arrives can stay
    pushDown(moved, next.filter((x) => !held.has(x.id) && (grew || x.end > arrivals[0].start)), cursor, mode, b, walls);
    out[i + 1] = [...next.map((x) => moved.get(x.id)!), ...arrivals];
  }
  return out;
}

// ---------- moving freely, over midnight too ----------

/**
 * Move or resize blocks without touching the others. They may run over midnight:
 * such a block is kept on the day it starts. `view` is the range of days on screen;
 * part of every moved block stays in it. `days` in the edit is how many columns over
 * the pointer is. Days that don't change come back as the same array.
 */
export function moveFreely(
  days: Block[][],
  ids: ReadonlySet<string>,
  edit: { kind: EditKind; delta: number; days: number },
  view: { from: number; to: number },
): Block[][] {
  const { min, dayEnd: DAY } = DEFAULT_BOUNDS;
  // minutes from the start of the first day
  const all = days.flatMap((d, i) => d.filter((x) => ids.has(x.id)).map((b) => ({ b, day: i, start: i * DAY + b.start, end: i * DAY + b.end })));
  if (!all.length) return days;
  const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  let to: (x: (typeof all)[number]) => { start: number; end: number };
  if (edit.kind === "move") {
    const cols = all.map((x) => within(x.day, view.from, view.to - 1));
    const shift = within(edit.days, view.from - Math.min(...cols), view.to - 1 - Math.max(...cols));
    const by = within(edit.delta + shift * DAY,
      view.from * DAY + min - Math.min(...all.map((x) => x.end)),
      view.to * DAY - min - Math.max(...all.map((x) => x.start)));
    to = (x) => ({ start: x.start + by, end: x.end + by });
  } else if (edit.kind === "resize-end") {
    // the pointer drifting into another column only counts when the edge makes sense there
    to = ({ start, end }) => {
      let e = end + edit.delta;
      if (edit.days > 0 && e < start + min) e += DAY;
      else if (edit.days < 0 && e - DAY >= start + min) e -= DAY;
      return { start, end: within(e, start + min, start + DAY) };
    };
  } else {
    to = ({ start, end }) => {
      let s = start + edit.delta;
      if (edit.days < 0 && s > end - min) s -= DAY;
      else if (edit.days > 0 && s + DAY <= end - min) s += DAY;
      return { start: within(s, end - DAY, end - min), end };
    };
  }
  const out = [...days];
  for (const x of all) {
    const { start, end } = to(x);
    if (start === x.start && end === x.end) continue;
    const day = within(Math.floor(start / DAY), 0, days.length - 1);
    const next: Block = { ...x.b, start: start - day * DAY, end: end - day * DAY };
    if (day === x.day) out[day] = out[day].map((o) => (o.id === next.id ? next : o));
    else {
      out[x.day] = out[x.day].filter((o) => o.id !== next.id);
      out[day] = [...out[day], next];
    }
  }
  return out;
}

export const snap = (minutes: number, to: number) => Math.round(minutes / to) * to;
