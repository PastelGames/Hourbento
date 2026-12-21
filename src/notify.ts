// Delivering reminders.
//
// - Browser and the Windows/Mac app: a timer checks every few seconds while the
//   app is open (minimised is fine) and shows the ones whose time has come.
// - iPhone/iPad/Android: the system can't run our timer once the app is closed,
//   so the next two days of reminders are handed to it ahead of time, and
//   re-handed whenever plans change or the app is opened.

import { useCallback, useEffect, useRef, useState } from "react";
import * as db from "./db";
import type { Block } from "./engine";
import { isIOS, isTauri } from "./platform";
import { DEFAULT_PREFS, due, iosScheduleDate, numericId, upcoming, type Reminder, type ReminderPrefs, type TimedEvent } from "./reminders";
import type { Task } from "./tasks";

const PREFS_KEY = "planner:notify";
const SHOWN_KEY = "planner:notified";
const SCHEDULED_KEY = "planner:notify-scheduled";

export type Permission = "granted" | "denied" | "default" | "unsupported";

/** A phone or tablet build, where reminders are scheduled with the system. */
export const isMobileApp = () =>
  isTauri() && (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export async function permission(): Promise<Permission> {
  if (isTauri()) {
    const n = await import("@tauri-apps/plugin-notification");
    return (await n.isPermissionGranted()) ? "granted" : "default";
  }
  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function askPermission(): Promise<Permission> {
  if (isTauri()) {
    const n = await import("@tauri-apps/plugin-notification");
    if (await n.isPermissionGranted()) return "granted";
    return (await n.requestPermission()) as Permission;
  }
  if (!("Notification" in window)) return "unsupported";
  return Notification.requestPermission();
}

/** Show one now. */
export async function show(r: Pick<Reminder, "id" | "title" | "body">) {
  if (isTauri()) {
    const n = await import("@tauri-apps/plugin-notification");
    n.sendNotification({ title: r.title, body: r.body });
    return;
  }
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const note = new Notification(r.title, { body: r.body, tag: r.id });
  note.onclick = () => { window.focus(); note.close(); };
}

/** Phones: replace what we handed the system before with this list. */
async function schedule(list: Reminder[]) {
  const n = await import("@tauri-apps/plugin-notification");
  const before: number[] = JSON.parse(localStorage.getItem(SCHEDULED_KEY) ?? "[]");
  if (before.length) await n.cancel(before);
  // iOS keeps at most 64 pending; leave room
  const next = list.filter((r) => r.at > Date.now()).slice(0, 60);
  for (const r of next) {
    const at = isIOS() ? iosScheduleDate(r.at) : new Date(r.at);
    n.sendNotification({ id: numericId(r.id), title: r.title, body: r.body, schedule: n.Schedule.at(at, false, true) });
  }
  localStorage.setItem(SCHEDULED_KEY, JSON.stringify(next.map((r) => numericId(r.id))));
}

function loadPrefs(): ReminderPrefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function useReminderPrefs() {
  const [prefs, setState] = useState(loadPrefs);
  const set = useCallback((p: ReminderPrefs) => {
    setState(p);
    localStorage.setItem(PREFS_KEY, JSON.stringify(p));
  }, []);
  return [prefs, set] as const;
}

const loadShown = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SHOWN_KEY) ?? "{}");
  } catch {
    return {};
  }
};

/** Mark everything already past as shown, so turning reminders on doesn't replay the last few minutes. */
export function markPastShown(list: Reminder[]) {
  const shown = loadShown();
  const now = Date.now();
  for (const r of list) if (r.at <= now) shown[r.id] = r.at;
  localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
}

/** Keep reminders going while the app runs. */
export function useReminders(prefs: ReminderPrefs, tasks: Task[], events: TimedEvent[]) {
  // the latest inputs, read by the timer without restarting it
  const input = useRef({ prefs, tasks, events });
  input.current = { prefs, tasks, events };

  const list = useCallback(
    () => upcoming(input.current.prefs, new Date(), (k) => db.read<Block[]>(k, []), input.current.tasks, input.current.events),
    [],
  );

  // browser / desktop: check every 15 seconds
  useEffect(() => {
    if (!prefs.on || isMobileApp()) return;
    const tick = () => {
      const now = Date.now();
      const shown = loadShown();
      const fire = due(list(), now, shown);
      if (!fire.length) return;
      for (const r of fire) {
        shown[r.id] = r.at;
        void show(r);
      }
      // forget ones older than two days
      for (const [id, t] of Object.entries(shown)) if (t < now - 2 * 86_400_000) delete shown[id];
      localStorage.setItem(SHOWN_KEY, JSON.stringify(shown));
    };
    tick();
    const timer = window.setInterval(tick, 15_000);
    // a sleeping laptop or a background tab can skip ticks; catch up when it's back
    const wake = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", wake);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", wake); };
  }, [prefs.on, list]);

  // phones: hand the system the next two days, again whenever something changes
  const { on, blocks, tasks: tLead, events: eLead, summary } = prefs;
  useEffect(() => {
    if (!isMobileApp()) return;
    let pendingRun = 0;
    const run = () => {
      window.clearTimeout(pendingRun);
      pendingRun = window.setTimeout(() => void schedule(on ? list() : []).catch(() => {}), 800);
    };
    run();
    const unsub = db.subscribe(run);
    const wake = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", wake);
    const timer = window.setInterval(run, 30 * 60_000);
    return () => { unsub(); document.removeEventListener("visibilitychange", wake); window.clearInterval(timer); window.clearTimeout(pendingRun); };
  }, [on, blocks, tLead, eLead, summary, list, tasks, events]);

  return list;
}
