import { describe, expect, it } from "vitest";
import { clock, DEFAULT_POMO, focusMinutes, minutesLabel, nextBreak, stats, type PomoLog } from "./pomodoro";

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const log = (id: string, d: number, h: number, minutes = 25, label?: string): PomoLog =>
  ({ id, start: at(d, h), end: at(d, h, minutes), minutes, source: "timer", ...(label ? { label } : {}) });

describe("pomodoro", () => {
  it("picks short breaks, and a long one every n sessions", () => {
    expect(nextBreak(1, DEFAULT_POMO)).toEqual({ kind: "short", minutes: 5 });
    expect(nextBreak(3, DEFAULT_POMO).kind).toBe("short");
    expect(nextBreak(4, DEFAULT_POMO)).toEqual({ kind: "long", minutes: 15 });
    expect(nextBreak(8, DEFAULT_POMO).kind).toBe("long");
    expect(nextBreak(2, { ...DEFAULT_POMO, every: 2 }).kind).toBe("long");
  });

  it("formats time", () => {
    expect(clock(25 * 60_000)).toBe("25:00");
    expect(clock(65_400)).toBe("1:05");
    expect(clock(3_725_000)).toBe("1:02:05");
    expect(minutesLabel(95)).toBe("1h 35m");
    expect(minutesLabel(40)).toBe("40m");
    expect(minutesLabel(120)).toBe("2h");
    expect(focusMinutes(at(21, 9), at(21, 9, 30), 5 * 60_000)).toBe(25);
  });

  it("adds up stats", () => {
    const byDay = {
      "2026-12-19": [log("a", 19, 9)],
      "2026-12-20": [log("b", 20, 9, 25, "Gamedev"), log("c", 20, 10, 50, "gamedev")],
      "2026-12-21": [log("d", 21, 9, 25, "Email")],
    };
    const s = stats(byDay, new Date(2026, 11, 21, 12), "2026-12-20");
    expect(s.today).toEqual({ sessions: 1, minutes: 25 });
    expect(s.week.map((d) => d.sessions)).toEqual([2, 1, 0, 0, 0, 0, 0]);
    expect(s.weekTotal).toEqual({ sessions: 3, minutes: 100 });
    expect(s.streak).toBe(3);
    expect(s.total.sessions).toBe(4);
    expect(s.labels[0]).toEqual({ label: "Gamedev", sessions: 2, minutes: 75 });
    expect(s.recent[0].id).toBe("d");
  });

  it("keeps a streak going until today is over", () => {
    const byDay = { "2026-12-20": [log("b", 20, 9)] };
    expect(stats(byDay, new Date(2026, 11, 21, 8), "2026-12-20").streak).toBe(1);
    expect(stats(byDay, new Date(2026, 11, 23, 8), "2026-12-20").streak).toBe(0);
  });
});
