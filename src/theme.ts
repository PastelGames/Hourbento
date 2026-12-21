// Light, dark, or follow the system. Per device, like the view and drag mode.

import { useEffect, useState } from "react";
import { isTauri } from "./platform";

export type ThemePref = "system" | "light" | "dark";
const KEY = "planner:theme";
const query = () => window.matchMedia("(prefers-color-scheme: dark)");

export const NEXT: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
export const THEME_LABEL: Record<ThemePref, string> = { system: "Match system", light: "Light", dark: "Dark" };
export const THEME_ICON: Record<ThemePref, string> = { system: "🌗", light: "☀️", dark: "🌙" };

function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && query().matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  // the browser/phone bar colour
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim());
  // the app window's title bar
  if (isTauri()) {
    void import("@tauri-apps/api/window")
      .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(pref === "system" ? null : pref))
      .catch(() => {});
  }
}

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem(KEY) as ThemePref) || "system");

  useEffect(() => {
    apply(pref);
    if (pref !== "system") return;
    const m = query();
    const on = () => apply("system");
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [pref]);

  const set = (p: ThemePref) => {
    setPref(p);
    localStorage.setItem(KEY, p);
  };
  return [pref, set] as const;
}
