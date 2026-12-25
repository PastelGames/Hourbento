// Steps: a block's own checklist, for routines ("Morning routine": stretch,
// water, meds). Unlike tasks they belong to the block: a repeating block gives
// every day a fresh, unticked copy, and a missed day never becomes overdue.

import type { Block, Step } from "./engine";
import { newId } from "./store";

const PRIO = /(^|\s)!([123])(?=\s|$)/g;

/** "Take meds !1" -> a step titled "Take meds", high priority. Empty: null. */
export function parseStep(text: string): Step | null {
  let priority: Step["priority"];
  for (const m of text.matchAll(PRIO)) priority = Number(m[2]) as Step["priority"];
  const title = text.replace(PRIO, " ").replace(/\s+/g, " ").trim();
  if (!title) return null;
  return priority ? { id: newId(), title, priority } : { id: newId(), title };
}

/** The same steps, unticked (what a series hands each new day). */
export const freshSteps = (steps: Step[]): Step[] => steps.map(({ done: _d, ...s }) => s);

/** Steps for a series made from this block, or nothing. */
export const seriesSteps = (b: Block): { steps?: Step[] } => (b.steps?.length ? { steps: freshSteps(b.steps) } : {});

/** Tick or untick one step of a block. */
export const toggleStep = (b: Block, id: string): Block =>
  ({ ...b, steps: b.steps?.map((s) => (s.id === id ? { ...s, done: !s.done } : s)) });

/** Same list (titles, priorities, order), ticks aside. */
export const sameSteps = (a: Step[] = [], b: Step[] = []): boolean =>
  a.length === b.length && a.every((s, i) => s.title === b[i].title && (s.priority ?? 0) === (b[i].priority ?? 0));

/** Next priority when tapping the flag: none, high, medium, low, none. */
export const nextPriority = (p?: Step["priority"]): Step["priority"] => (p === undefined ? 1 : p === 3 ? undefined : ((p + 1) as Step["priority"]));
