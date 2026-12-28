import { describe, expect, it } from "vitest";
import type { Block } from "./engine";
import { DEFAULT_PREFS, due, fit, iosScheduleDate, numericId, upcoming, type ReminderPrefs } from "./reminders";
import type { Task } from "./tasks";

const now = new Date(2026, 11, 21, 8, 0); // Mon 21 Dec, 8:00
const on: ReminderPrefs = { ...DEFAULT_PREFS, on: true, blocks: 5, tasks: 0, events: null, summary: null };
const blk = (id: string, start: number, end: number, title = id, taskIds?: string[]): Block => ({ id, title, start, end, color: "0", taskIds });
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: id, done: false, tags: [], created: 0, ...extra });
const days = (m: Record<string, Block[]>) => (k: string) => m[k] ?? [];
const hm = (t: number) => { const d = new Date(t); return `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

describe("upcoming reminders", () => {
  it("is empty when off", () => {
    expect(upcoming({ ...on, on: false }, now, days({ "2026-12-21": [blk("a", 600, 660)] }), [], [])).toEqual([]);
  });

  it("reminds before blocks, today and tomorrow, with attached open tasks", () => {
    const r = upcoming(on, now, days({
      "2026-12-21": [blk("gym", 600, 660, "Gym", ["t1", "t2"])],
      "2026-12-22": [blk("x", 540, 600, "")],
    }), [task("t1"), task("t2", { done: true })], []);
    expect(r.map((x) => [hm(x.at), x.title, x.body])).toEqual([
      ["21 9:55", "Gym", "In 5 min · 10:00am – 11:00am · 1 task"],
      ["22 8:55", "Untitled block", "In 5 min · 9:00am – 10:00am"],
    ]);
  });

  it("counts from when to leave if there's travel time", () => {
    const gym = { ...blk("gym", 600, 660, "Gym"), travel: 20, location: "12 Main St" };
    const at = (blocks: number) => upcoming({ ...on, blocks }, now, days({ "2026-12-21": [blk("x", 540, 600, "Gym"), gym] }), [], [])[1];
    expect([hm(at(5).at), at(5).body]).toEqual(["21 9:35", "Leave in 5 min · 10:00am – 11:00am · 12 Main St"]);
    expect([hm(at(0).at), at(0).body]).toEqual(["21 9:40", "Time to leave · 10:00am – 11:00am · 12 Main St"]);
  });

  it("skips a block that carries straight on from one with the same name", () => {
    const r = upcoming(on, now, days({ "2026-12-21": [blk("a", 600, 660, "Work"), blk("b", 660, 720, "Work"), blk("c", 720, 780, "Lunch")] }), [], []);
    expect(r.map((x) => x.title)).toEqual(["Work", "Lunch"]);
  });

  it("reminds about timed tasks that are still open", () => {
    const r = upcoming({ ...on, blocks: null, tasks: 15 }, now, days({}), [
      task("Pay", { due: "2026-12-21", dueTime: 900 }),
      task("Done", { due: "2026-12-21", dueTime: 900, done: true }),
      task("Untimed", { due: "2026-12-21" }),
    ], []);
    expect(r.map((x) => [hm(x.at), x.title, x.body])).toEqual([
      ["21 14:45", "Pay", "Due in 15 min · 3:00pm"],
      ["22 14:45", "Pay", "Due in 15 min · 3:00pm · overdue"], // if it isn't ticked off today
    ]);
  });

  it("reminds again every day about a timed task still open from before", () => {
    const r = upcoming({ ...on, blocks: null }, now, days({}), [
      task("Bedtime", { due: "2026-12-04", dueTime: 1320, repeat: { every: 1, unit: "day" } }),
      task("Pay", { due: "2026-12-20", dueTime: 900 }),
      task("Later", { due: "2026-12-22", dueTime: 960 }),
    ], []);
    expect(r.map((x) => [hm(x.at), x.title, x.body, !!x.again])).toEqual([
      ["21 15:00", "Pay", "Due now · 3:00pm · overdue", true],
      ["21 22:00", "Bedtime", "Due now · 10:00pm", true],
      ["22 15:00", "Pay", "Due now · 3:00pm · overdue", true],
      ["22 16:00", "Later", "Due now · 4:00pm", false],
      ["22 22:00", "Bedtime", "Due now · 10:00pm", true],
    ]);
    expect(new Set(r.map((x) => x.id)).size).toBe(5);
    expect(fit(r, 3).map((x) => hm(x.at))).toEqual(["21 15:00", "21 22:00", "22 16:00"]);
  });

  it("reminds about timed calendar events, not all-day ones", () => {
    const r = upcoming({ ...on, blocks: null, events: 10 }, now, days({}), [], [
      { id: "e1", title: "Dentist", start: new Date(2026, 11, 21, 14, 30), allDay: false },
      { id: "e2", title: "Holiday", start: new Date(2026, 11, 21), allDay: true },
    ]);
    expect(r.map((x) => [hm(x.at), x.title])).toEqual([["21 14:20", "Dentist"]]);
  });

  it("sends a morning list of today's tasks, overdue included", () => {
    const r = upcoming({ ...on, blocks: null, tasks: null, summary: 540 }, now, days({}), [
      task("A", { due: "2026-12-21" }), task("B", { due: "2026-12-19" }), task("C", { due: "2026-12-25" }),
    ], [], 1);
    expect(r.map((x) => [hm(x.at), x.title, x.body])).toEqual([["21 9:00", "2 tasks due today (1 overdue)", "A, B"]]);
  });

  it("gives a moved block a new id, so it reminds again", () => {
    const a = upcoming(on, now, days({ "2026-12-21": [blk("a", 600, 660)] }), [], [], 1)[0].id;
    const b = upcoming(on, now, days({ "2026-12-21": [blk("a", 660, 720)] }), [], [], 1)[0].id;
    expect(a).not.toBe(b);
  });
});

describe("due", () => {
  const list = [
    { id: "old", at: 1000, title: "", body: "" },
    { id: "now", at: 60_000 * 20, title: "", body: "" },
    { id: "later", at: 60_000 * 30, title: "", body: "" },
  ];
  it("fires ones whose time came recently and weren't shown", () => {
    expect(due(list, 60_000 * 21, {}).map((r) => r.id)).toEqual(["now"]);
    expect(due(list, 60_000 * 21, { now: 1 })).toEqual([]);
  });
});

it("numeric ids are stable positive 31-bit numbers", () => {
  expect(numericId("b:x")).toBe(numericId("b:x"));
  expect(numericId("b:x")).not.toBe(numericId("b:y"));
  expect(numericId("b:x")).toBeGreaterThan(0);
  expect(numericId("b:x")).toBeLessThan(2 ** 31);
});

describe("iosScheduleDate", () => {
  it("sends the local wall-clock time as the UTC digits", () => {
    for (const t of [new Date(2026, 11, 21, 4, 52).getTime(), new Date(2026, 6, 1, 23, 30).getTime()]) {
      const local = new Date(t);
      const iso = iosScheduleDate(t).toISOString();
      const want = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}T${String(local.getHours()).padStart(2, "0")}:${String(local.getMinutes()).padStart(2, "0")}`;
      expect(iso.slice(0, 16)).toBe(want);
    }
  });
});
