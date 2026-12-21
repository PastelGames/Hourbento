import { describe, expect, it } from "vitest";
import type { Block } from "./engine";
import { applyTemplate, captureWeek, tplKey } from "./template";

const blk = (id: string, title: string, start: number, end: number): Block => ({ id, title, start, end, color: "0" });

// Week of Sun 2026-12-20 … Sat 2026-12-26
const week = Array.from({ length: 7 }, (_, i) => new Date(2026, 11, 20 + i));

function storeOf(data: Record<string, Block[]>) {
  return (key: string) => data[key] ?? [];
}

describe("week template", () => {
  const tpl = {
    [tplKey(1)]: [blk("s1", "Strength", 420, 480)], // Monday
    [tplKey(3)]: [blk("a1", "Admin", 840, 900)], // Wednesday
    [tplKey(4)]: [blk("s2", "Strength", 420, 480)], // Thursday
  };

  it("fills empty days by weekday with fresh ids", () => {
    const u = applyTemplate(week, storeOf(tpl), "fill");
    expect(Object.keys(u).sort()).toEqual(["2026-12-21", "2026-12-23", "2026-12-24"]);
    expect(u["2026-12-21"][0]).toMatchObject({ title: "Strength", start: 420, end: 480 });
    expect(u["2026-12-21"][0].id).not.toBe("s1");
  });

  it("fill leaves days that already have plans", () => {
    const u = applyTemplate(week, storeOf({ ...tpl, "2026-12-21": [blk("x", "Dentist", 600, 660)] }), "fill");
    expect(u["2026-12-21"]).toBeUndefined();
    expect(u["2026-12-23"]).toBeDefined();
  });

  it("replace overwrites days that have template blocks, and only those", () => {
    const data = { ...tpl, "2026-12-21": [blk("x", "Dentist", 600, 660)], "2026-12-22": [blk("y", "Keep", 600, 660)] };
    const u = applyTemplate(week, storeOf(data), "replace");
    expect(u["2026-12-21"].map((b) => b.title)).toEqual(["Strength"]);
    expect(u["2026-12-22"]).toBeUndefined();
  });

  it("captures a week into weekday slots", () => {
    const u = captureWeek(week, storeOf({ "2026-12-22": [blk("y", "Run", 400, 430)] }));
    expect(u[tplKey(2)].map((b) => b.title)).toEqual(["Run"]);
    expect(u[tplKey(0)]).toEqual([]);
    expect(Object.keys(u)).toHaveLength(7);
  });
});
