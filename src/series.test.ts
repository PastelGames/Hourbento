import { describe, expect, it } from "vitest";
import type { Block } from "./engine";
import { emptyState, markEdited, nthOf, occurs, plan, ruleLabel, weekSeriesId, type RepeatRule, type Series } from "./series";

const s = (rule: RepeatRule, from = "2026-12-21", extra: Partial<Series> = {}): Series =>
  ({ id: "s1", title: "Gym", color: "1", start: 420, end: 480, from, rule, ...extra });
const on = (x: Series, keys: string[]) => keys.filter((k) => occurs(x, k));
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8) + i)).toISOString().slice(0, 10));
const blk = (id: string, start: number, extra: Partial<Block> = {}): Block => ({ id, title: id, start, end: start + 60, color: "0", ...extra });
const store = (m: Record<string, Block[]>) => (k: string) => m[k] ?? [];
const noTpl: Block[][] = [[], [], [], [], [], [], []];

describe("rules", () => {
  // Mon 21 Dec 2026
  it("daily, every n days, weekdays", () => {
    expect(on(s({ freq: "day", every: 1 }), days("2026-12-21", 3))).toHaveLength(3);
    expect(on(s({ freq: "day", every: 3 }), days("2026-12-21", 7))).toEqual(["2026-12-21", "2026-12-24", "2026-12-27"]);
    expect(on(s({ freq: "day", every: 1, weekdays: true }), days("2026-12-24", 5))).toEqual(["2026-12-24", "2026-12-25", "2026-12-28"]);
  });
  it("weekly on some days, every n weeks", () => {
    expect(on(s({ freq: "week", every: 1, days: [1, 4] }), days("2026-12-21", 14))).toEqual(["2026-12-21", "2026-12-24", "2026-12-28", "2026-12-31"]);
    expect(on(s({ freq: "week", every: 2, days: [2] }), days("2026-12-21", 21))).toEqual(["2026-12-22", "2027-01-05"]);
    expect(on(s({ freq: "week", every: 1 }), days("2026-12-21", 8))).toEqual(["2026-12-21", "2026-12-28"]); // start day
  });
  it("monthly on a date (clamped) or the nth weekday", () => {
    expect(on(s({ freq: "month", every: 1 }, "2027-01-31"), ["2027-02-28", "2027-03-31", "2027-03-28"])).toEqual(["2027-02-28", "2027-03-31"]);
    expect(on(s({ freq: "month", every: 1, nth: 2, nthDow: 2 }), ["2027-01-12", "2027-01-05", "2027-02-09"])).toEqual(["2027-01-12", "2027-02-09"]);
    expect(on(s({ freq: "month", every: 1, nth: -1, nthDow: 5 }), ["2027-01-29", "2027-01-22", "2027-04-30"])).toEqual(["2027-01-29", "2027-04-30"]);
    expect(on(s({ freq: "month", every: 3 }), ["2027-01-21", "2027-03-21", "2027-03-21".replace("03", "03")])).toEqual(["2027-03-21", "2027-03-21"]);
  });
  it("respects until", () => {
    expect(on(s({ freq: "day", every: 1 }, "2026-12-21", { until: "2026-12-22" }), days("2026-12-21", 4))).toHaveLength(2);
  });
  it("labels", () => {
    expect(ruleLabel({ freq: "day", every: 1, weekdays: true }, "2026-12-21")).toBe("Every weekday");
    expect(ruleLabel({ freq: "week", every: 1, days: [4, 1] }, "2026-12-21")).toBe("Weekly on Mon, Thu");
    expect(ruleLabel({ freq: "week", every: 2 }, "2026-12-22")).toBe("Every 2 weeks on Tue");
    expect(ruleLabel({ freq: "month", every: 1 }, "2026-12-15")).toBe("Monthly on day 15");
    expect(ruleLabel({ freq: "month", every: 1, nth: -1, nthDow: 5 }, "2026-12-25")).toBe("Monthly on the last Friday");
    expect(nthOf("2026-12-22")).toEqual({ nth: 4, last: false, dow: 2 });
  });
});

