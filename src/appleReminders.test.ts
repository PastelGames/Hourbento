import { describe, expect, it } from "vitest";
import { type AppleReminder, listTag, summarize, toTasks } from "./appleReminders";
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
