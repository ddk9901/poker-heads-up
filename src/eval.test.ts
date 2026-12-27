import { describe, expect, it } from "vitest";
import { card, cards, unseenCards } from "./cards";
import { estimateEquity, rankBest, rankFive } from "./eval";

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

  it("treats every card the player cannot see as possible", () => {
    const known = cards("Ah Kd 2c 7s 9h");
    const unseen = unseenCards(known);
    expect(unseen).toHaveLength(47);
    for (const c of known) expect(unseen).not.toContainEqual(c);
  });

  it("estimates equity from hole cards and board", () => {
    expect(estimateEquity(cards("As Ks"), cards("Qs Js Ts"), 50)).toBe(1);
    expect(estimateEquity(cards("2c 7d"), cards("As Ks Qs Js Ts"), 50)).toBe(0.5);
  });

  it("rejects a bogus card", () => {
    expect(() => card("1x")).toThrow();
  });
});
