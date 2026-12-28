import { describe, expect, it } from "vitest";
import { acrossDays, applyEdit, DEFAULT_BOUNDS, insertBlock, moveFreely, moveGroup, widen, withTravel, type Block, type Mode } from "./engine";

const blk = (id: string, start: number, end: number): Block => ({ id, title: id, start, end, color: "" });
const pos = (bs: Block[]) => Object.fromEntries(bs.map((b) => [b.id, [b.start, b.end]]));

// a 9:00-10:00, b 10:00-11:00, c 11:00-12:00
const day = [blk("a", 540, 600), blk("b", 600, 660), blk("c", 660, 720)];

describe("push", () => {
  it("moving down cascades into neighbours below", () => {
    expect(pos(applyEdit(day, { kind: "move", id: "a", delta: 30 }, "push"))).toEqual({
      a: [570, 630], b: [630, 690], c: [690, 750],
    });
  });
  it("moving up cascades into neighbours above", () => {
    expect(pos(applyEdit(day, { kind: "move", id: "c", delta: -30 }, "push"))).toEqual({
      a: [510, 570], b: [570, 630], c: [630, 690],
    });
  });
  it("growing the bottom edge pushes below", () => {
    expect(pos(applyEdit(day, { kind: "resize-end", id: "b", delta: 15 }, "push"))).toEqual({
      a: [540, 600], b: [600, 675], c: [675, 735],
    });
  });
  it("growing the top edge pushes above", () => {
    expect(pos(applyEdit(day, { kind: "resize-start", id: "b", delta: -15 }, "push"))).toEqual({
      a: [525, 585], b: [585, 660], c: [660, 720],
    });
  });
  it("stops at the end of the day", () => {
    const late = [blk("a", 1320, 1380), blk("b", 1380, 1440)];
    expect(pos(applyEdit(late, { kind: "move", id: "a", delta: 60 }, "push"))).toEqual({
      a: [1320, 1380], b: [1380, 1440],
    });
  });
  it("leaves gaps alone until reached", () => {
    const gap = [blk("a", 540, 600), blk("b", 660, 720)];
    expect(pos(applyEdit(gap, { kind: "move", id: "a", delta: 30 }, "push"))).toEqual({
      a: [570, 630], b: [660, 720],
    });
  });
});

describe("shrink", () => {
  it("shrinks the neighbour below", () => {
    expect(pos(applyEdit(day, { kind: "move", id: "a", delta: 30 }, "shrink"))).toEqual({
      a: [570, 630], b: [630, 660], c: [660, 720],
    });
  });
  it("pushes once a neighbour hits minimum length", () => {
    expect(pos(applyEdit(day, { kind: "move", id: "a", delta: 60 }, "shrink"))).toEqual({
      a: [600, 660], b: [660, 675], c: [675, 720],
    });
  });
  it("shrinks the neighbour above", () => {
    expect(pos(applyEdit(day, { kind: "resize-start", id: "b", delta: -45 }, "shrink"))).toEqual({
      a: [540, 555], b: [555, 660], c: [660, 720],
    });
  });
});

