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
};

export type Mode = "push" | "shrink" | "free";
export type EditKind = "move" | "resize-start" | "resize-end";
export type Edit = { kind: EditKind; id: string; delta: number };

export type Bounds = { min: number; dayStart: number; dayEnd: number };
export const DEFAULT_BOUNDS: Bounds = { min: 15, dayStart: 0, dayEnd: 24 * 60 };

function tryEdit(snapshot: Block[], edit: Edit, mode: Mode, b: Bounds): Block[] | null {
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
    if (active.end > orig.end) {
      // travelling down: resolve blocks that start at/after the original start
      const below = snapshot
        .filter((x) => x.id !== orig.id && x.start >= orig.start)
        .sort((p, q) => p.start - q.start || p.end - q.end);
      let cursor = active.end;
      for (const o of below) {
        if (o.start >= cursor) continue;
        const n = out.get(o.id)!;
        if (mode === "push") {
          const shift = cursor - o.start;
          n.start = o.start + shift;
          n.end = o.end + shift;
        } else if (o.end - cursor >= b.min) {
          n.start = cursor;
        } else {
          n.start = cursor;
          n.end = cursor + b.min;
        }
        cursor = n.end;
      }
    } else if (active.start < orig.start) {
      // travelling up: resolve blocks that end at/before the original end
      const above = snapshot
        .filter((x) => x.id !== orig.id && x.end <= orig.end)
        .sort((p, q) => q.end - p.end || q.start - p.start);
      let cursor = active.start;
      for (const o of above) {
        if (o.end <= cursor) continue;
        const n = out.get(o.id)!;
        if (mode === "push") {
          const shift = o.end - cursor;
          n.start = o.start - shift;
          n.end = o.end - shift;
        } else if (cursor - o.start >= b.min) {
          n.end = cursor;
        } else {
          n.end = cursor;
          n.start = cursor - b.min;
        }
        cursor = n.start;
      }
    }
  }

  const result = snapshot.map((x) => out.get(x.id)!);
  for (const x of result) {
    if (x.start < b.dayStart || x.end > b.dayEnd) return null;
  }
  return result;
}

/**
 * Apply an edit. If it would push something off the day, the delta is pulled
 * back toward zero until everything fits.
 */
export function applyEdit(
  snapshot: Block[],
  edit: Edit,
  mode: Mode,
  bounds: Bounds = DEFAULT_BOUNDS,
): Block[] {
  const step = edit.delta > 0 ? -1 : 1;
  for (let d = edit.delta; ; d += step) {
    const r = tryEdit(snapshot, { ...edit, delta: d }, mode, bounds);
    if (r) return r;
    if (d === 0) return snapshot;
  }
}

export const snap = (minutes: number, to: number) => Math.round(minutes / to) * to;
