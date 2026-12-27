import { describe, expect, it } from "vitest";
import { markSpot } from "./lanes";

const at = (lane: number, of: number, titled = false) => ({ lane, of, titled });

describe("markSpot", () => {
  it("takes the whole column when nothing is under it", () => {
    expect(markSpot([])).toEqual({ left: 0, right: 1, on: "empty" });
  });
  it("stays on a lone block", () => {
    expect(markSpot([at(0, 1, true)])).toEqual({ left: 0, right: 1, on: "title" });
  });
  it("goes over the block whose title is out of the way", () => {
    expect(markSpot([at(0, 2), at(1, 2, true)])).toEqual({ left: 0, right: 0.5, on: "body" });
    expect(markSpot([at(0, 2, true), at(1, 2)])).toEqual({ left: 0.5, right: 1, on: "body" });
  });
  it("prefers empty space, joined across lanes", () => {
    expect(markSpot([at(0, 2)])).toEqual({ left: 0.5, right: 1, on: "empty" });
    const s = markSpot([at(0, 3, true)]);
    expect(s.left).toBeCloseTo(1 / 3);
    expect(s).toMatchObject({ right: 1, on: "empty" });
  });
  it("never straddles two blocks, even when it must cover a title", () => {
    expect(markSpot([at(0, 2, true), at(1, 2, true)])).toEqual({ left: 0.5, right: 1, on: "title" });
  });
});