describe("calendar walls", () => {
  const B = DEFAULT_BOUNDS;
  // a 9-10, b 10-11; a calendar event sits 11:00-11:30
  const two = [blk("a", 540, 600), blk("b", 600, 660)];
  const wall = [{ start: 660, end: 690 }];

  it("push jumps a neighbour past the event", () => {
    expect(pos(applyEdit(two, { kind: "move", id: "a", delta: 15 }, "push", B, wall))).toEqual({
      a: [555, 615], b: [690, 750],
    });
  });
  it("push upward jumps above the event", () => {
    // event 10:00-10:30, a 10:30-11:30 under it, b 11:30-12:30
    const up = [blk("a", 630, 690), blk("b", 690, 750)];
    const ev = [{ start: 600, end: 630 }];
    expect(pos(applyEdit(up, { kind: "move", id: "b", delta: -30 }, "push", B, ev))).toEqual({
      a: [540, 600], b: [660, 720],
    });
  });
  it("the dragged block itself can sit on an event", () => {
    expect(pos(applyEdit(two, { kind: "move", id: "b", delta: 15 }, "push", B, wall))).toEqual({
      a: [540, 600], b: [615, 675],
    });
  });
  it("cascades after the jump", () => {
    const three = [...two, blk("c", 690, 750)];
    expect(pos(applyEdit(three, { kind: "move", id: "a", delta: 15 }, "push", B, wall))).toEqual({
      a: [555, 615], b: [690, 750], c: [750, 810],
    });
  });
  it("shrink starts the neighbour after the event when it still fits", () => {
    // b 10:00-12:00 with the event inside it is ignored (b already overlaps it)
    const ev = [{ start: 615, end: 630 }];
    const ab = [blk("a", 540, 600), blk("b", 630, 720)];
    expect(pos(applyEdit(ab, { kind: "resize-end", id: "a", delta: 30 }, "shrink", B, ev))).toEqual({
      a: [540, 630], b: [630, 720],
    });
  });
  it("a block already on an event isn't flung past it", () => {
    const on = [blk("a", 540, 600), blk("b", 600, 660)];
    const ev = [{ start: 600, end: 630 }]; // b already overlaps this
    expect(pos(applyEdit(on, { kind: "move", id: "a", delta: 15 }, "push", B, ev))).toEqual({
      a: [555, 615], b: [615, 675],
    });
  });
  it("stops if the jump would leave the day", () => {
    const late = [blk("a", 1320, 1380), blk("b", 1380, 1410)];
    const ev = [{ start: 1410, end: 1440 }];
    expect(pos(applyEdit(late, { kind: "move", id: "a", delta: 15 }, "push", B, ev))).toEqual({
      a: [1320, 1380], b: [1380, 1410],
    });
  });
});

describe("insert (moving to another day)", () => {
  // a 10:00-11:00, b 11:00-11:30 already on the target day
  const target = [blk("a", 600, 660), blk("b", 660, 690)];
  it("pushes later blocks down and earlier ones up", () => {
    expect(pos(insertBlock(target, blk("x", 630, 690), "push"))).toEqual({
      a: [570, 630], b: [690, 720], x: [630, 690],
    });
  });
  it("respects calendar walls", () => {
    const wall = [{ start: 690, end: 720 }];
    expect(pos(insertBlock(target, blk("x", 660, 690), "push", DEFAULT_BOUNDS, wall))).toEqual({
      a: [600, 660], b: [720, 750], x: [660, 690],
    });
  });
  it("free mode just drops it", () => {
    expect(pos(insertBlock(target, blk("x", 630, 690), "free"))).toEqual({
      a: [600, 660], b: [660, 690], x: [630, 690],
    });
  });
  it("overlaps rather than pushing off the day", () => {
    const late = [blk("a", 1380, 1440)];
    expect(pos(insertBlock(late, blk("x", 1380, 1440), "push"))).toEqual({
      a: [1380, 1440], x: [1380, 1440],
    });
  });
});

