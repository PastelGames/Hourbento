// Layout engine: applies a drag (move / resize) to a day's blocks and resolves
// collisions in the direction of travel, like Obsidian Day Planner.
//
// - push:   neighbours in the way slide along (cascading).
// - shrink: neighbours in the way get shorter; once at minimum length they slide.
// - free:   nothing else moves; overlaps are allowed.
//
// Every call works from the snapshot taken at drag start, so dragging back
// restores neighbours to where they were.

/** A step of a block's checklist ("routine"): ticked per day, not a task. */
export type Step = {
  id: string;
  title: string;
  /** 1 high, 2 medium, 3 low (as for tasks). */
  priority?: 1 | 2 | 3;
  done?: boolean;
};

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
  /** Its own checklist; a repeating block starts each day with them unticked. */
  steps?: Step[];
  /** An occurrence of a repeating block (see series.ts). */
  series?: string;
  /** That occurrence was moved or edited by hand, so series changes leave it alone. */
  edited?: boolean;
};

export type Mode = "push" | "shrink" | "free";
export type EditKind = "move" | "resize-start" | "resize-end";
export type Edit = { kind: EditKind; id: string; delta: number };

export type Bounds = { min: number; dayStart: number; dayEnd: number };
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
  blocks.every((x) => x.start >= b.dayStart && x.end <= b.dayEnd) ? blocks : null;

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

export const snap = (minutes: number, to: number) => Math.round(minutes / to) * to;
