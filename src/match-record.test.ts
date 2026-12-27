import { describe, expect, it } from "vitest";
import { cards } from "./cards";
import { Game } from "./game";
import { durationText, matchResult, recordHand, summarize, type MatchRecord } from "./match-record";

const deck = () => cards("Ah 2c Kh 7d As Kd 2h 9c 3s").reverse();

describe("match records", () => {
  it("keeps the CPU's cards private when it was not shown down", () => {
    const game = new Game();
    game.startHand(deck());
    game.act(0, { kind: "fold" });
    const hand = recordHand(game, "m");
    expect(hand).toMatchObject({ matchId: "m", number: 1, cpu: null, board: [], winner: 1, change: -1, stacks: [199, 201] });
    expect(hand.hero).toEqual(cards("Ah Kh"));
    expect(hand.lines).toContain("あなた: フォールド");
  });

  it("records a showdown, with only that hand's actions", () => {
    const game = new Game();
    game.startHand();
    game.act(0, { kind: "fold" });
    game.startHand(cards("2c Ah 7d Kh As Kd 2h 9c 3s").reverse());
    while (game.phase === "betting" || game.phase === "between") {
      if (game.phase === "between") game.dealNext();
      else game.act(game.toAct!, game.legal(game.toAct!).check ? { kind: "check" } : { kind: "call" });
    }
    const hand = recordHand(game, "m");
    expect(hand.cpu).toEqual(cards("2c 7d"));
    expect(hand.board).toHaveLength(5);
    expect(hand.change).toBe(2);
    expect(hand.lines[0]).toBe("— ハンド 2 —");
    expect(matchResult(game)).toBeNull();
  });

  it("counts only finished matches in the totals", () => {
    const match = (result: MatchRecord["result"], durationMs: number): MatchRecord => ({
      id: "", startedAt: 0, durationMs, startBb: 200, levelMinutes: 3, hands: 1, result,
    });
    expect(summarize([match("win", 100), match("loss", 300), match("win", 200), match(null, 9999)])).toEqual({
      wins: 2, losses: 1, winRate: 2 / 3, averageMs: 200,
    });
    expect(summarize([match(null, 5)]).winRate).toBeNull();
  });

  it("formats durations", () => {
    expect(durationText(45_900)).toBe("45秒");
    expect(durationText(605_000)).toBe("10分5秒");
    expect(durationText(3_600_000)).toBe("1時間0分0秒");
  });
});
