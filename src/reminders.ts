// Which reminders are coming up: pure, so it can be tested. Delivering them
// (browser, Windows/Mac app, phone) is in notify.ts.

import type { Block } from "./engine";
import { addDays, dateKey, fmtTime } from "./store";
import { blockTasks, type Task } from "./tasks";

/** Minutes before; 0 = when it starts; null = off. */
export type Lead = number | null;

/** Per device: you may want reminders on your phone but not on your PC. */
export type ReminderPrefs = {
  on: boolean;
  blocks: Lead;
  tasks: Lead;
  events: Lead;
  /** Morning list of what's due today, at this minute of the day; null = off. */
  summary: number | null;
  /** Tasks with a place, when arriving or leaving (iPhone and iPad). */
  places: boolean;
};

export const DEFAULT_PREFS: ReminderPrefs = { on: false, blocks: 5, tasks: 0, events: null, summary: 9 * 60, places: true };

export type Reminder = {
  /** Stable: the same block at the same time is the same reminder, so it fires once. */
  id: string;
  at: number;
  title: string;
  body: string;
  /** A task still open from an earlier day, reminding again. */
  again?: true;
};

export type TimedEvent = { id: string; title: string; start: Date; allDay: boolean };

const ahead = (lead: number) => (lead === 0 ? "Starting now" : `In ${lead} min`);
/** Before a block you travel to, what counts is when to leave. */
const aheadOfLeaving = (lead: number) => (lead === 0 ? "Time to leave" : `Leave in ${lead} min`);
const at = (day: Date, min: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, min).getTime();

/** Reminders for `days` days starting today, sorted, including ones that just passed. */
export function upcoming(
  prefs: ReminderPrefs,
  now: Date,
  blocksFor: (key: string) => Block[],
  tasks: Task[],
  events: TimedEvent[],
  days = 2,
): Reminder[] {
  if (!prefs.on) return [];
  const out: Reminder[] = [];
  const open = tasks.filter((t) => !t.done);
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));

  for (let i = 0; i < days; i++) {
    const day = addDays(now, i);
    const key = dateKey(day);

    if (prefs.blocks !== null) {
      const lead = prefs.blocks;
      const blocks = [...blocksFor(key)].sort((a, b) => a.start - b.start);
      blocks.forEach((b, j) => {
        // a block that carries straight on from one with the same name isn't a new start
        const prev = blocks[j - 1];
        const travel = b.travel ?? 0;
        if (!travel && prev && prev.end === b.start && prev.title.trim() && prev.title.trim() === b.title.trim()) return;
        const left = blockTasks(b, byId, key, now).filter((t) => !t.done).length;
        out.push({
          id: `b:${key}:${b.id}:${b.start}:${lead}${travel ? `:${travel}` : ""}`,
          at: at(day, b.start - travel - lead),
          title: b.title.trim() || "Untitled block",
          body: `${travel ? aheadOfLeaving(lead) : ahead(lead)} · ${fmtTime(b.start)} – ${fmtTime(b.end)}${b.location ? ` · ${b.location}` : ""}${left ? ` · ${left} ${left === 1 ? "task" : "tasks"}` : ""}`,
        });
      });
    }

    if (prefs.tasks !== null) {
      const lead = prefs.tasks;
      for (const t of open) {
        // one that's still open from an earlier day comes back at its time every day,
        // like it does on the plan (a daily routine you didn't tick off yesterday, say)
        if (!t.due || t.due > key || t.dueTime === undefined) continue;
        const late = t.due < key && !t.repeat ? " · overdue" : "";
        out.push({
          id: `t:${t.id}:${key}:${t.dueTime}:${lead}`,
          at: at(day, t.dueTime - lead),
          title: t.title,
          body: (lead === 0 ? `Due now · ${fmtTime(t.dueTime)}` : `Due in ${lead} min · ${fmtTime(t.dueTime)}`) + late,
          ...(t.due < key ? { again: true as const } : {}),
        });
      }
    }

    if (prefs.events !== null) {
      const lead = prefs.events;
      for (const e of events) {
        if (e.allDay || dateKey(e.start) !== key) continue;
        const min = e.start.getHours() * 60 + e.start.getMinutes();
        out.push({
          id: `e:${e.id}:${e.start.getTime()}:${lead}`,
          at: e.start.getTime() - lead * 60_000,
          title: e.title || "Event",
          body: `${ahead(lead)} · ${fmtTime(min)}`,
        });
      }
    }

    if (prefs.summary !== null) {
      // what's due that day (and anything still overdue)
      const due = open.filter((t) => t.due && t.due <= key);
      if (due.length) {
        const late = due.filter((t) => t.due! < key).length;
        const names = due.slice(0, 3).map((t) => t.title).join(", ") + (due.length > 3 ? ", …" : "");
        out.push({
          id: `s:${key}:${prefs.summary}`,
          at: at(day, prefs.summary),
          title: `${due.length} ${due.length === 1 ? "task" : "tasks"} due today${late ? ` (${late} overdue)` : ""}`,
          body: names,
        });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Which reminders to show now: their time has come since the last check (up to
 * `grace` late, e.g. the app was asleep), and they haven't been shown yet.
 */
export function due(list: Reminder[], now: number, shown: Record<string, number>, grace = 10 * 60_000): Reminder[] {
  return list.filter((r) => r.at <= now && r.at > now - grace && !(r.id in shown));
}

/**
 * The `max` reminders to hand a phone. Everything reminding for the first time
 * goes in before tasks reminding again, so a pile of overdue tasks doesn't
 * crowd out next week's plans.
 */
export function fit(list: Reminder[], max: number): Reminder[] {
  const first = list.filter((r) => !r.again).slice(0, max);
  const again = list.filter((r) => r.again).slice(0, max - first.length);
  return [...first, ...again].sort((a, b) => a.at - b.at);
}

/** A stable 31-bit number for a reminder id (phones want numeric notification ids). */
export function numericId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 1) || 1;
}

/**
 * The date to hand the notification plugin on iOS for a reminder at `t`.
 *
 * The plugin's iOS code (tauri-plugin-notification 2.8.1) reads the UTC time it
 * is sent as if it were local time, so a reminder would come late (or early) by
 * the time zone's offset: 5 hours in New York. Shift it so its UTC digits are the
 * local wall-clock time we mean. Android and desktop read it correctly.
 */
export function iosScheduleDate(t: number): Date {
  return new Date(t - new Date(t).getTimezoneOffset() * 60_000);
}
