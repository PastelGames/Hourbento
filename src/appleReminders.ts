// Importing open reminders from Apple Reminders as tasks (iPhone/iPad app only).
// A one-time copy: afterwards the two are independent. Each list becomes a #tag,
// and importing again skips reminders that were already brought in.

import { isIOS, isTauri } from "./platform";
import { newId } from "./store";
import type { Priority, Task } from "./tasks";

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
  const have = new Set(tasks.map((t) => t.source).filter(Boolean));
  const out: Task[] = [];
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
    out.push(t);
  }
  return out;
}
