// Undo and redo for time blocks, tasks and repeats.
//
// Every save goes through db.write, which reports it here with the value from
// before. Saves made in one go (a repeating task ticked off, several tasks
// changed at once) are one step. Undoing puts back only the blocks a step
// touched, not the whole day, so changes that came in meanwhile (another
// device, repeats filling in) stay. Kept in memory only.

import { useEffect, useState } from "react";
import * as db from "./db";
import type { Block } from "./engine";
import type { SeriesState } from "./series";

type Change = { before: unknown; after: unknown };
type Step = Map<string, Change>;

const MAX = 100;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const undoable = (k: string) => DAY.test(k) || k.startsWith("task-") || k === "series";
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

let past: Step[] = [];
let future: Step[] = [];
let current: Step | null = null; // still collecting
let quiet = 0;
let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; listeners.forEach((l) => l()); };

/** Save without making an undo step (things the app does by itself). */
export function silently(fn: () => void) {
  quiet++;
  try { fn(); } finally { quiet--; }
}

function closeStep() {
  const s = current;
  current = null;
  if (!s) return;
  for (const [k, c] of s) if (same(c.before, c.after)) s.delete(k);
  if (!s.size) return;
  past = [...past, s].slice(-MAX);
  future = [];
  changed();
}

db.onWrite((key, before, after) => {
  if (quiet || !undoable(key)) return;
  if (!current) {
    current = new Map();
    setTimeout(closeStep, 0);
  }
  const c = current.get(key);
  current.set(key, { before: c ? c.before : before, after });
});
db.onClear(() => { past = []; future = []; current = null; changed(); });

/** Take a day from `from` to `to`, leaving blocks alone that changed since. */
function mergeDay(now: Block[], from: Block[], to: Block[]): Block[] {
  if (same(now, from)) return to;
  const f = new Map(from.map((b) => [b.id, b]));
  const t = new Map(to.map((b) => [b.id, b]));
  const out: Block[] = [];
  for (const b of now) {
    if (!same(b, f.get(b.id))) out.push(b); // changed since, or new
    else if (t.has(b.id)) out.push(t.get(b.id)!);
  }
  for (const b of to) if (!f.has(b.id) && !out.some((x) => x.id === b.id)) out.push(b);
  return out;
}

function mergeSeries(now: SeriesState, from: SeriesState, to: SeriesState): SeriesState {
  const ids = new Set([...from.list, ...to.list].map((s) => s.id));
  const filled = { ...now.filled };
  // going back to an earlier "filled up to" is fine: days are only filled where one is missing
  for (const id of new Set([...Object.keys(from.filled), ...Object.keys(to.filled)])) {
    if (from.filled[id] === to.filled[id]) continue;
    if (to.filled[id]) filled[id] = to.filled[id]; else delete filled[id];
  }
  return { ...now, list: [...now.list.filter((s) => !ids.has(s.id)), ...to.list], filled };
}

/** A series that's gone: also take away occurrences filled in after the step. */
function dropOccurrences(gone: Set<string>) {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)?.slice("planner:".length) ?? "");
  for (const k of keys.filter((x) => DAY.test(x))) {
    const blocks = db.read<Block[]>(k, []);
    const left = blocks.filter((b) => !b.series || !gone.has(b.series) || b.edited);
    if (left.length !== blocks.length) db.write(k, left);
  }
}

function apply(step: Step, dir: "undo" | "redo") {
  silently(() => {
    for (const [k, c] of step) {
      const [from, to] = dir === "undo" ? [c.after, c.before] : [c.before, c.after];
      const now = db.read<unknown>(k, null);
      if (DAY.test(k)) {
        db.write(k, mergeDay((now ?? []) as Block[], (from ?? []) as Block[], (to ?? []) as Block[]));
      } else if (k === "series") {
        const empty: SeriesState = { list: [], filled: {} };
        const [f, t] = [(from ?? empty) as SeriesState, (to ?? empty) as SeriesState];
        db.write(k, mergeSeries((now ?? empty) as SeriesState, f, t));
        const gone = new Set(f.list.map((s) => s.id).filter((id) => !t.list.some((s) => s.id === id)));
        if (gone.size) dropOccurrences(gone);
      } else if (same(now, from)) {
        // a task that didn't exist yet: a deleted marker, so that syncs too
        db.write(k, to ?? { id: k.slice("task-".length), deleted: true });
        if (to == null) c.before = db.read(k, null); // so redo recognises it
      }
    }
  });
}

/** The days a step touched, for showing them. */
const daysOf = (s: Step) => [...s.keys()].filter((k) => DAY.test(k)).sort();

/** Undo the last step. Returns the days it changed, or null if there was nothing to undo. */
export function undo(): string[] | null {
  closeStep();
  const s = past[past.length - 1];
  if (!s) return null;
  past = past.slice(0, -1);
  apply(s, "undo");
  future = [...future, s];
  changed();
  return daysOf(s);
}

export function redo(): string[] | null {
  closeStep();
  const s = future[future.length - 1];
  if (!s) return null;
  future = future.slice(0, -1);
  apply(s, "redo");
  past = [...past, s];
  changed();
  return daysOf(s);
}

const SHOW_MS = 8000;

/**
 * Undo for the app: Ctrl/Cmd+Z, Shift+Ctrl/Cmd+Z or Ctrl+Y, and whether to show
 * the Undo button (for a while after each change). `show` gets the days that changed.
 */
export function useUndo(show: (days: string[]) => void) {
  const [recent, setRecent] = useState(false);
  const [, redraw] = useState(0);
  useEffect(() => {
    let t = 0;
    const l = () => {
      redraw(version);
      setRecent(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setRecent(false), SHOW_MS);
    };
    listeners.add(l);
    return () => { listeners.delete(l); window.clearTimeout(t); };
  }, []);

  const run = (fn: () => string[] | null) => { const days = fn(); if (days) show(days); };
  const doUndo = () => run(undo);
  const doRedo = () => run(redo);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const again = (k === "z" && e.shiftKey) || (k === "y" && !e.shiftKey);
      if (k !== "z" && !again) return;
      // sheets and forms have their own unsaved text; typing keeps the usual text undo
      if (document.querySelector(".scrim")) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el?.closest(".task-edit")) return;
      const field = el?.closest<HTMLInputElement>("input, textarea, select");
      // the "new task" field right after adding one is empty: undo the adding
      if (field && (field.value || !recent)) return;
      e.preventDefault();
      if (again) doRedo(); else doUndo();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  return { visible: recent && past.length + future.length > 0, canUndo: past.length > 0, canRedo: future.length > 0, undo: doUndo, redo: doRedo };
}
