import { expect, it } from "vitest";
import { clampHour, DEFAULT_HOUR } from "./hourZoom";

it("keeps the hour height within limits", () => {
  expect(clampHour(80)).toBe(80);
  expect(clampHour(1)).toBe(48);
  expect(clampHour(9999)).toBe(192);
  expect(clampHour(0)).toBe(DEFAULT_HOUR); // nothing saved yet
  expect(clampHour(NaN)).toBe(DEFAULT_HOUR);
});