describe("pushing into the next day", () => {
  const drag = (days: Block[][], id: string, delta: number, mode: Mode = "push", fixed: { start: number; end: number }[][] = []) =>
    acrossDays(days, new Set([id]), mode, fixed, (b) =>
      [applyEdit(days[0], { kind: "move", id, delta }, mode, b, fixed[0]), ...days.slice(1)]).map(pos);
  const late = [blk("a", 1260, 1320), blk("b", 1320, 1380), blk("c", 1380, 1440)];

  it("moves what's pushed past midnight to the start of the next day, in order", () => {
    expect(drag([late, []], "a", 30)).toEqual([{ a: [1290, 1350], b: [1350, 1410] }, { c: [0, 60] }]);
    expect(drag([late, []], "a", 90)).toEqual([{ a: [1350, 1410] }, { b: [0, 60], c: [60, 120] }]);
  });
  it("the dragged block stays in its day", () => {
    expect(drag([late, []], "a", 900)).toEqual([{ a: [1380, 1440] }, { b: [0, 60], c: [60, 120] }]);
  });
  it("pushes the next day's blocks, only as far as needed", () => {
    expect(drag([late, [blk("x", 30, 90), blk("y", 540, 600)]], "a", 30)[1]).toEqual({ c: [0, 60], x: [60, 120], y: [540, 600] });
  });
  it("runs on into the day after", () => {
    expect(drag([late, [blk("x", 0, 1440)], []], "a", 30)).toEqual([{ a: [1290, 1350], b: [1350, 1410] }, { c: [0, 60] }, { x: [0, 1440] }]);
  });
  it("goes around the next day's calendar events, leaving blocks before it alone", () => {
    expect(drag([late, [blk("x", 0, 30)]], "a", 30, "push", [[], [{ start: 0, end: 480 }]])[1]).toEqual({ x: [0, 30], c: [480, 540] });
  });
  it("shrinks first, and gives the length back on the next day", () => {
    expect(drag([late, []], "a", 90, "shrink")[0]).toEqual({ a: [1350, 1410], b: [1410, 1425], c: [1425, 1440] });
    expect(drag([late, []], "a", 105, "shrink")).toEqual([{ a: [1365, 1425], b: [1425, 1440] }, { c: [0, 60] }]);
  });
  it("stops at midnight when there's no day left to push into", () => {
    expect(drag([late], "a", 30)).toEqual([pos(late)]);
  });
  it("a selected block on the next day doesn't give way", () => {
    const days = [late, [blk("g", 0, 60)]];
    const ids = new Set(["a", "g"]);
    expect(acrossDays(days, ids, "push", [], (b) => moveGroup(days, ids, { delta: 30, days: 0 }, "push", b)).map(pos))
      .toEqual([{ a: [1290, 1350], b: [1350, 1410] }, { g: [30, 90], c: [90, 150] }]);
  });
});

describe("pushing into the previous day", () => {
  /** Drags a block on the last of `days`. */
  const drag = (days: Block[][], id: string, delta: number, mode: Mode = "push", fixed: { start: number; end: number }[][] = []) => {
    const at = days.length - 1;
    return acrossDays(days, new Set([id]), mode, fixed, (b) =>
      days.map((d, i) => (i === at ? applyEdit(d, { kind: "move", id, delta }, mode, b, fixed[at]) : d))).map(pos);
  };
  const early = [blk("a", 0, 60), blk("b", 60, 120), blk("c", 120, 180)];

  it("moves what's pushed up past midnight to the end of the day before, in order", () => {
    expect(drag([[], early], "c", -30)).toEqual([{ a: [1380, 1440] }, { b: [30, 90], c: [90, 150] }]);
    expect(drag([[], early], "c", -900)).toEqual([{ a: [1320, 1380], b: [1380, 1440] }, { c: [0, 60] }]);
  });
  it("pushes that day's blocks up, and on into the day before it", () => {
    expect(drag([[blk("y", 540, 600), blk("x", 1350, 1410)], early], "c", -30)[0]).toEqual({ a: [1380, 1440], x: [1320, 1380], y: [540, 600] });
    expect(drag([[], [blk("x", 0, 1440)], early], "c", -30).slice(0, 2)).toEqual([{ x: [0, 1440] }, { a: [1380, 1440] }]);
  });
  it("goes around that day's calendar events", () => {
    expect(drag([[], early], "c", -30, "push", [[{ start: 1380, end: 1440 }], []])[0]).toEqual({ a: [1320, 1380] });
  });
  it("shrinks first, and gives the length back", () => {
    expect(drag([[], early], "c", -90, "shrink")).toEqual([{}, { a: [0, 15], b: [15, 30], c: [30, 90] }]);
    expect(drag([[], early], "c", -105, "shrink")).toEqual([{ a: [1380, 1440] }, { b: [0, 15], c: [15, 75] }]);
  });
  it("stops at midnight when there's no day before to push into", () => {
    expect(drag([early], "c", -30)).toEqual([pos(early)]);
  });
  it("leaves days it doesn't reach as they are", () => {
    const days = [[blk("z", 0, 60)], [], early];
    const r = acrossDays(days, new Set(["c"]), "push", [], (b) => [days[0], days[1], applyEdit(early, { kind: "move", id: "c", delta: -30 }, "push", b)]);
    expect(r[0]).toBe(days[0]);
  });
  it("a block dropped in can push both ways at once", () => {
    const full = [blk("a", 0, 720), blk("b", 720, 1440)];
    expect(acrossDays([[], full, []], new Set(["x"]), "push", [], (b) => [[], insertBlock(full, blk("x", 690, 750), "push", b), []]).map(pos))
      .toEqual([{ a: [720, 1440] }, { x: [690, 750] }, { b: [0, 720] }]);
  });
});

