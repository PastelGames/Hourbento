import { useCallback, useState } from "react";
import type { Block, Mode } from "./engine";

export const COLORS = ["pink", "peach", "lemon", "mint", "sky", "lavender"] as const;

export const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const fmtTime = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
};

export const newId = () => Math.random().toString(36).slice(2, 10);

const load = (key: string): Block[] => {
  try {
    return JSON.parse(localStorage.getItem(`planner:${key}`) ?? "[]");
  } catch {
    return [];
  }
};

export type DayUpdates = Record<string, Block[]>;

/** Blocks for any day, by date key, saved to localStorage. */
export function useBlockStore() {
  const [cache, setCache] = useState<DayUpdates>({});
  const get = useCallback((key: string) => cache[key] ?? load(key), [cache]);
  /** Write one or more days at once (a block moved between days touches two). */
  const setDays = useCallback((updates: DayUpdates) => {
    for (const [k, v] of Object.entries(updates)) localStorage.setItem(`planner:${k}`, JSON.stringify(v));
    setCache((c) => ({ ...c, ...updates }));
  }, []);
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

export function useMode() {
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem("planner:mode") as Mode) || "push");
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem("planner:mode", m);
  };
  return [mode, setMode] as const;
}
