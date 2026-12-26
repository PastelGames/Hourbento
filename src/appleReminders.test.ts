import { describe, expect, it } from "vitest";
import { addMissingRepeats, type AppleReminder, type AppleRepeat, listTag, plan, repeatOf, summarize, toTasks } from "./appleReminders";
import type { Task } from "./tasks";

const rem = (id: string, extra: Partial<AppleReminder> = {}): AppleReminder => ({ id, title: id, list: "Home", priority: 0, ...extra });
const task = (extra: Partial<Task>): Task => ({ id: "t", title: "x", done: false, tags: [], created: 0, ...extra });

describe("listTag", () => {
  it("turns a list name into a tag", () => {
    expect(listTag("Groceries")).toBe("groceries");
    expect(listTag("Groceries & Home")).toBe("groceries-home");
    expect(listTag("  Café  Ideen ")).toBe("café-ideen");
    expect(listTag("🎄")).toBe("");
  });
});

describe("toTasks", () => {
  it("copies title, list tag, notes, link, priority and due date/time", () => {
    const [t] = toTasks([rem("a", { title: " Buy  milk ", list: "Groceries", priority: 1, notes: "oat", url: "https://x.y", due: "2026-12-22", dueTime: 600 })], new Set(["Groceries"]), [], 5);
    expect(t).toMatchObject({ title: "Buy milk", tags: ["groceries"], priority: 1, notes: "oat", url: "https://x.y", due: "2026-12-22", dueTime: 600, done: false, created: 5, source: "apple:a" });
  });

  it("maps EventKit priorities to high / medium / low / none", () => {
    const ts = toTasks([0, 3, 5, 9].map((p) => rem(`p${p}`, { priority: p })), new Set(["Home"]), []);
    expect(ts.map((t) => t.priority)).toEqual([undefined, 1, 2, 3]);
  });

  it("only takes the chosen lists, skips blank titles and ones already imported", () => {
    const reminders = [rem("a"), rem("b", { list: "Work" }), rem("c", { title: "  " }), rem("d"), rem("d")];
    const ts = toTasks(reminders, new Set(["Home"]), [task({ source: "apple:a" })]);
    expect(ts.map((t) => t.source)).toEqual(["apple:d"]);
  });

  it("leaves out a due time without a date", () => {
    const [t] = toTasks([rem("a", { dueTime: 600 })], new Set(["Home"]), []);
    expect(t.due).toBeUndefined();
    expect(t.dueTime).toBeUndefined();
  });
});

describe("summarize", () => {
  it("counts each list's reminders and the ones not imported yet", () => {
    const s = summarize([rem("a"), rem("b"), rem("c", { list: "Errands" })], [task({ source: "apple:a" })]);
    expect(s).toEqual([
      { list: "Errands", tag: "errands", total: 1, fresh: 1 },
      { list: "Home", tag: "home", total: 2, fresh: 1 },
    ]);
  });
});

describe("repeatOf", () => {
  const rule = (frequency: AppleRepeat["frequency"], interval = 1, extra: Partial<AppleRepeat> = {}): AppleRepeat => ({ frequency, interval, specific: false, ...extra });

  it("maps the simple ones exactly", () => {
    expect(repeatOf(rule("daily", 3))).toEqual({ repeat: { every: 3, unit: "day" }, exact: true });
    expect(repeatOf(rule("weekly", 2))).toEqual({ repeat: { every: 2, unit: "week" }, exact: true });
    expect(repeatOf(rule("weekly", 1, { days: [3] }))).toEqual({ repeat: { every: 1, unit: "week" }, exact: true });
    expect(repeatOf(rule("monthly"))).toEqual({ repeat: { every: 1, unit: "month" }, exact: true });
    expect(repeatOf(rule("yearly"))).toEqual({ repeat: { every: 1, unit: "year" }, exact: true });
  });

  it("turns Monday to Friday into every weekday", () => {
    expect(repeatOf(rule("weekly", 1, { days: [6, 2, 3, 4, 5] }))).toEqual({ repeat: { every: 1, unit: "weekday" }, exact: true });
  });

  it("simplifies what Hourbento can't say", () => {
    expect(repeatOf(rule("weekly", 1, { days: [3, 5] }))).toEqual({ repeat: { every: 1, unit: "week" }, exact: false });
    expect(repeatOf(rule("monthly", 1, { specific: true }))).toEqual({ repeat: { every: 1, unit: "month" }, exact: false });
    expect(repeatOf(rule("weekly", 2, { days: [2, 3, 4, 5, 6] })).repeat).toEqual({ every: 2, unit: "week" });
  });
});

describe("plan with repeats", () => {
  it("sets the repeat, gives undated repeats today, and lists simplified ones", () => {
    const now = new Date(2026, 11, 21, 9).getTime();
    const { tasks, simplified } = plan([
      rem("a", { title: "Water plants", repeats: { frequency: "daily", interval: 2, specific: false }, due: "2026-12-22" }),
      rem("b", { title: "Gym", repeats: { frequency: "weekly", interval: 1, days: [3, 5], specific: false } }),
    ], new Set(["Home"]), [], now);
    expect(tasks[0]).toMatchObject({ repeat: { every: 2, unit: "day" }, due: "2026-12-22" });
    expect(tasks[1]).toMatchObject({ repeat: { every: 1, unit: "week" }, due: "2026-12-21" });
    expect(simplified).toEqual(["Gym"]);
  });
});

describe("addMissingRepeats", () => {
  it("adds the repeat to earlier imports that lack one, and leaves the rest alone", () => {
    const reps = { frequency: "daily", interval: 1, specific: false } as const;
    const fixed = addMissingRepeats(
      [rem("a", { repeats: reps, due: "2026-12-23" }), rem("b", { repeats: reps }), rem("c", { repeats: reps }), rem("d")],
      [task({ id: "1", source: "apple:a" }), task({ id: "2", source: "apple:b", repeat: { every: 3, unit: "day" } }),
       task({ id: "3", source: "apple:c", done: true }), task({ id: "4", source: "apple:d" })],
      new Date(2026, 11, 21).getTime(),
    );
    expect(fixed).toEqual([expect.objectContaining({ id: "1", repeat: { every: 1, unit: "day" }, due: "2026-12-23" })]);
  });
});
