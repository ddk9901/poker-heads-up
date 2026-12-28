import { describe, expect, it } from "vitest";
import { betScale, fromPosition, SCALE_MAX, toPosition } from "./bet-scale";
import { Game } from "./game";

/** The player's scale before the flop as the button, or on a flop with a pot of `potBb` big blinds. */
function scaleFor(startBb: number, potBb?: number, level = 0) {
  const game = new Game();
  game.startMatch(startBb);
  game.startHand(undefined, level);
  if (potBb !== undefined) {
    game.act(0, potBb > 1 ? { kind: "raiseTo", to: (potBb / 2) * game.bb } : { kind: "call" });
    game.act(1, { kind: "call" });
    game.dealNext();
    game.act(1, { kind: "check" });
  }
  const { minTo, maxTo } = game.legal(0);
  return betScale(game, minTo!, maxTo!);
}

describe("bet slider scale", () => {
  it("runs from the minimum to all-in", () => {
    for (const scale of [scaleFor(200), scaleFor(200, 12), scaleFor(5), scaleFor(100000), scaleFor(200, 12, 3)]) {
      expect(fromPosition(scale, 0)).toBe(scale.minTo);
      expect(fromPosition(scale, SCALE_MAX)).toBe(scale.maxTo);
      expect(toPosition(scale, scale.minTo)).toBe(0);
      expect(toPosition(scale, scale.maxTo)).toBeCloseTo(SCALE_MAX);
      let last = 0;
      for (let p = 0; p <= SCALE_MAX; p++) {
        const to = fromPosition(scale, p);
        expect(to).toBeGreaterThanOrEqual(last);
        expect(to).toBeLessThanOrEqual(scale.maxTo);
        last = to;
      }
    }
  });

  it("marks the pot fractions, far enough apart to read", () => {
    const scale = scaleFor(200, 12);
    expect(scale.marks).toEqual([
      { label: "1/3", to: 8 },
      { label: "1/2", to: 12 },
      { label: "2/3", to: 16 },
      { label: "ポット", to: 24 },
    ]);
    const at = scale.marks.map((m) => toPosition(scale, m.to));
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(100);
    for (const mark of scale.marks) expect(fromPosition(scale, Math.round(toPosition(scale, mark.to)))).toBe(mark.to);
  });

  it("leaves out sizes below the minimum raise or above the stack", () => {
    // Raising 1/3 of the pot would be less than the minimum raise.
    expect(scaleFor(200).marks.map((m) => m.label)).toEqual(["1/2", "2/3", "ポット"]);
    // 4BB behind into a pot of 6BB.
    expect(scaleFor(7, 6).marks.map((m) => m.label)).toEqual(["1/3", "1/2", "2/3"]);
  });
});