describe("free", () => {
  it("lets blocks overlap", () => {
    expect(pos(applyEdit(day, { kind: "move", id: "a", delta: 30 }, "free"))).toEqual({
      a: [570, 630], b: [600, 660], c: [660, 720],
    });
  });
});

describe("moving several blocks", () => {
  const go = (days: Block[][], ids: string[], delta: number, d = 0, mode: Mode = "push", fixed: { start: number; end: number }[][] = []) =>
    moveGroup(days, new Set(ids), { delta, days: d }, mode, DEFAULT_BOUNDS, fixed);

  it("with one block it does the same as a single drag", () => {
    const walls = [{ start: 690, end: 750 }];
    for (const mode of ["push", "shrink", "free"] as const)
      for (const id of ["a", "b", "c"])
        for (const delta of [-600, -90, -45, -15, 15, 30, 60, 120, 900])
          expect(pos(go([day], [id], delta, 0, mode, [walls])[0]), `${mode} ${id} ${delta}`)
            .toEqual(pos(applyEdit(day, { kind: "move", id, delta }, mode, DEFAULT_BOUNDS, walls)));
  });
  it("keeps the spacing and pushes what's below", () => {
    expect(pos(go([day], ["a", "b"], 30)[0])).toEqual({ a: [570, 630], b: [630, 690], c: [690, 750] });
  });
  it("carries along a block caught in the middle, both ways", () => {
    expect(pos(go([day], ["a", "c"], 30)[0])).toEqual({ a: [570, 630], b: [630, 690], c: [690, 750] });
    expect(pos(go([day], ["a", "c"], -30)[0])).toEqual({ a: [510, 570], b: [570, 630], c: [630, 690] });
  });
  it("free: only the group moves", () => {
    expect(pos(go([day], ["a", "b"], 30, 0, "free")[0])).toEqual({ a: [570, 630], b: [630, 690], c: [660, 720] });
  });
  it("stops together at the edge of the day, on every day", () => {
    const [x, y] = go([[blk("a", 60, 120)], [blk("b", 540, 600)]], ["a", "b"], -300);
    expect([pos(x), pos(y)]).toEqual([{ a: [0, 60] }, { b: [480, 540] }]);
  });
  it("moves to other days, making room there, and stays within the days shown", () => {
    const week = [[blk("a", 540, 600), blk("b", 600, 660)], [blk("x", 570, 630), blk("w", 500, 560)], [blk("z", 0, 60)]];
    const r = go(week, ["a", "b"], 0, 1);
    expect(r[0]).toEqual([]);
    expect(pos(r[1])).toEqual({ a: [540, 600], b: [600, 660], x: [660, 720], w: [480, 540] });
    expect(r[2]).toBe(week[2]);
    expect(pos(go(week, ["a", "x"], 0, 5)[2])).toMatchObject({ x: [570, 630] });
    expect(go(week, ["a", "x"], 0, -3)).toBe(week);
  });
});

