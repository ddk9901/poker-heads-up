import { describe, expect, it } from "vitest";
import { cards } from "./cards";
import { Game } from "./game";
import { addTendencies, adjustments, emptyTendencies, observe, readsFrom, type Tendencies } from "./tendencies";

const with_ = (part: Partial<Tendencies>): Tendencies => ({ ...emptyTendencies(), ...part });

describe("player tendencies", () => {
  it("records what the player does, street by street", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand(cards("Ah 2c Kh 7d As Kd 2h 9c 3s").reverse());
    expect(observe(game, { kind: "raiseTo", to: 5 })).toEqual(
      with_({ enter: { times: 1, chances: 1 }, openRaise: { times: 1, chances: 1 } }),
    );
    game.act(0, { kind: "raiseTo", to: 5 });
    game.act(1, { kind: "raiseTo", to: 15 });
    expect(observe(game, { kind: "fold" })).toEqual(with_({ foldPreflop: { times: 1, chances: 1 } }));
    game.act(0, { kind: "call" });
    game.dealNext();
    game.act(1, { kind: "check" });
    expect(observe(game, { kind: "check" })).toEqual(with_({ bet: { times: 0, chances: 1 } }));
    game.act(0, { kind: "check" });
    game.dealNext();
    game.act(1, { kind: "raiseTo", to: 10 });
    expect(observe(game, { kind: "fold" })).toEqual(with_({ foldPostflop: { times: 1, chances: 1 } }));
  });

  it("ignores preflop play with a short stack", () => {
    const game = new Game();
    game.startMatch(10);
    game.startHand();
    expect(observe(game, { kind: "fold" })).toEqual(emptyTendencies());
  });

  it("trusts a tendency more as the sample grows", () => {
    const few = readsFrom(with_({ foldPostflop: { times: 3, chances: 3 } })).foldPostflop;
    const many = readsFrom(with_({ foldPostflop: { times: 300, chances: 300 } })).foldPostflop;
    expect(few).toBeGreaterThan(0);
    expect(few).toBeLessThan(0.1);
    expect(many).toBeGreaterThan(0.5);
    expect(Object.values(readsFrom(emptyTendencies())).every((v) => Math.abs(v) < 1e-9)).toBe(true);
  });

  it("explains the adjustments it leads to", () => {
    expect(adjustments(readsFrom(emptyTendencies()))).toEqual([]);
    expect(adjustments(readsFrom(with_({ foldPostflop: { times: 90, chances: 100 } }))).join()).toContain("ブラフを増やす");
    expect(adjustments(readsFrom(with_({ foldPostflop: { times: 5, chances: 100 } }))).join()).toContain("ブラフを減らし");
  });

  it("adds records together", () => {
    const one = with_({ bet: { times: 1, chances: 2 } });
    expect(addTendencies(one, one).bet).toEqual({ times: 2, chances: 4 });
  });
});
