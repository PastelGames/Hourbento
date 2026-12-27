// Layout engine: applies a drag (move / resize) to a day's blocks and resolves
// collisions in the direction of travel, like Obsidian Day Planner.
//
// - push:   neighbours in the way slide along (cascading).
// - shrink: neighbours in the way get shorter; once at minimum length they slide.
// - free:   nothing else moves; overlaps are allowed.
//
// Every call works from the snapshot taken at drag start, so dragging back
// restores neighbours to where they were.

export type Block = {
  id: string;
  title: string;
  start: number; // minutes from midnight
  end: number;
  color: string;
  notes?: string;
  url?: string;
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
  /** Let pushed neighbours run past the end of the day (see acrossDays, which moves them on). */
  spill?: boolean;
};
export const DEFAULT_BOUNDS: Bounds = { min: 15, dayStart: 0, dayEnd: 24 * 60 };

/** A fixed span (e.g. a calendar event) that pushed blocks flow around. */
export type Wall = { start: number; end: number };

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
    active.end = Math.max(orig.start + b.min, orig.end + edit.delta);
  } else {
    active.start = Math.min(orig.end - b.min, orig.start + edit.delta);
  }
  if (active.start < b.dayStart || active.end > b.dayEnd) return null;

  const out = new Map<string, Block>(snapshot.map((x) => [x.id, { ...x }]));
  out.set(active.id, active);

  if (mode !== "free") {
    const others = snapshot.filter((x) => x.id !== orig.id);
    if (active.end > orig.end) {
      // travelling down: resolve blocks that start at/after the original start
      pushDown(out, others.filter((x) => x.start >= orig.start), active.end, mode, b, fixed);
    } else if (active.start < orig.start) {
      // travelling up: resolve blocks that end at/before the original end
      pushUp(out, others.filter((x) => x.end <= orig.end), active.start, mode, b, fixed);
    }
  }
  return inBounds(snapshot.map((x) => out.get(x.id)!), b);
}

const inBounds = (blocks: Block[], b: Bounds) =>
  blocks.every((x) => x.start >= b.dayStart && (b.spill || x.end <= b.dayEnd)) ? blocks : null;

/** Push (or shrink) `list` downward so nothing starts before `cursor`, cascading. */
function pushDown(out: Map<string, Block>, list: Block[], cursor: number, mode: Mode, b: Bounds, fixed: Wall[]) {
  for (const o of [...list].sort((p, q) => p.start - q.start || p.end - q.end)) {
    if (o.start >= cursor) continue;
    const n = out.get(o.id)!;
    const walls = wallsFor(fixed, o);
    if (mode === "push") {
      n.start = fitDown(cursor, o.end - o.start, walls);
      n.end = n.start + (o.end - o.start);
    } else {
      // shrink from the top, starting after any wall in the way
      const s = clearDown(cursor, o.end, walls);
      if (o.end - s >= b.min) {
        n.start = s;
      } else {
        n.start = fitDown(s, b.min, walls);
        n.end = n.start + b.min;
      }
    }
    cursor = n.end;
  }
}

