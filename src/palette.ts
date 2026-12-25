// Colour palettes.
//
// A block's `color` is one of:
//   - a palette slot, "0", "1", … : follows the active palette, so switching
//     palettes recolours those blocks (slots wrap if the palette is shorter);
//   - a custom colour, "#rrggbb": stays that colour whatever the palette;
//   - an old name ("pink", "sky", …) from before palettes: treated as its slot.

import { createContext, useContext, useEffect, useState, type CSSProperties } from "react";
import * as db from "./db";

export type Palette = { id: string; name: string; colors: string[]; builtIn?: boolean };

export const BUILT_IN: Palette[] = [
  { id: "classic", name: "Classic", builtIn: true, colors: ["#e0577f", "#e8743b", "#f4c430", "#2fa86e", "#4285f4", "#8a63e8"] },
  { id: "pastel", name: "Pastel", builtIn: true, colors: ["#f5a3c3", "#ffbf96", "#ffe28a", "#9ddfbd", "#9cc3ff", "#c8b2ff"] },
  { id: "sunset", name: "Sunset", builtIn: true, colors: ["#ff5f6d", "#ff9a3c", "#ffc93c", "#e0488b", "#9b5de5", "#4b4e9e"] },
  { id: "ocean", name: "Ocean", builtIn: true, colors: ["#005f73", "#0a9396", "#56c2b3", "#e9b44c", "#ee7b4f", "#3a86ff"] },
  { id: "earth", name: "Earth", builtIn: true, colors: ["#b5654a", "#d39b4a", "#8f9a4e", "#5b8a72", "#6b7aa1", "#9b6d8e"] },
];

const LEGACY = ["pink", "peach", "lemon", "mint", "sky", "lavender"];

const HEX = /^#[0-9a-f]{6}$/i;
export const isCustom = (c: string) => HEX.test(c);

/** Palette slot a colour refers to, or null for a custom hex. */
export function slotOf(c: string): number | null {
  if (isCustom(c)) return null;
  const legacy = LEGACY.indexOf(c);
  if (legacy >= 0) return legacy;
  const n = Number(c);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

export function resolveHex(c: string, palette: Palette): string {
  if (isCustom(c)) return c;
  const s = slotOf(c) ?? 0;
  return palette.colors[s % palette.colors.length] ?? "#888888";
}

// WCAG relative luminance, for picking readable text on a fill.
function luminance(hex: string) {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = ch.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const DARK_INK = "#202124";
/**
 * Text colour for a fill. Like Google Calendar, white is kept on mid-tone
 * colours (bold titles stay readable) and only light fills get dark text.
 */
export function inkFor(hex: string) {
  return contrast(luminance(hex), 1) >= 2.6 ? "#ffffff" : DARK_INK;
}

/** CSS variables for an element tinted with colour `c`. Tints are derived in CSS. */
export function colorVars(c: string, palette: Palette): CSSProperties {
  const hex = resolveHex(c, palette);
  return { "--c-solid": hex, "--c-ink": inkFor(hex) } as CSSProperties;
}

/** The same for the task chips on the plan. */
export function taskVars(c: string, palette: Palette): CSSProperties {
  const hex = resolveHex(c, palette);
  return { "--task": hex, "--task-ink": inkFor(hex) } as CSSProperties;
}

// ---------- state ----------

const KEY = "palettes";
/** `task`: the one colour all tasks on the plan share, a slot or a custom hex like a block's. */
type Saved = { active: string; custom: Palette[]; task?: string };

const DEFAULT_TASK = "4"; // the blue in Classic

function load(): Saved {
  const s = db.read<Saved | null>(KEY, null);
  return s && Array.isArray(s.custom) ? s : { active: "classic", custom: [] };
}

export function usePalettes() {
  const [saved, setSaved] = useState<Saved>(load);
  const write = (next: Saved) => {
    setSaved(next);
    db.write(KEY, next);
  };
  useEffect(() => db.subscribe((keys, remote) => remote && keys.includes(KEY) && setSaved(load())), []);
  const all = [...BUILT_IN, ...saved.custom];
  const active = all.find((p) => p.id === saved.active) ?? BUILT_IN[0];

  return {
    all,
    active,
    taskColor: saved.task ?? DEFAULT_TASK,
    setTaskColor: (c: string) => write({ ...saved, task: c }),
    setActive: (id: string) => write({ ...saved, active: id }),
    /** Copy a palette into a new editable one and make it active. */
    duplicate: (p: Palette) => {
      const copy: Palette = { id: Math.random().toString(36).slice(2, 10), name: `${p.name} copy`, colors: [...p.colors] };
      write({ ...saved, active: copy.id, custom: [...saved.custom, copy] });
      return copy;
    },
    update: (p: Palette) => write({ ...saved, custom: saved.custom.map((x) => (x.id === p.id ? p : x)) }),
    remove: (id: string) =>
      write({ ...saved, active: saved.active === id ? "classic" : saved.active, custom: saved.custom.filter((x) => x.id !== id) }),
  };
}

export type PaletteApi = ReturnType<typeof usePalettes>;

export const PaletteContext = createContext<Palette>(BUILT_IN[0]);
export const usePalette = () => useContext(PaletteContext);