describe("travel time", () => {
  const trip = (id: string, start: number, end: number, travel?: number, travelBack?: number): Block => ({ ...blk(id, start, end), travel, travelBack });
  const edit = (d: Block[], e: Parameters<typeof applyEdit>[1], mode: Mode = "push", walls: { start: number; end: number }[] = []) =>
    withTravel([d], ([w]) => [applyEdit(w, e, mode, DEFAULT_BOUNDS, walls)])[0];

  it("is kept free when a neighbour pushes, both ways", () => {
    const d = [blk("a", 540, 600), trip("b", 630, 690, 30, 15), blk("c", 705, 765)];
    expect(pos(edit(d, { kind: "move", id: "a", delta: 15 }))).toEqual({ a: [555, 615], b: [645, 705], c: [720, 780] });
    expect(pos(edit(d, { kind: "move", id: "c", delta: -15 }))).toEqual({ a: [525, 585], b: [615, 675], c: [690, 750] });
  });
  it("pushes neighbours when its own block moves, and keeps its length", () => {
    const d = [blk("a", 540, 600), trip("b", 630, 690, 30)];
    const r = edit(d, { kind: "move", id: "b", delta: -15 });
    expect(pos(r)).toEqual({ a: [525, 585], b: [615, 675] });
    expect(r[1].travel).toBe(30);
  });
  it("doesn't shrink: only the block does, down to the minimum", () => {
    const d = [blk("a", 540, 600), trip("b", 630, 690, 30)];
    expect(pos(edit(d, { kind: "move", id: "a", delta: 30 }, "shrink"))).toEqual({ a: [570, 630], b: [660, 690] });
    expect(pos(edit(d, { kind: "move", id: "a", delta: 60 }, "shrink"))).toEqual({ a: [600, 660], b: [690, 705] });
    expect(pos(edit(d, { kind: "resize-end", id: "b", delta: -300 }))).toMatchObject({ b: [630, 645] });
  });
  it("stays clear of calendar events", () => {
    const d = [blk("a", 540, 600), trip("b", 630, 690, 30)];
    expect(pos(edit(d, { kind: "move", id: "a", delta: 15 }, "push", [{ start: 700, end: 720 }]))).toMatchObject({ b: [750, 810] });
  });
  it("a short block under someone's travel stays on its side", () => {
    const d = [blk("a", 585, 600), trip("b", 600, 660, 30)];
    expect(pos(edit(d, { kind: "move", id: "b", delta: 15 }))).toEqual({ a: [585, 600], b: [615, 675] });
    expect(pos(edit(d, { kind: "move", id: "b", delta: -15 }))).toEqual({ a: [540, 555], b: [585, 645] });
  });
  it("moves with a group and into the next day", () => {
    const g = withTravel([[trip("a", 540, 600, 30), blk("b", 480, 510)]], (w) => moveGroup(w, new Set(["a"]), { delta: -30, days: 0 }, "push"))[0];
    expect(pos(g)).toEqual({ a: [510, 570], b: [450, 480] });
    const before = [[blk("a", 1320, 1380), trip("b", 1410, 1440, 30)], []];
    const r = withTravel(before, (w) => acrossDays(w, new Set(["a"]), "push", [], (b) => [applyEdit(w[0], { kind: "move", id: "a", delta: 30 }, "push", b), w[1]]));
    expect([pos(r[0]), pos(r[1])]).toEqual([{ a: [1350, 1410] }, { b: [30, 60] }]);
  });
  it("is cut off at midnight, and unchanged days stay the same array", () => {
    expect(widen(trip("a", 10, 60, 30))).toMatchObject({ start: 0, end: 60, travel: 10 });
    const d = [trip("a", 10, 60, 30)];
    expect(withTravel([d], (w) => w)[0]).toBe(d);
    expect(edit(d, { kind: "move", id: "a", delta: 60 })[0]).toMatchObject({ start: 70, end: 120, travel: 30 });
  });
});

