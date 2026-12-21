import { describe, expect, it } from "vitest";
import { allTags, parseTask, taskText, type Task } from "./tasks";
import { isSyncedKey } from "./db";

describe("tasks", () => {
  it("pulls #tags out of the text", () => {
    expect(parseTask("Email Sam #work about #Launch")).toEqual({ title: "Email Sam about", tags: ["work", "launch"] });
    expect(parseTask("#home")).toEqual({ title: "", tags: ["home"] });
    expect(parseTask("Fix issue#42 #dev-ops #dev-ops")).toEqual({ title: "Fix issue#42", tags: ["dev-ops"] });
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
