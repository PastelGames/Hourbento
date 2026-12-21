import { describe, expect, it } from "vitest";
import { BUILT_IN, inkFor, resolveHex, slotOf } from "./palette";

const classic = BUILT_IN[0];
const short = { id: "s", name: "s", colors: ["#111111", "#eeeeee"] };

describe("palette", () => {
  it("maps old colour names to slots", () => {
    expect(slotOf("pink")).toBe(0);
    expect(slotOf("sky")).toBe(4);
    expect(resolveHex("sky", classic)).toBe(classic.colors[4]);
  });
  it("keeps custom colours as they are", () => {
    expect(slotOf("#123abc")).toBeNull();
    expect(resolveHex("#123abc", short)).toBe("#123abc");
  });
  it("wraps slots on shorter palettes", () => {
    expect(resolveHex("3", short)).toBe("#eeeeee");
  });
  it("picks readable text", () => {
    expect(inkFor("#4285f4")).toBe("#ffffff");
    expect(inkFor("#f4c430")).toBe("#202124");
    expect(inkFor("#ffe28a")).toBe("#202124");
    expect(inkFor("#005f73")).toBe("#ffffff");
  });
});