describe("running past midnight", () => {
  const one = new Set(["a"]);
  const view = (from: number, to: number) => ({ from, to });
  const free = (days: Block[][], edit: Partial<Parameters<typeof moveFreely>[2]>, v = view(1, 2)) =>
    moveFreely(days, one, { kind: "move", delta: 0, days: 0, ...edit }, v).map(pos);
  const late = [[], [blk("a", 1380, 1440)], []];

  it("moves half over the end of the day, and only so far that some stays on screen", () => {
    expect(free(late, { delta: 30 })).toEqual([{}, { a: [1410, 1470] }, {}]);
    expect(free(late, { delta: 600 })).toEqual([{}, { a: [1425, 1485] }, {}]);
  });
  it("moved up over the start of the day, it's kept on the day before", () => {
    expect(free([[], [blk("a", 0, 60)], []], { delta: -30 })).toEqual([{ a: [1410, 1470] }, {}, {}]);
    expect(free([[blk("a", 1410, 1470)], [], []], { delta: 30 })).toEqual([{}, { a: [0, 60] }, {}]);
  });
  it("moves across columns", () => {
    expect(free([[blk("a", 1410, 1470)], [], []], { days: 1 }, view(0, 3))).toEqual([{}, { a: [1410, 1470] }, {}]);
    expect(free(late, { days: 9 }, view(0, 3))).toEqual([{}, {}, { a: [1380, 1440] }]);
  });
  it("resizes over midnight, but not by drifting sideways", () => {
    expect(free(late, { kind: "resize-end", delta: -1380, days: 1 }, view(0, 3))[1]).toEqual({ a: [1380, 1500] });
    expect(free([[], [blk("a", 540, 600)], []], { kind: "resize-end", delta: 60, days: 1 }, view(0, 3))[1]).toEqual({ a: [540, 660] });
    expect(free([[], [blk("a", 0, 60)], []], { kind: "resize-start", delta: 1380, days: -1 }, view(0, 3))).toEqual([{ a: [1380, 1500] }, {}, {}]);
  });
  it("leaves the other days as they are", () => {
    const r = moveFreely(late, one, { kind: "move", delta: 30, days: 0 }, view(1, 2));
    expect(r[0]).toBe(late[0]);
    expect(r[2]).toBe(late[2]);
  });

  // push: "n" runs 11:30pm to 12:30am
  const night = [[blk("m", 1320, 1380), blk("n", 1410, 1470)], [blk("x", 30, 90)], []];
  const push = (days: Block[][], at: number, id: string, delta: number, mode: Mode = "push") =>
    acrossDays(days, new Set([id]), mode, [], (b, ws) =>
      days.map((d, i) => (i === at ? applyEdit(d, { kind: "move", id, delta }, mode, b, ws[at]) : d))).map(pos);

  it("an edit elsewhere leaves it alone", () => {
    expect(push(night, 0, "m", 15)).toEqual([{ m: [1335, 1395], n: [1410, 1470] }, { x: [30, 90] }, {}]);
  });
  it("pushed further over, it pushes the next day", () => {
    expect(push(night, 0, "m", 45)).toEqual([{ m: [1365, 1425], n: [1425, 1485] }, { x: [45, 105] }, {}]);
  });
  it("moves on whole once its start is pushed over", () => {
    expect(push(night, 0, "m", 60)).toEqual([{ m: [1380, 1440] }, { n: [0, 60], x: [60, 120] }, {}]);
  });
  it("can be dragged in push mode, both ways", () => {
    expect(push(night, 0, "n", -60)).toEqual([{ m: [1290, 1350], n: [1350, 1410] }, { x: [30, 90] }, {}]);
    expect(push(night, 0, "n", 15)).toEqual([{ m: [1320, 1380], n: [1425, 1485] }, { x: [45, 105] }, {}]);
  });
  it("blocks pushed up on the next day jump over it", () => {
    const days = [[blk("n", 1410, 1470)], [blk("x", 30, 90), blk("y", 90, 150)], []];
    expect(push(days, 1, "y", -15)).toEqual([{ n: [1320, 1380], x: [1380, 1440] }, { y: [75, 135] }, {}]);
  });
  it("a group with one in it moves in push mode", () => {
    const days = [[blk("m", 1320, 1380), blk("n", 1395, 1455)], []];
    const ids = new Set(["m", "n"]);
    const go = (delta: number) => acrossDays(days, ids, "push", [], (b, ws) => moveGroup(days, ids, { delta, days: 0 }, "push", b, ws)).map(pos);
    expect(go(30)[0]).toEqual({ m: [1350, 1410], n: [1425, 1485] });
    expect(go(-60)[0]).toEqual({ m: [1260, 1320], n: [1335, 1395] });
  });
  it("keeps its travel back after midnight", () => {
    expect(widen({ ...blk("n", 1410, 1470), travelBack: 30 })).toMatchObject({ start: 1410, end: 1500 });
  });
});
