import { useCallback, useEffect, useState } from "react";
import * as db from "./db";
import type { Block, Mode } from "./engine";
import { markEdited } from "./series";

export const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fmtTime = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
};

/** A length of time: "45 min", "1 h", "1 h 30". */
export const fmtSpan = (min: number) =>
  min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}`;

export const newId = () => Math.random().toString(36).slice(2, 10);

const load = (key: string): Block[] => {
  const v = db.read<Block[]>(key, []);
  return Array.isArray(v) ? v : [];
};

export type DayUpdates = Record<string, Block[]>;

/** Blocks for any day, by date key, saved locally (and synced when signed in). */
export function useBlockStore() {
  const [cache, setCache] = useState<DayUpdates>({});
  const get = useCallback((key: string) => cache[key] ?? load(key), [cache]);
  /** Write one or more days at once (a block moved between days touches two). */
  const setDays = useCallback((raw: DayUpdates) => {
    // a repeating block moved or edited here keeps that change when its series changes
    const updates = markEdited(raw, load);
    for (const [k, v] of Object.entries(updates)) db.write(k, v);
    setCache((c) => ({ ...c, ...updates }));
  }, []);
  // Days changed outside setDays (another device, undo): re-read them.
  useEffect(
    () =>
      db.subscribe((all) => {
        const keys = all.filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k));
        if (!keys.length) return;
        setCache((c) => {
          const next = { ...c };
          for (const k of keys) next[k] = load(k);
          return next;
        });
      }),
    [],
  );
  return { get, setDays };
}

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** First day of the week from the user's locale (0 = Sunday … 6 = Saturday). */
export function firstDayOfWeek(): number {
  try {
    const loc = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const fd = loc.getWeekInfo?.().firstDay ?? loc.weekInfo?.firstDay; // 1 = Monday … 7 = Sunday
    if (fd) return fd % 7;
  } catch {
    /* older engines */
  }
  return 0;
}

export function startOfWeek(d: Date) {
  const diff = (d.getDay() - firstDayOfWeek() + 7) % 7;
  return addDays(d, -diff);
}

export type View = "day" | "week";
export function useView() {
  const [view, setViewState] = useState<View>(() => (localStorage.getItem("planner:view") as View) || "day");
  const setView = (v: View) => {
    setViewState(v);
    localStorage.setItem("planner:view", v);
  };
  return [view, setView] as const;
}

/** What's on screen: the time blocks, the tasks, or both side by side. Per device. */
export type Panes = "plan" | "tasks" | "both";
export function usePanes() {
  const [panes, setState] = useState<Panes>(() => (localStorage.getItem("planner:panes") as Panes) || "plan");
  const set = (p: Panes) => {
    setState(p);
    localStorage.setItem("planner:panes", p);
  };
  return [panes, set] as const;
}

/** Whether due tasks show on the plan. Per device. */
export function useShowDue() {
  const [show, setState] = useState(() => localStorage.getItem("planner:show-due") !== "off");
  const set = (on: boolean) => {
    setState(on);
    localStorage.setItem("planner:show-due", on ? "on" : "off");
  };
  return [show, set] as const;
}

/** True while the window is at least this wide. */
export function useWide(px: number) {
  const q = `(min-width: ${px}px)`;
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [q]);
  return wide;
}

export function useMode() {
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem("planner:mode") as Mode) || "push");
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem("planner:mode", m);
  };
  return [mode, setMode] as const;
}
