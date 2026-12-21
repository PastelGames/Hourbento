// Importing open reminders from Apple Reminders as tasks (iPhone/iPad app only).
// A one-time copy: afterwards the two are independent. Each list becomes a #tag,
// and importing again skips reminders that were already brought in.

import { isIOS, isTauri } from "./platform";
import { dateKey, newId } from "./store";
import type { Priority, Repeat, Task } from "./tasks";

/** What the native side returns for one open reminder. */
export type AppleReminder = {
  id: string;
  title: string;
  list: string;
  /** EventKit: 0 = none, 1–4 high, 5 medium, 6–9 low. */
  priority: number;
  notes?: string;
  url?: string;
  /** "2026-12-28" */
  due?: string;
  /** Minutes from midnight. */
  dueTime?: number;
  repeats?: AppleRepeat;
};

export type AppleRepeat = {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  /** Weekly: 1 = Sunday … 7 = Saturday. */
  days?: number[];
  /** Has parts Hourbento can't express (days of the month, "2nd Monday", an end date). */
  specific: boolean;
};

export const canImportReminders = () => isTauri() && isIOS();

/** Asks for access the first time, then reads every open reminder. */
export async function fetchOpenReminders(): Promise<AppleReminder[]> {
  const { invoke } = await import("@tauri-apps/api/core");
  const res = await invoke<{ reminders: AppleReminder[] }>("plugin:apple-reminders|fetch_open");
  return res.reminders;
}

export const sourceId = (r: Pick<AppleReminder, "id">) => `apple:${r.id}`;

/** "Groceries & Home" -> "groceries-home": what fits in a #tag. */
export function listTag(list: string): string {
  return list
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function priorityOf(p: number): Priority | undefined {
  if (p >= 1 && p <= 4) return 1;
  if (p === 5) return 2;
  if (p >= 6 && p <= 9) return 3;
  return undefined;
}

const MON_FRI = [2, 3, 4, 5, 6];

/**
 * The nearest Hourbento repeat. `exact` is false when the reminder's rule says
 * more than Hourbento can (e.g. "Tue and Thu", "2nd Monday", "until June").
 */
export function repeatOf(r: AppleRepeat): { repeat: Repeat; exact: boolean } {
  const every = Math.max(1, Math.round(r.interval) || 1);
  if (r.frequency === "daily") return { repeat: { every, unit: "day" }, exact: !r.specific };
  if (r.frequency === "monthly") return { repeat: { every, unit: "month" }, exact: !r.specific };
  if (r.frequency === "yearly") return { repeat: { every, unit: "year" }, exact: !r.specific };
  const days = [...new Set(r.days ?? [])].sort();
  if (every === 1 && days.length === 5 && days.every((d, i) => d === MON_FRI[i])) {
    return { repeat: { every: 1, unit: "weekday" }, exact: !r.specific };
  }
  return { repeat: { every, unit: "week" }, exact: !r.specific && days.length <= 1 };
}

export type ListSummary = { list: string; tag: string; total: number; fresh: number };

/** The lists, with how many reminders each has and how many aren't imported yet. */
export function summarize(reminders: AppleReminder[], tasks: Task[]): ListSummary[] {
  const have = new Set(tasks.map((t) => t.source).filter(Boolean));
  const by = new Map<string, ListSummary>();
  for (const r of reminders) {
    if (!r.title.trim()) continue;
    const s = by.get(r.list) ?? { list: r.list, tag: listTag(r.list), total: 0, fresh: 0 };
    s.total++;
    if (!have.has(sourceId(r))) s.fresh++;
    by.set(r.list, s);
  }
  return [...by.values()].sort((a, b) => a.list.localeCompare(b.list));
}

/** New tasks for the reminders in `lists` that haven't been imported yet. */
export function toTasks(reminders: AppleReminder[], lists: Set<string>, tasks: Task[], now = Date.now()): Task[] {
  return plan(reminders, lists, tasks, now).tasks;
}

/** As toTasks, plus the titles of repeating ones whose repeat had to be simplified. */
export function plan(reminders: AppleReminder[], lists: Set<string>, tasks: Task[], now = Date.now()) {
  const have = new Set(tasks.map((t) => t.source).filter(Boolean));
  const out: Task[] = [];
  const simplified: string[] = [];
  for (const r of reminders) {
    const title = r.title.replace(/\s+/g, " ").trim();
    if (!title || !lists.has(r.list) || have.has(sourceId(r))) continue;
    have.add(sourceId(r));
    const tag = listTag(r.list);
    const t: Task = { id: newId(), title, done: false, tags: tag ? [tag] : [], created: now, source: sourceId(r) };
    const p = priorityOf(r.priority);
    if (p) t.priority = p;
    if (r.notes?.trim()) t.notes = r.notes.trim();
    if (r.url) t.url = r.url;
    if (r.due) {
      t.due = r.due;
      if (r.dueTime !== undefined) t.dueTime = r.dueTime;
    }
    if (r.repeats) {
      const { repeat, exact } = repeatOf(r.repeats);
      t.repeat = repeat;
      // a repeat counts from the due date, so it needs one (as when you set it in the app)
      if (!t.due) t.due = dateKey(new Date(now));
      if (!exact) simplified.push(title);
    }
    out.push(t);
  }
  return { tasks: out, simplified };
}

/**
 * Tasks imported before repeats were read: the open, non-repeating ones whose
 * reminder repeats, updated with that repeat (and a due date if they had none).
 */
export function addMissingRepeats(reminders: AppleReminder[], tasks: Task[], now = Date.now()): Task[] {
  const bySource = new Map(reminders.filter((r) => r.repeats).map((r) => [sourceId(r), r]));
  const out: Task[] = [];
  for (const t of tasks) {
    const r = t.source ? bySource.get(t.source) : undefined;
    if (!r || t.done || t.repeat) continue;
    out.push({ ...t, repeat: repeatOf(r.repeats!).repeat, due: t.due ?? r.due ?? dateKey(new Date(now)) });
  }
  return out;
}
