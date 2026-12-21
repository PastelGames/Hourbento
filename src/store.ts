import { useCallback, useEffect, useState } from "react";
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

/** Blocks for one day, saved to localStorage. */
export function useDay(key: string) {
  const [blocks, setBlocksState] = useState<Block[]>(() => load(key));
  useEffect(() => setBlocksState(load(key)), [key]);
  const setBlocks = useCallback(
    (next: Block[]) => {
      setBlocksState(next);
      localStorage.setItem(`planner:${key}`, JSON.stringify(next));
    },
    [key],
  );
  return [blocks, setBlocks] as const;
}

export function useMode() {
  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem("planner:mode") as Mode) || "push");
  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem("planner:mode", m);
  };
  return [mode, setMode] as const;
}
