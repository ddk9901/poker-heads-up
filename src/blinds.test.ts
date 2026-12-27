import { describe, expect, it } from "vitest";
import { LEVELS, levelAt } from "./blinds";

describe("blind schedule", () => {
  it("goes up at each interval and stops at the last level", () => {
    expect(levelAt(0, 2)).toBe(0);
    expect(levelAt(119_999, 2)).toBe(0);
    expect(levelAt(120_000, 2)).toBe(1);
    expect(levelAt(10 * 60_000, 2)).toBe(5);
    expect(levelAt(24 * 60 * 60_000, 2)).toBe(LEVELS.length - 1);
  });

  it("never goes up when disabled", () => {
    expect(levelAt(60 * 60_000, 0)).toBe(0);
  });
});
