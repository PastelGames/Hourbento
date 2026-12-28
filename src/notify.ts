// Delivering reminders.
//
// - Browser and the Windows/Mac app: a timer checks every few seconds while the
//   app is open (minimised is fine) and shows the ones whose time has come.
// - iPhone/iPad/Android: the system can't run our timer once the app is closed,
//   so the next week of reminders is handed to it ahead of time, and
//   re-handed whenever plans change or the app is opened.

import { useCallback, useEffect, useRef, useState } from "react";
import * as db from "./db";
import type { Block } from "./engine";
import { isIOS, isTauri } from "./platform";
import { DEFAULT_PREFS, due, fit, iosScheduleDate, numericId, upcoming, type Reminder, type ReminderPrefs, type TimedEvent } from "./reminders";
import type { Task, TaskApi } from "./tasks";
import { hasPlaces, isLocated, locationStatus, placeAlerts, refreshTrips, searchPlaces, watchPlaces } from "./places";
import { silently } from "./undo";

const PREFS_KEY = "planner:notify";
const SHOWN_KEY = "planner:notified";
const SCHEDULED_KEY = "planner:notify-scheduled";

/** How far ahead phones are given reminders, so they keep coming if the app isn't opened for a while. */
export const PHONE_DAYS = 7;
/** iOS shows a notification silently unless it names a sound; a name it doesn't know plays the usual one. */
const iosSound = () => (isIOS() ? { sound: "default" } : {});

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
    n.sendNotification({ title: r.title, body: r.body, ...iosSound() });
    return;
  }
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const note = new Notification(r.title, { body: r.body, tag: r.id });
  note.onclick = () => { window.focus(); note.close(); };
}

/** Phones: replace what we handed the system before with this list. */
async function schedule(list: Reminder[], places: number) {
  const n = await import("@tauri-apps/plugin-notification");
  const { invoke } = await import("@tauri-apps/api/core");
  const before: number[] = JSON.parse(localStorage.getItem(SCHEDULED_KEY) ?? "[]");
  // iOS keeps at most 64 pending, arrive and leave alerts (20 at most) included; leave room
  const next = fit(list.filter((r) => r.at > Date.now()), 60 - Math.min(20, places));
  const ids = next.map((r) => numericId(r.id));
  // the same id replaces itself, so only take back the ones that are gone
  const gone = before.filter((id) => !ids.includes(id));
  if (gone.length) await n.cancel(gone);
  localStorage.setItem(SCHEDULED_KEY, JSON.stringify(ids));
  let failed: unknown;
  for (const [i, r] of next.entries()) {
    const at = isIOS() ? iosScheduleDate(r.at) : new Date(r.at);
    const options = { id: ids[i], title: r.title, body: r.body, ...iosSound(), schedule: n.Schedule.at(at, false, true) };
    // what sendNotification does, but it hides errors; one that fails shouldn't stop the rest
    await invoke("plugin:notification|notify", { options }).catch((e) => { failed = e; });
  }
  if (failed) throw failed;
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
    () => upcoming(input.current.prefs, new Date(), (k) => db.read<Block[]>(k, []), input.current.tasks, input.current.events, isMobileApp() ? PHONE_DAYS : 2),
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

  // phones: hand the system the next week, again whenever something changes
  const { on, blocks, tasks: tLead, events: eLead, summary, places } = prefs;
  useEffect(() => {
    if (!isMobileApp()) return;
    let pendingRun = 0;
    const run = () => {
      window.clearTimeout(pendingRun);
      pendingRun = window.setTimeout(() => void schedule(on ? list() : [], on && places && hasPlaces() ? placeAlerts(input.current.tasks).length : 0).catch((e) => console.error("Scheduling reminders failed", e)), 800);
    };
    run();
    const unsub = db.subscribe(run);
    const wake = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", wake);
    const timer = window.setInterval(run, 30 * 60_000);
    return () => { unsub(); document.removeEventListener("visibilitychange", wake); window.clearInterval(timer); window.clearTimeout(pendingRun); };
  }, [on, blocks, tLead, eLead, summary, places, list, tasks, events]);

  return list;
}

/** Whether this device sends place alerts, for the task editor's hint. */
export const placeAlertsOn = () => { const p = loadPrefs(); return p.on && p.places; };

/** iPhone and iPad: keep the system's arrive and leave alerts matching the open tasks. */
export function usePlaceAlerts(on: boolean, tasks: Task[], updateMany: TaskApi["updateMany"]) {
  const latest = useRef(tasks);
  latest.current = tasks;
  const tried = useRef(new Set<string>());

  useEffect(() => {
    if (!hasPlaces()) return;
    let timer = 0;
    const sync = async () => {
      await watchPlaces(on ? placeAlerts(latest.current) : []);
      if (!on || (await locationStatus()).location !== "granted") return;
      // places typed on another device: look them up here, nearest match first
      for (const t of latest.current) {
        const p = t.place;
        if (t.done || !p || isLocated(p) || !p.name.trim() || /^https?:/i.test(p.name) || tried.current.has(p.name)) continue;
        tried.current.add(p.name);
        const [hit] = await searchPlaces(p.name);
        if (!hit) continue;
        silently(() => updateMany([t.id], (x) =>
          x.place && !isLocated(x.place) && x.place.name === p.name
            ? { ...x, place: { ...x.place, address: hit.address ?? hit.name, lat: hit.lat, lng: hit.lng } } : null));
      }
    };
    const run = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void sync().catch((e) => console.error("Setting place alerts failed", e)), 800);
    };
    run();
    const wake = () => document.visibilityState === "visible" && run();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("location-allowed", run);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("location-allowed", run);
    };
  }, [on, tasks, updateMany]);
}

/** iPhone and iPad: estimate the next few hours' trips again when the app is opened. */
export function useTripRefresh() {
  useEffect(() => {
    if (!hasPlaces()) return;
    let last = 0;
    const run = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 10 * 60_000) return;
      last = Date.now();
      void refreshTrips().catch((e) => console.error("Updating travel times failed", e));
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, []);
}
