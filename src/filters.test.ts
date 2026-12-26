import { describe as group, expect, it } from "vitest";
import { describe, matches, moveWithin, newRule, sorter, test, wantsDone, type Filter, type MatchContext, type Rule } from "./filters";
import type { Task } from "./tasks";

const DAY = 86_400_000;
const now = new Date(2026, 11, 21, 12).getTime(); // Mon 21 Dec
const c: MatchContext = { today: "2026-12-21", now, weekEnd: "2026-12-26", planned: (id) => id === "p" };
const t = (extra: Partial<Task> = {}): Task => ({ id: "x", title: "Write invoice", done: false, tags: [], created: now - DAY, ...extra });
const r = (field: Rule["field"], op: string, value?: string): Rule => ({ id: "r", field, op, value });

group("conditions", () => {
  it("tags", () => {
    expect(test(t({ tags: ["work"] }), r("tag", "has", "work"), c)).toBe(true);
    expect(test(t({ tags: ["work"] }), r("tag", "not", "work"), c)).toBe(false);
    expect(test(t({ tags: ["work/email"] }), r("tag", "has", "work"), c)).toBe(true);
    expect(test(t({ tags: ["work/email"] }), r("tag", "not", "work"), c)).toBe(false);
    expect(test(t({ tags: ["work"] }), r("tag", "has", "work/email"), c)).toBe(false);
    expect(test(t(), r("tag", "none"), c)).toBe(true);
    expect(test(t({ tags: ["a"] }), r("tag", "any"), c)).toBe(true);
  });

  it("due dates", () => {
    const due = (d?: string) => t({ due: d });
    expect(test(due("2026-12-20"), r("due", "overdue"), c)).toBe(true);
    expect(test(due("2026-12-21"), r("due", "overdue"), c)).toBe(false);
    expect(test(due("2026-12-21"), r("due", "today"), c)).toBe(true);
    expect(test(due("2026-12-19"), r("due", "by-today"), c)).toBe(true);
    expect(test(due("2026-12-22"), r("due", "tomorrow"), c)).toBe(true);
    expect(test(due("2026-12-26"), r("due", "week"), c)).toBe(true);
    expect(test(due("2026-12-27"), r("due", "week"), c)).toBe(false);
    expect(test(due("2026-12-27"), r("due", "next", "7"), c)).toBe(true);
    expect(test(due("2026-12-28"), r("due", "next", "7"), c)).toBe(false);
    expect(test(due("2026-12-24"), r("due", "before", "2026-12-25"), c)).toBe(true);
    expect(test(due(), r("due", "before", "2026-12-25"), c)).toBe(false);
    expect(test(due("2027-01-02"), r("due", "after", "2026-12-31"), c)).toBe(true);
    expect(test(due("2026-12-31"), r("due", "on", "2026-12-31"), c)).toBe(true);
    expect(test(due(), r("due", "none"), c)).toBe(true);
  });

  it("priority", () => {
    expect(test(t({ priority: 2 }), r("priority", "atleast", "2"), c)).toBe(true);
    expect(test(t({ priority: 3 }), r("priority", "atleast", "2"), c)).toBe(false);
    expect(test(t({ priority: 1 }), r("priority", "is", "1"), c)).toBe(true);
    expect(test(t(), r("priority", "none"), c)).toBe(true);
  });

  it("text looks in the title, description, tags and subtasks, ignoring case", () => {
    expect(test(t(), r("text", "has", "INVOICE"), c)).toBe(true);
    expect(test(t({ title: "x", notes: "call the bank" }), r("text", "has", "bank"), c)).toBe(true);
    expect(test(t({ title: "x", subtasks: [{ id: "s", title: "Print it", done: false }] }), r("text", "has", "print"), c)).toBe(true);
    expect(test(t(), r("text", "not", "invoice"), c)).toBe(false);
    expect(test(t(), r("text", "has", "  "), c)).toBe(true); // not filled in yet
  });

  it("everything else", () => {
    expect(test(t({ done: true }), r("status", "done"), c)).toBe(true);
    expect(test(t({ repeat: { every: 1, unit: "day" } }), r("repeat", "yes"), c)).toBe(true);
    expect(test(t({ id: "p" }), r("planned", "yes"), c)).toBe(true);
    expect(test(t(), r("planned", "no"), c)).toBe(true);
    expect(test(t({ subtasks: [{ id: "s", title: "a", done: true }] }), r("subtasks", "open"), c)).toBe(false);
    expect(test(t({ subtasks: [{ id: "s", title: "a", done: true }] }), r("subtasks", "any"), c)).toBe(true);
    expect(test(t({ dueTime: 600 }), r("time", "any"), c)).toBe(true);
    expect(test(t({ url: "https://x" }), r("link", "any"), c)).toBe(true);
    expect(test(t({ notes: " " }), r("notes", "any"), c)).toBe(false);
    expect(test(t({ created: now - 10 * DAY }), r("created", "within", "7"), c)).toBe(false);
    expect(test(t({ created: now - 10 * DAY }), r("created", "older", "7"), c)).toBe(true);
    expect(test(t({ done: true, doneAt: now - DAY }), r("completed", "within", "7"), c)).toBe(true);
    expect(test(t({ done: false }), r("completed", "within", "7"), c)).toBe(false);
  });
});

