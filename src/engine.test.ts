import { describe, expect, it } from "vitest";
import { applyEdit, type Block } from "./engine";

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

describe("free", () => {
  it("lets blocks overlap", () => {
    expect(pos(applyEdit(day, { kind: "move", id: "a", delta: 30 }, "free"))).toEqual({
      a: [570, 630], b: [600, 660], c: [660, 720],
    });
  });
});