describe("filling days", () => {
  const weekly = s({ freq: "week", every: 1, days: [1] });
  it("fills occurrences up to a day, once", () => {
    const st = { ...emptyState(), list: [weekly] };
    const r = plan(st, store({}), noTpl, "2026-12-21", "2027-01-04");
    expect(Object.keys(r.updates)).toEqual(["2026-12-21", "2026-12-28", "2027-01-04"]);
    expect(r.updates["2026-12-28"][0]).toMatchObject({ title: "Gym", start: 420, series: "s1" });
    expect(r.state.filled.s1).toBe("2027-01-04");
    // a deleted occurrence doesn't come back
    const again = plan(r.state, store({}), noTpl, "2026-12-21", "2027-01-04");
    expect(again.updates).toEqual({});
  });

  it("adds next to existing blocks, and adopts an identical one", () => {
    const st = { ...emptyState(), list: [weekly] };
    const r = plan(st, store({ "2026-12-21": [blk("x", 600)], "2026-12-28": [{ ...blk("y", 420), title: "Gym" }] }), noTpl, "2026-12-21", "2026-12-28");
    expect(r.updates["2026-12-21"].map((b) => b.id)).toEqual(["x", "s1_20261221"]);
    expect(r.updates["2026-12-28"]).toEqual([{ ...blk("y", 420), title: "Gym", series: "s1" }]);
  });

  it("changing a series replaces untouched occurrences and keeps edited ones", () => {
    const st = { ...emptyState(), list: [{ ...weekly, start: 480, end: 540 }], filled: { s1: "2027-01-04" } };
    const got = store({
      "2026-12-28": [{ ...blk("a", 420), series: "s1" }],
      "2027-01-04": [{ ...blk("b", 300), series: "s1", edited: true }],
    });
    const r = plan(st, got, noTpl, "2026-12-21", "2027-01-04", [{ id: "s1", from: "2026-12-28" }]);
    expect(r.updates["2026-12-28"]).toMatchObject([{ start: 480, series: "s1" }]);
    expect(r.updates["2027-01-04"]).toBeUndefined(); // already has its (edited) occurrence
  });

  it("the default week repeats from its start day; changes apply from tomorrow", () => {
    const tpl = [[], [blk("t1", 420)], [], [], [], [], []] as Block[][]; // Monday
    const st0 = emptyState("2026-12-28");
    const r = plan(st0, store({}), tpl, "2026-12-21", "2027-01-11");
    expect(Object.keys(r.updates)).toEqual(["2026-12-28", "2027-01-04", "2027-01-11"]);
    const id = weekSeriesId("t1");
    expect(r.state.week[id].from).toBe("2026-12-28");

    const days2 = { ...r.updates };
    const moved = [[], [blk("t1", 540)], [], [], [], [], []] as Block[][];
    const r2 = plan(r.state, store(days2), moved, "2026-12-28", "2027-01-11");
    expect(r2.updates["2026-12-28"]).toBeUndefined(); // today stays
    expect(r2.updates["2027-01-04"]).toMatchObject([{ start: 540 }]);

    // removed from the default week: future untouched occurrences go
    const r3 = plan(r2.state, store({ ...days2, ...r2.updates }), noTpl, "2026-12-28", "2027-01-11");
    expect(r3.updates["2027-01-04"]).toEqual([]);
    expect(r3.state.week[id]).toBeUndefined();
  });

  it("marks occurrences moved or changed by hand", () => {
    const occ = { ...blk("o", 420), series: "s1" };
    const before = store({ "2026-12-21": [occ], "2026-12-22": [] });
    const same = markEdited({ "2026-12-21": [occ] }, before);
    expect(same["2026-12-21"][0].edited).toBeUndefined();
    const longer = markEdited({ "2026-12-21": [{ ...occ, end: 540 }] }, before);
    expect(longer["2026-12-21"][0].edited).toBe(true);
    const movedDay = markEdited({ "2026-12-21": [], "2026-12-22": [occ] }, before);
    expect(movedDay["2026-12-22"][0].edited).toBe(true);
    // re-linked to another series (split): not "edited"
    const relinked = markEdited({ "2026-12-21": [{ ...occ, series: "s2", end: 540 }] }, before);
    expect(relinked["2026-12-21"][0].edited).toBeUndefined();
  });
});