/** Mirror of pushDown: nothing in `list` may end after `cursor`. */
function pushUp(out: Map<string, Block>, list: Block[], cursor: number, mode: Mode, b: Bounds, fixed: Wall[]) {
  for (const o of [...list].sort((p, q) => q.end - p.end || q.start - p.start)) {
    if (o.end <= cursor) continue;
    const n = out.get(o.id)!;
    const walls = wallsFor(fixed, o);
    if (mode === "push") {
      n.end = fitUp(cursor, o.end - o.start, walls);
      n.start = n.end - (o.end - o.start);
    } else {
      const e = clearUp(o.start, cursor, walls);
      if (e - o.start >= b.min) {
        n.end = e;
      } else {
        n.end = fitUp(e, b.min, walls);
        n.start = n.end - b.min;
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
  pushDown(out, others.filter((x) => x.start >= block.start), block.end, mode, bounds, walls);
  pushUp(out, others.filter((x) => x.start < block.start), block.start, mode, bounds, walls);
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
  for (const o of [...others].sort((p, q) => p.start - q.start || p.end - q.end)) {
    // below every member that was above it, above the rest where it fits
    const above = movers.filter((m) => (m.was ?? m.now).start <= o.start);
    const below = movers.filter((m) => (m.was ?? m.now).start > o.start && !(m.was && m.was.start < o.end));
    const floor = Math.max(cursor, ...above.map((m) => m.now.end));
    if (o.start >= floor) continue;
    const avoid = [...wallsFor(walls, o), ...below.map((m) => m.now)].sort((p, q) => p.start - q.start || p.end - q.end);
    const n = { ...o };
    if (mode === "push") {
      n.start = fitDown(floor, o.end - o.start, avoid);
      n.end = n.start + (o.end - o.start);
    } else {
      const s = clearDown(floor, o.end, avoid);
      if (o.end - s >= b.min) {
        n.start = s;
      } else {
        n.start = fitDown(s, b.min, avoid);
        n.end = n.start + b.min;
      }
    }
    out.set(o.id, n);
    cursor = n.end;
  }
  return others.map((o) => out.get(o.id) ?? o);
}

/** The day upside down, so pushing up is pushing down. */
const flip = <T extends Wall>(x: T): T => ({ ...x, start: 0 - x.end, end: 0 - x.start });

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
  const delta = Math.min(bounds.dayEnd - Math.max(...all.map((x) => x.end)),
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
      const first = Math.min(...arrivals.map((x) => x.start));
      const movers = arrivals.map((now) => ({ was: null, now }));
      const walls = fixed[i] ?? [];
      const top = settleUp(others.filter((x) => x.start < first), [{ was: null, now: { ...arrivals[0], start: first, end: bounds.dayEnd } }], mode, bounds, walls);
      const rest = settleDown(others.filter((x) => x.start >= first), movers, mode, bounds, walls);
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

// ---------- pushing into the next day ----------

/**
 * Run an edit on consecutive `days`, moving neighbours it pushes past midnight
 * to the start of the next day, where they push in turn. A block is never split
 * over two days, and one that was shrunk on the way gets its length back.
 * `held` blocks (the ones being dragged) don't give way. If the pushing would
 * run past the last day given, the edit stops at the end of the day instead.
 * `edit` returns all the days; ones that don't change come back as the same array.
 */
export function acrossDays(
  days: Block[][],
  held: ReadonlySet<string>,
  mode: Mode,
  fixed: Wall[][],
  edit: (bounds: Bounds) => Block[][],
): Block[][] {
  if (mode === "free") return edit(DEFAULT_BOUNDS);
  return carryOver(edit({ ...DEFAULT_BOUNDS, spill: true }), days, held, mode, fixed) ?? edit(DEFAULT_BOUNDS);
}

function carryOver(edited: Block[][], before: Block[][], held: ReadonlySet<string>, mode: Mode, fixed: Wall[][]): Block[][] | null {
  const b = DEFAULT_BOUNDS;
  const length = new Map(before.flat().map((x) => [x.id, x.end - x.start]));
  const out = [...edited];
  for (let i = 0; i < out.length; i++) {
    const over = out[i].filter((x) => x.end > b.dayEnd).sort((p, q) => p.start - q.start || p.end - q.end);
    if (!over.length) continue;
    if (i + 1 === out.length) return null;
    out[i] = out[i].filter((x) => x.end <= b.dayEnd);

    const next = out[i + 1];
    const walls = [...(fixed[i + 1] ?? []), ...next.filter((x) => held.has(x.id))].sort((p, q) => p.start - q.start || p.end - q.end);
    let cursor = b.dayStart;
    const arrivals = over.map((o) => {
      const len = length.get(o.id) ?? o.end - o.start;
      const start = fitDown(cursor, len, walls);
      cursor = start + len;
      return { ...o, start, end: cursor };
    });
    const moved = new Map(next.map((x) => [x.id, { ...x }]));
    // anything that's over before the first one arrives can stay
    pushDown(moved, next.filter((x) => !held.has(x.id) && x.end > arrivals[0].start), cursor, mode, b, walls);
    out[i + 1] = [...next.map((x) => moved.get(x.id)!), ...arrivals];
  }
  return out;
}

export const snap = (minutes: number, to: number) => Math.round(minutes / to) * to;
