import { describe, expect, it } from "vitest";
import { allTags, blockTasks, byDue, draftSubs, dueLabel, forToday, groupSubs, hasTag, newSub, nextDue, nextRepeat, parseTask, pastDayLabel, repeatEndLabel, repeatLabel, searchTasks, splitPasted, tagColor, tagTree, taskText, undraftSubs, type Subtask, type Task } from "./tasks";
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

  it("reads subtags", () => {
    expect(parseTask("Email Sam #Work/Email today")).toEqual({ title: "Email Sam today", tags: ["work/email"] });
    expect(parseTask("Call #work/ #a//b")).toEqual({ title: "Call", tags: ["work", "a/b"] });
    expect(hasTag({ tags: ["work/email"] }, "work")).toBe(true);
    expect(hasTag({ tags: ["work"] }, "work/email")).toBe(false);
    expect(hasTag({ tags: ["workshop"] }, "work")).toBe(false);
  });

  it("colours subtags like their parent unless they have their own", () => {
    const own = { work: "2", "work/email": "#112233" };
    expect(tagColor("work/calls/today", own, 6)).toBe("2");
    expect(tagColor("work/email", own, 6)).toBe("#112233");
    expect(tagColor("home/garden", own, 6)).toBe(tagColor("home", {}, 6));
    expect(tagColor("constructor", {}, 6)).toMatch(/^[0-5]$/);
  });

  it("lists a subtag's parents, counting each task once, and nests them", () => {
    const mk = (id: string, tags: string[]): Task => ({ id, title: id, tags, done: false, created: 0 });
    const tags = allTags({ a: mk("a", ["home"]), b: mk("b", ["work/email", "work/calls"]), c: mk("c", ["home"]) });
    expect(tags).toEqual(["home", "work", "work/calls", "work/email"]);
    expect(tagTree(["work/email", "home", "work"])).toEqual([
      { tag: "home", depth: 0 }, { tag: "work", depth: 0 }, { tag: "work/email", depth: 1 },
    ]);
    expect(tagTree(["work/email"])).toEqual([{ tag: "work/email", depth: 0 }]);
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

describe("subtask sections", () => {
  const s = (id: string, section?: string): Subtask => ({ id, title: id, done: false, ...(section ? { section } : {}) });

  it("lists loose subtasks first, then sections in the order they appear", () => {
    const g = groupSubs([s("brush", "Bathroom"), s("bed", "Bedroom"), s("water"), s("skincare", "Bathroom")]);
    expect(g.map((x) => [x.section, x.items.map((i) => i.id)])).toEqual([
      [undefined, ["water"]], ["Bathroom", ["brush", "skincare"]], ["Bedroom", ["bed"]],
    ]);
    expect(groupSubs([])).toEqual([]);
  });

  it("comes back unchanged when nothing was edited", () => {
    const subs = [s("water"), s("brush", "Bathroom"), s("bed", "Bedroom")];
    expect(undraftSubs(draftSubs(subs))).toEqual(subs);
  });

  it("reads a typed priority, and keeps it through editing", () => {
    expect(newSub(" Make bed !2 ", "Bedroom")).toMatchObject({ title: "Make bed", priority: 2, section: "Bedroom" });
    expect(newSub("Read #3")).not.toHaveProperty("priority");
    expect(newSub("!1")).toMatchObject({ title: "!1" });
    expect(newSub("  ")).toBeNull();
    const a: Subtask = { id: "a", title: "a", done: false, priority: 1, section: "Kitchen" };
    expect(undraftSubs(draftSubs([a]))).toEqual([a]);
  });

  it("renames, moves, and drops empty sections and blank subtasks", () => {
    const d = draftSubs([s("water"), s("brush", "Bathroom"), s("bed", "Bedroom")]);
    d.sections[0].name = " Washroom ";
    d.subs[0].section = d.sections[0].id;
    d.subs[2].title = " ";
    expect(undraftSubs(d)).toEqual([s("water", "Washroom"), s("brush", "Washroom")]);
  });

  it("joins sections given the same name and frees subtasks of one without a name", () => {
    const d = draftSubs([s("a", "One"), s("b", "Two"), s("c", "Three")]);
    d.sections[1].name = "";
    d.sections[2].name = "One";
    expect(undraftSubs(d)).toEqual([s("b"), s("a", "One"), s("c", "One")]);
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
  it("adds the time, and is overdue once the time has passed", () => {
    expect(dueLabel("2026-12-22", now, 9 * 60 + 30)).toEqual({ text: "Tomorrow 9:30am", tone: "soon" });
    expect(dueLabel("2026-12-21", now, 15 * 60).tone).toBe("today");
    expect(dueLabel("2026-12-21", now, 9 * 60).tone).toBe("overdue"); // it's 10am
  });
  it("puts timed tasks first on a day, by time", () => {
    const mk = (id: string, dueTime?: number): Task => ({ id, title: id, tags: [], done: false, created: 0, due: "2026-12-22", dueTime });
    expect([mk("none"), mk("pm", 900), mk("am", 540)].sort(byDue).map((t) => t.id)).toEqual(["am", "pm", "none"]);
  });
  it("sorts by due date, undated last", () => {
    const mk = (id: string, due?: string, created = 0): Task => ({ id, title: id, tags: [], done: false, created, due });
    const order = [mk("none", undefined, 5), mk("late", "2026-12-30"), mk("soon", "2026-12-22"), mk("none2", undefined, 9)].sort(byDue);
    expect(order.map((t) => t.id)).toEqual(["soon", "late", "none2", "none"]);
  });
});

describe("a daily task's subtasks", () => {
  const at = (day: string, h: number) => new Date(`${day}T${String(h).padStart(2, "0")}:00:00`).getTime();
  const mk = (x: Partial<Task> = {}, doneAt?: number): Task => ({
    id: "a", title: "a", tags: [], done: false, created: 0, repeat: { every: 1, unit: "day" },
    subtasks: [{ id: "s", title: "s", done: true, priority: 1, section: "Kitchen", ...(doneAt ? { doneAt } : {}) }], ...x,
  });
  const ticked = (t: Task, changed: number, now: number) => forToday(t, changed, now).subtasks![0].done;
  const sun = at("2026-12-27", 9), mon = at("2026-12-28", 9);

  it("start each day unticked, keeping everything else", () => {
    expect(ticked(mk({}, sun), sun, at("2026-12-27", 23))).toBe(true);
    expect(ticked(mk({}, sun), sun, at("2026-12-28", 1))).toBe(true); // still the evening before
    expect(forToday(mk({}, sun), mon, mon).subtasks).toEqual([{ id: "s", title: "s", done: false, priority: 1, section: "Kitchen" }]);
  });
  it("go by the last save when the tick has no time", () => {
    expect(ticked(mk(), sun, mon)).toBe(false);
    expect(ticked(mk(), mon, mon)).toBe(true);
  });
  it("stay ticked on finished tasks and ones that aren't daily", () => {
    expect(ticked(mk({ done: true }, sun), sun, mon)).toBe(true);
    expect(ticked(mk({ repeat: { every: 1, unit: "week" } }, sun), sun, mon)).toBe(true);
    expect(ticked(mk({ repeat: undefined }, sun), sun, mon)).toBe(true);
  });
});

describe("tasks on a repeating block", () => {
  const at = (day: string, h: number) => new Date(`${day}T${String(h).padStart(2, "0")}:00:00`).getTime();
  const mk = (id: string, x: Partial<Task> = {}): Task => ({ id, title: id, tags: [], done: false, created: 0, repeat: { every: 1, unit: "day" }, ...x });
  const b = { series: "s", taskIds: ["a"] };
  const ids = (tasks: Task[], day: string, now: number, block: { series?: string; taskIds: string[] } = b) =>
    blockTasks(block, Object.fromEntries(tasks.map((t) => [t.id, t])), day, now).map((t) => t.id);
  const now = at("2026-12-27", 10);
  const done = mk("a", { done: true, doneAt: now });
  const next = mk("b", { origin: "a" });

  it("keeps today's ticked and shows the next one from tomorrow", () => {
    expect(ids([mk("a")], "2026-12-27", now)).toEqual(["a"]);
    expect(ids([done, next], "2026-12-27", now)).toEqual(["a"]);
    expect(ids([done, next], "2026-12-28", now)).toEqual(["b"]);
    expect(ids([done, next], "2026-12-26", now)).toEqual([]); // missed
  });
  it("still works when the first one was deleted", () => {
    expect(ids([next], "2026-12-28", now)).toEqual(["b"]);
  });
  it("counts just after midnight as the evening before", () => {
    const late = at("2026-12-28", 0);
    expect(ids([mk("a")], "2026-12-27", late)).toEqual(["a"]);
    const t = mk("a", { done: true, doneAt: late });
    expect(ids([t, next], "2026-12-27", late)).toEqual(["a"]);
    expect(ids([t, next], "2026-12-28", late)).toEqual(["b"]);
  });
  it("drops one whose repeat has ended, and keeps a plain task ticked", () => {
    expect(ids([done], "2026-12-28", now)).toEqual([]);
    expect(ids([mk("a", { repeat: undefined, done: true, doneAt: now })], "2026-12-28", now)).toEqual(["a"]);
  });
  it("shows exactly its own tasks on a block that doesn't repeat", () => {
    expect(ids([done, next], "2026-12-28", now, { taskIds: ["a"] })).toEqual(["a"]);
  });
});

describe("repeating", () => {
  const today = "2026-12-21"; // Monday
  it("steps from the due date", () => {
    expect(nextDue("2026-12-21", { every: 1, unit: "day" }, today)).toBe("2026-12-22");
    expect(nextDue("2026-12-21", { every: 1, unit: "week" }, today)).toBe("2026-12-28");
    expect(nextDue("2026-12-21", { every: 2, unit: "week" }, today)).toBe("2027-01-04");
    expect(nextDue("2026-12-24", { every: 1, unit: "day" }, today)).toBe("2026-12-25"); // ticked early
  });
  it("skips weekends for weekdays", () => {
    expect(nextDue("2026-12-25", { every: 1, unit: "weekday" }, "2026-12-25")).toBe("2026-12-28"); // Fri -> Mon
  });
  it("keeps the day of the month, clamped", () => {
    expect(nextDue("2027-01-31", { every: 1, unit: "month" }, "2027-01-31")).toBe("2027-02-28");
    expect(nextDue("2027-02-28", { every: 1, unit: "month" }, "2027-02-28")).toBe("2027-03-28");
    expect(nextDue("2026-12-21", { every: 1, unit: "year" }, today)).toBe("2027-12-21");
  });
  it("jumps past today when overdue", () => {
    expect(nextDue("2026-12-15", { every: 1, unit: "day" }, today)).toBe("2026-12-22");
    expect(nextDue("2026-12-16", { every: 1, unit: "week" }, today)).toBe("2026-12-23");
  });
  it("labels", () => {
    expect(repeatLabel({ every: 1, unit: "weekday" })).toBe("Weekdays");
    expect(repeatLabel({ every: 3, unit: "day" })).toBe("Every 3 days");
    expect(repeatLabel({ every: 3, unit: "day", from: "done" })).toBe("3 days after done");
    expect(repeatLabel({ every: 1, unit: "week", from: "done" })).toBe("1 week after done");
    expect(repeatEndLabel({ every: 1, unit: "day" })).toBe("");
    expect(repeatEndLabel({ every: 1, unit: "day", count: 3 })).toBe("3 left");
    expect(repeatEndLabel({ every: 1, unit: "day", until: "2027-01-05" })).toMatch(/^until .*5/);
  });
  it("ends on a date", () => {
    const r = { every: 1, unit: "day" as const, until: "2026-12-22" };
    expect(nextRepeat("2026-12-21", r, today)).toEqual({ due: "2026-12-22", repeat: r });
    expect(nextRepeat("2026-12-22", r, "2026-12-22")).toBeNull();
    expect(nextRepeat("2026-12-18", { ...r, from: "done" }, "2026-12-22")).toBeNull();
  });
  it("ends after a number of times", () => {
    const r = { every: 1, unit: "week" as const, count: 2 };
    const next = nextRepeat("2026-12-21", r, today);
    expect(next).toEqual({ due: "2026-12-28", repeat: { ...r, count: 1 } });
    expect(nextRepeat(next!.due, next!.repeat, "2026-12-28")).toBeNull();
  });
});
describe("splitPasted", () => {
  it("makes one task per line, without list markers or numbering", () => {
    expect(splitPasted("1. Preheat the oven\n2) Mix the flour\n\n• Add eggs\n- [ ] Bake 20 min\nStep 5: Let it cool\n☐ Eat")).toEqual([
      "Preheat the oven", "Mix the flour", "Add eggs", "Bake 20 min", "Let it cool", "Eat",
    ]);
  });

  it("keeps a line's own numbers, tags and priority", () => {
    expect(splitPasted("Buy 2 kg flour #shop !1\n3 eggs")).toEqual(["Buy 2 kg flour #shop !1", "3 eggs"]);
  });

  it("skips blank and decoration-only lines, and handles Windows line breaks", () => {
    expect(splitPasted("  Clean up  \r\n----\r\n•\r\n   \r\nDone  ")).toEqual(["Clean up", "Done"]);
  });

  it("gives one line back for single-line text", () => {
    expect(splitPasted("Just one thing")).toEqual(["Just one thing"]);
  });

  it("strips a lettered list marker but not a word", () => {
    expect(splitPasted("a. First\nb) Second\nA great idea")).toEqual(["First", "Second", "A great idea"]);
  });
});

describe("pastDayLabel", () => {
  const now = new Date(2026, 11, 21, 9); // Mon 21 Dec
  it("says yesterday, the weekday within the past week, or the date", () => {
    expect(pastDayLabel("2026-12-20", now)).toBe("Yesterday");
    expect(pastDayLabel("2026-12-19", now)).toBe(new Date(2026, 11, 19).toLocaleDateString(undefined, { weekday: "short" }));
    expect(pastDayLabel("2026-12-03", now)).toBe(new Date(2026, 11, 3).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(pastDayLabel("2025-12-03", now)).toContain("2025");
  });
});

describe("searchTasks", () => {
  const t = (id: string, extra: Partial<Task>): Task => ({ id, title: id, done: false, tags: [], created: 0, ...extra });
  const list = [
    t("a", { title: "Buy oat milk", tags: ["shop"] }),
    t("b", { title: "Email Sam", notes: "about the café invoice", tags: ["work"] }),
    t("c", { title: "Trip", subtasks: [{ id: "s", title: "Pack passport", done: false }] }),
    t("d", { title: "Read article", url: "https://example.com/milk-facts", done: true }),
  ];
  const ids = (q: string) => searchTasks(list, q).map((x) => x.id);

  it("matches title, description, tags, subtasks and link, ignoring case and accents", () => {
    expect(ids("MILK")).toEqual(["a", "d"]);
    expect(ids("cafe")).toEqual(["b"]);
    expect(ids("#work")).toEqual(["b"]);
    expect(ids("passport")).toEqual(["c"]);
  });

  it("needs every word, in any order and field", () => {
    expect(ids("milk #shop")).toEqual(["a"]);
    expect(ids("sam invoice")).toEqual(["b"]);
    expect(ids("milk passport")).toEqual([]);
  });

  it("finds nothing for an empty search", () => {
    expect(ids("   ")).toEqual([]);
  });
});
