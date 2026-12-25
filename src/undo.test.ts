import { beforeEach, describe, expect, it, vi } from "vitest";
import * as db from "./db";
import { plan, type SeriesState } from "./series";
import { redo, silently, undo } from "./undo";

const D = "2026-12-24";
const block = (id: string, start = 540) => ({ id, title: id, start, end: start + 60, color: "0" });
const step = () => new Promise((r) => setTimeout(r, 1));
const day = (k = D) => db.read<{ id: string; start: number }[]>(k, []);

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
  });
  db.clearSynced();
});

describe("undo", () => {
  it("undoes and redoes one step at a time", async () => {
    db.write(D, [block("a")]); await step();
    db.write(D, [block("a", 600)]); await step();
    expect(undo()).toEqual([D]);
    expect(day()[0].start).toBe(540);
    undo();
    expect(day()).toEqual([]);
    expect(undo()).toBeNull();
    redo(); redo();
    expect(day()[0].start).toBe(600);
    expect(redo()).toBeNull();
  });

  it("treats saves made together as one step, and queues the result for sync", async () => {
    db.write("task-a", { id: "a", done: false }); await step();
    db.write("task-b", { id: "b", done: false });
    db.write("task-a", { id: "a", done: true }); await step();
    const ts = db.getMeta("task-a")!.ts;
    undo();
    expect(db.read("task-a", null)).toEqual({ id: "a", done: false });
    expect(db.read("task-b", null)).toEqual({ id: "b", deleted: true });
    expect(db.getMeta("task-a")).toEqual({ ts: expect.any(Number), dirty: true });
    expect(db.getMeta("task-a")!.ts).toBeGreaterThan(ts);
    redo();
    expect(db.read("task-b", null)).toEqual({ id: "b", done: false });
  });

  it("keeps what another device changed meanwhile", async () => {
    db.write(D, [block("a"), block("b", 700)]); await step();
    db.write(D, [block("b", 700)]); await step(); // delete a
    db.applyRemote([{ key: D, value: [block("b", 800), block("c", 900)], ts: Date.now() + 1000 }]);
    undo();
    expect(day().map((b) => [b.id, b.start])).toEqual([["b", 800], ["c", 900], ["a", 540]]);

    db.write("task-a", { id: "a", title: "one" }); await step();
    db.applyRemote([{ key: "task-a", value: { id: "a", title: "newer" }, ts: Date.now() + 1000 }]);
    undo();
    expect(db.read("task-a", null)).toEqual({ id: "a", title: "newer" });
  });

  it("skips saves that change nothing, silent ones and settings", async () => {
    db.write(D, [block("a")]); await step();
    db.write(D, [block("a")]); await step();
    silently(() => db.write(D, [block("a"), block("filled", 900)])); await step();
    db.write("palettes", { active: "ocean" }); await step();
    undo();
    expect(day().map((b) => b.id)).toEqual(["filled"]);
    expect(undo()).toBeNull();
  });

  it("undoing a new repeat also removes days filled in later", async () => {
    const base: SeriesState = { list: [], filled: {} };
    db.write("series", base); db.write(D, [block("a")]); await step();
    const s = { id: "s", title: "a", color: "0", start: 540, end: 600, from: D, rule: { freq: "day" as const, every: 1 } };
    const fill = (st: SeriesState, until: string) => {
      const r = plan(st, (k) => db.read(k, []), D, until);
      for (const [k, v] of Object.entries(r.updates)) db.write(k, v);
      db.write("series", r.state);
    };
    db.write(D, [{ ...block("a"), series: "s" }]);
    fill({ list: [s], filled: { s: D } }, "2026-12-26"); await step();
    silently(() => fill(db.read("series", base), "2026-12-28")); await step();
    expect(day("2026-12-28")).toHaveLength(1);
    undo();
    expect(day()).toEqual([block("a")]);
    expect(day("2026-12-25")).toEqual([]);
    expect(day("2026-12-28")).toEqual([]);
    expect(db.read("series", null)).toEqual(base);
  });

  it("forgets everything when the plans are removed from the device", async () => {
    db.write(D, [block("a")]); await step();
    db.clearSynced();
    expect(undo()).toBeNull();
  });
});
