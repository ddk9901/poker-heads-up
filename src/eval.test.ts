import { describe, expect, it } from "vitest";
import { card, cards, freshDeck } from "./cards";
import { rankBest, rankFive, rankSeven, strength } from "./eval";

describe("hand evaluator", () => {
  it("ranks categories and kickers", () => {
    const royal = rankFive(cards("As Ks Qs Js Ts"));
    const wheel = rankFive(cards("Ah 2d 3c 4s 5h"));
    const six = rankFive(cards("6h 2d 3c 4s 5h"));
    const quads = rankFive(cards("9c 9d 9h 9s 2c"));
    const boat = rankFive(cards("Kc Kd Kh 2s 2c"));
    const flush = rankFive(cards("Ah Kh 9h 4h 2h"));
    const trips = rankFive(cards("Qc Qd Qh As 2c"));
    const two = rankFive(cards("Ac Ad Kc Kd 2h"));
    const pairA = rankFive(cards("Ac Ad Kc Qd 2h"));
    const pairK = rankFive(cards("Kc Kd Qc Jd 9h"));

    expect(royal.name).toBe("ロイヤルフラッシュ");
    expect(wheel.name).toBe("ストレート（5ハイ）");
    expect(royal.score).toBeGreaterThan(quads.score);
    expect(quads.score).toBeGreaterThan(boat.score);
    expect(boat.score).toBeGreaterThan(flush.score);
    expect(six.score).toBeGreaterThan(wheel.score);
    expect(pairA.score).toBeGreaterThan(pairK.score);
    expect(trips.score).toBeGreaterThan(two.score);
  });

  it("uses the best five cards out of seven", () => {
    const hero = rankBest(cards("Ah Kd Ad Ac As Kh 9h"));
    const villain = rankBest(cards("7c 6d Ad Ac As Qh 9d"));
    expect(hero.name).toContain("フォーカード");
    expect(hero.score).toBeGreaterThan(villain.score);
  });

  it("chops the same board straight", () => {
    const board = cards("As Kh Qd Jc Td");
    const hero = rankBest([...cards("2c 7d"), ...board]);
    const cpu = rankBest([...cards("3c 8d"), ...board]);
    expect(hero.score).toBe(cpu.score);
    expect(hero.name).toContain("ストレート");
  });

  it("scores fast exactly as it does card by card", () => {
    for (let i = 0; i < 3000; i++) {
      const seven = freshDeck().slice(0, 7);
      const ids = seven.map((c) => (c.r - 2) * 4 + c.s);
      expect(strength(ids[0]!, ids[1]!, Int32Array.from(ids.slice(2)))).toBe(rankSeven(seven).score);
    }
  });

  it("rejects a bogus card", () => {
    expect(() => card("1x")).toThrow();
  });
});