group("repeats", () => {
  const rt = (every: number, unit: "day" | "weekday" | "week" | "month" | "year", from?: "done") => t({ repeat: { every, unit, ...(from ? { from } : {}) } });
  it("at all, or never", () => {
    expect(test(rt(1, "day"), r("repeat", "yes"), c)).toBe(true);
    expect(test(t(), r("repeat", "yes"), c)).toBe(false);
    expect(test(t(), r("repeat", "no"), c)).toBe(true);
  });
  it("by unit and exact interval", () => {
    expect(test(rt(2, "week"), r("repeat", "unit", "week"), c)).toBe(true);
    expect(test(rt(1, "weekday"), r("repeat", "unit", "day"), c)).toBe(false);
    expect(test(rt(2, "week"), r("repeat", "exactly", "2-week"), c)).toBe(true);
    expect(test(rt(1, "week"), r("repeat", "exactly", "2-week"), c)).toBe(false);
    expect(test(t(), r("repeat", "unit", "week"), c)).toBe(false);
  });
  it("how often", () => {
    expect(test(rt(1, "week"), r("repeat", "often", "7"), c)).toBe(true);
    expect(test(rt(2, "week"), r("repeat", "often", "7"), c)).toBe(false);
    expect(test(rt(1, "month"), r("repeat", "rarely", "7"), c)).toBe(true);
    expect(test(rt(1, "weekday"), r("repeat", "often", "1"), c)).toBe(false); // weekdays skip weekends
    expect(test(rt(1, "weekday"), r("repeat", "often", "2"), c)).toBe(true);
  });
  it("on a schedule or after done", () => {
    expect(test(rt(3, "day"), r("repeat", "due"), c)).toBe(true);
    expect(test(rt(3, "day", "done"), r("repeat", "done"), c)).toBe(true);
    expect(test(rt(3, "day", "done"), r("repeat", "due"), c)).toBe(false);
  });
  it("describes", () => {
    expect(describe(r("repeat", "unit", "month"))).toBe("repeats by the month");
    expect(describe(r("repeat", "exactly", "2-week"))).toBe("repeats exactly every 2 weeks");
    expect(describe(r("repeat", "often", "7"))).toBe("repeats at least every 7 days");
    expect(describe(r("repeat", "done"))).toBe("repeats after it's done");
    expect(describe(r("repeat", "no"))).toBe("doesn't repeat");
  });
});

group("filters", () => {
  const rules = [r("tag", "has", "work"), r("priority", "is", "1")];
  it("all or any", () => {
    const task = t({ tags: ["work"], priority: 2 });
    expect(matches(task, { match: "all", rules }, c)).toBe(false);
    expect(matches(task, { match: "any", rules }, c)).toBe(true);
    expect(matches(task, { match: "all", rules: [] }, c)).toBe(true);
  });

  it("knows when it asks for finished tasks", () => {
    expect(wantsDone({ rules: [r("status", "done")] })).toBe(true);
    expect(wantsDone({ rules: [r("completed", "within", "7")] })).toBe(true);
    expect(wantsDone({ rules })).toBe(false);
  });

  it("sorts", () => {
    const list = [t({ id: "a", title: "b", priority: 3 }), t({ id: "b", title: "A", priority: 1 })];
    expect([...list].sort(sorter("priority")).map((x) => x.id)).toEqual(["b", "a"]);
    expect([...list].sort(sorter("title")).map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("sorts by due date, then priority, whatever the time", () => {
    const list = [
      t({ id: "none", priority: 1 }),
      t({ id: "low-9am", due: "2026-12-21", dueTime: 540, priority: 3 }),
      t({ id: "tomorrow", due: "2026-12-22", priority: 1 }),
      t({ id: "high", due: "2026-12-21", priority: 1 }),
    ];
    const ids = (then?: "priority") => [...list].sort(sorter("due", then)).map((x) => x.id);
    expect(ids("priority")).toEqual(["high", "low-9am", "tomorrow", "none"]);
    expect(ids()).toEqual(["low-9am", "high", "tomorrow", "none"]);
  });

  it("sorts by priority, then title", () => {
    const list = [t({ id: "b", title: "b", priority: 1, due: "2026-12-21" }), t({ id: "c", title: "0" }), t({ id: "a", title: "a", priority: 1 })];
    expect([...list].sort(sorter("priority", "title")).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("describes conditions in words", () => {
    expect(describe(r("tag", "has", "work"))).toBe("#work");
    expect(describe(r("tag", "not", "home"))).toBe("not #home");
    expect(describe(r("due", "next", "7"))).toBe("due date is in the next 7 days");
    expect(describe(r("priority", "atleast", "2"))).toBe("priority is at least Medium");
    expect(describe(r("created", "older", "30"))).toBe("created more than 30 days ago");
    expect(describe(r("text", "has", "bank"))).toBe("text contains “bank”");
  });

  it("new conditions start filled in", () => {
    expect(newRule("tag", ["work"]).value).toBe("work");
    expect(newRule("due").op).toBe("overdue");
    expect(newRule("priority").value).toBe("1");
  });
});

it("moves a filter among the ones pinned (or not) like it", () => {
  const f = (id: string, pinned?: boolean): Filter => ({ id, name: id, match: "all", rules: [], sort: "due", ...(pinned ? { pinned } : {}) });
  const list = [f("a", true), f("b"), f("c", true), f("d")];
  expect(moveWithin(list, "c", -1).map((x) => x.id)).toEqual(["c", "b", "a", "d"]);
  expect(moveWithin(list, "b", 1).map((x) => x.id)).toEqual(["a", "d", "c", "b"]);
  expect(moveWithin(list, "a", -1)).toBe(list);
  expect(moveWithin(list, "d", 1)).toBe(list);
});
