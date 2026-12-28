import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Block } from "./engine";
import { knownPlaces, matchPlaces, placeAlerts, roundTravel, tripsToRefresh, type TaskPlace } from "./places";
import type { Task } from "./tasks";

const now = new Date(2026, 11, 28, 9, 0);
const shop: TaskPlace = { name: "Market", address: "1 High St", lat: 51.50001, lng: -0.1, on: "arrive" };
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: id, done: false, tags: [], created: 0, ...extra });

describe("place alerts", () => {
  it("one per place, direction and distance, with its tasks together", () => {
    const r = placeAlerts([
      task("Milk", { place: shop, created: 2 }), task("Eggs", { place: { ...shop, lat: 51.50002 }, priority: 1 }),
      task("Lock up", { place: { ...shop, on: "leave" } }), task("Bread", { place: { ...shop, within: 1000 } }),
    ], now);
    expect(r.map((x) => [x.title, x.body, x.on, x.radius])).toEqual([
      ["2 tasks · Arriving at Market", "Eggs, Milk", "arrive", 150],
      ["Lock up", "Leaving Market", "leave", 150],
      ["Bread", "Arriving at Market", "arrive", 1000],
    ]);
  });
  it("leaves out done tasks, places not looked up yet, and ones due after tomorrow", () => {
    const r = placeAlerts([
      task("done", { place: shop, done: true }), task("typed", { place: { name: "Somewhere", on: "arrive" } }),
      task("far", { place: { ...shop, lat: 1 }, due: "2026-12-30" }), task("tomorrow", { place: { ...shop, lat: 2 }, due: "2026-12-29" }),
      task("late", { place: { ...shop, lat: 3 }, due: "2026-12-01" }), task("plain"),
    ], now);
    expect(r.map((x) => x.title)).toEqual(["tomorrow", "late"]);
  });
});

describe("places used before", () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v),
      key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; },
    });
  });
  it("come from tasks, blocks and trips, most used first, without deleted ones", () => {
    const home = { name: "Home", lat: 1, lng: 2 };
    const { on: _, ...plain } = shop;
    localStorage.setItem("planner:task-a", JSON.stringify(task("a", { place: shop })));
    localStorage.setItem("planner:task-b", JSON.stringify({ id: "b", deleted: true }));
    localStorage.setItem("planner:2026-12-28", JSON.stringify([
      { id: "x", place: home }, { id: "y", place: plain, trip: { mode: "drive", from: home } }, { id: "z", place: home }, { id: "w", location: "typed" }]));
    expect(knownPlaces()).toEqual([home, plain]);
    expect(matchPlaces(knownPlaces(), "high mar").map((p) => p.name)).toEqual(["Market"]);
  });
});

describe("travel estimates", () => {
  it("round up to 5 minutes", () => {
    expect([0.4, 5, 11.2, 20.01].map(roundTravel)).toEqual([5, 5, 15, 25]);
  });
  it("refresh only estimated trips in the next few hours", () => {
    const b = (id: string, start: number, extra: Partial<Block> = {}): Block =>
      ({ id, title: id, start, end: start + 60, color: "0", place: { name: "x", lat: 1, lng: 1 }, trip: { mode: "drive" }, ...extra });
    expect(tripsToRefresh([b("past", 500), b("soon", 600), b("byhand", 620, { trip: undefined }), b("tonight", 1200)], 540).map((x) => x.id)).toEqual(["soon"]);
  });
});
