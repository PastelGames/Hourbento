// The default week: one list of blocks per weekday, saved in the block store
// under the keys "tpl-0" (Sunday) … "tpl-6" (Saturday), so the normal week
// view can edit it like any other week.

import type { Block } from "./engine";
import { dateKey, newId, type DayUpdates } from "./store";
import { unlinked } from "./series";

export const tplKey = (weekday: number) => `tpl-${weekday}`;
export const isTplKey = (key: string) => key.startsWith("tpl-");

type Get = (key: string) => Block[];

/**
 * How to apply the template to some dates:
 *  - "fill":    only days that have no blocks yet get the template's blocks;
 *  - "replace": every day's blocks are replaced by the template's.
 * Template days with no blocks leave the date alone in both cases.
 * Returns only the days that change.
 */
export function applyTemplate(dates: Date[], get: Get, how: "fill" | "replace"): DayUpdates {
  const out: DayUpdates = {};
  for (const d of dates) {
    const tpl = get(tplKey(d.getDay()));
    if (tpl.length === 0) continue;
    const key = dateKey(d);
    if (how === "fill" && get(key).length > 0) continue;
    out[key] = tpl.map(({ taskIds: _t, ...b }) => ({ ...b, id: newId() })); // tasks are one-offs, not part of the template
  }
  return out;
}

/** The template made from what's planned on these dates (replaces the whole template). */
export function captureWeek(dates: Date[], get: Get): DayUpdates {
  const out: DayUpdates = {};
  for (const d of dates) out[tplKey(d.getDay())] = get(dateKey(d)).map(({ taskIds: _t, ...b }) => ({ ...unlinked(b), id: newId() }));
  return out;
}

export function templateIsEmpty(get: Get) {
  return [0, 1, 2, 3, 4, 5, 6].every((w) => get(tplKey(w)).length === 0);
}
