import { describe, expect, it } from "vitest";
import { allTags, byDue, dueLabel, parseTask, taskText, type Task } from "./tasks";
import { isSyncedKey } from "./db";

describe("tasks", () => {
  it("pulls #tags out of the text", () => {
    expect(parseTask("Email Sam #work about #Launch")).toEqual({ title: "Email Sam about", tags: ["work", "launch"] });
    expect(parseTask("#home")).toEqual({ title: "", tags: ["home"] });
    expect(parseTask("Fix issue#42 #dev-ops #dev-ops")).toEqual({ title: "Fix issue#42", tags: ["dev-ops"] });
  });

  it("reads !1 !2 !3 as priority", () => {
    expect(parseTask("Fix jump #gamedev !1")).toEqual({ title: "Fix jump", tags: ["gamedev"], priority: 1 });
    expect(parseTask("!3 Tidy up")).toEqual({ title: "Tidy up", tags: [], priority: 3 });
    expect(parseTask("Wow! 1 thing !4")).toEqual({ title: "Wow! 1 thing !4", tags: [] });
  });

  it("sorts higher priority first on the same day", () => {
    const mk = (id: string, priority?: 1 | 2 | 3): Task => ({ id, title: id, tags: [], done: false, created: 0, due: "2026-12-22", priority });
    expect([mk("none"), mk("low", 3), mk("high", 1)].sort(byDue).map((t) => t.id)).toEqual(["high", "low", "none"]);
  });

  it("round-trips through the edit text", () => {
    const t = parseTask(taskText({ title: "Buy oat milk", tags: ["home", "errands"] }));
    expect(t).toEqual({ title: "Buy oat milk", tags: ["home", "errands"] });
  });

  it("lists the most used tags first", () => {
    const mk = (id: string, tags: string[]): Task => ({ id, title: id, tags, done: false, created: 0 });
    expect(allTags({ a: mk("a", ["home"]), b: mk("b", ["work", "home"]), c: mk("c", ["admin"]) })).toEqual(["home", "admin", "work"]);
  });

  it("syncs task keys", () => {
    expect(isSyncedKey("task-abc123")).toBe(true);
    expect(isSyncedKey("task-")).toBe(false);
  });
});

describe("due dates", () => {
  const now = new Date(2026, 11, 21, 10); // Mon Dec 21
  it("labels relative to today", () => {
    expect(dueLabel("2026-12-21", now)).toEqual({ text: "Today", tone: "today" });
    expect(dueLabel("2026-12-22", now)).toEqual({ text: "Tomorrow", tone: "soon" });
    expect(dueLabel("2026-12-19", now).tone).toBe("overdue");
    expect(dueLabel("2026-12-30", now).tone).toBe("later");
  });
  it("sorts by due date, undated last", () => {
    const mk = (id: string, due?: string, created = 0): Task => ({ id, title: id, tags: [], done: false, created, due });
    const order = [mk("none", undefined, 5), mk("late", "2026-12-30"), mk("soon", "2026-12-22"), mk("none2", undefined, 9)].sort(byDue);
    expect(order.map((t) => t.id)).toEqual(["soon", "late", "none2", "none"]);
  });
});
