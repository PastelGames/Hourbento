import { describe, expect, it } from "vitest";
import { easeTo, lockWheel, rubber, snapDay, springStep, type WheelLock } from "./axisScroll";

const run = (events: [number, number, number][]) => {
  let l: WheelLock | null = null;
  return events.map(([dx, dy, t]) => (l = lockWheel(l, dx, dy, t)).axis);
};

describe("one direction at a time", () => {
  it("keeps the direction a gesture started in", () => {
    expect(run([[2, 10, 0], [9, 10, 16], [12, 10, 32], [15, 10, 48]])).toEqual(["y", "y", "y", "y"]);
    expect(run([[10, 2, 0], [10, 9, 16], [10, 14, 32]])).toEqual(["x", "x", "x"]);
  });
  it("starts over after a pause", () => {
    expect(run([[0, 10, 0], [10, 0, 400]])).toEqual(["y", "x"]);
  });
  it("lets a clear swipe the other way take over while the last one coasts", () => {
    expect(run([[0, 40, 0], [15, 2, 16], [30, 1, 32]])).toEqual(["y", "y", "x"]);
  });
  it("eases the same distance at any frame rate", () => {
    const one = easeTo(0, 100, 32, 70);
    expect(easeTo(easeTo(0, 100, 16, 70), 100, 16, 70)).toBeCloseTo(one);
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(100);
  });
  it("settles on a day, and a flick goes at least one over", () => {
    const stops = [0, 118, 236, 300];
    expect(snapDay(stops, 50, 0)).toBe(0);
    expect(snapDay(stops, 70, 0)).toBe(118);
    expect(snapDay(stops, 10, 0.4)).toBe(118);
    expect(snapDay(stops, 230, -0.4)).toBe(118);
    expect(snapDay(stops, 300, 2)).toBe(300);
  });
  it("bounces a little and comes back", () => {
    expect(rubber(10)).toBeLessThan(10);
    expect(Math.abs(rubber(-5000))).toBeLessThan(80);
    let s = { x: 0, v: 2 }, peak = 0;
    for (let i = 0; i < 90; i++) { s = springStep(s.x, s.v, 16); peak = Math.max(peak, s.x); }
    expect(peak).toBeGreaterThan(30);
    expect(Math.abs(s.x)).toBeLessThan(0.3);
  });
});
