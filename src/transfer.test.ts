import { describe, expect, it } from "vitest";
import { Game } from "./game";
import { recordHand, type MatchRecord } from "./match-record";
import { emptyTendencies } from "./tendencies";
import { exportText, handKey, ImportError, newParts, parseImport, type PlayData } from "./transfer";

function sample(): PlayData {
  const game = new Game();
  game.startHand();
  game.act(0, { kind: "raiseTo", to: 6 });
  game.act(1, { kind: "fold" });
  const match: MatchRecord = { id: "1-a", startedAt: 5, durationMs: 9, startBb: 200, levelMinutes: 3, hands: 1, result: null };
  return {
    matches: [match],
    hands: [recordHand(game, "1-a")],
    baselines: { "2-b": { ...emptyTendencies(), bet: { times: 1, chances: 2 } } },
  };
}
const nothing = { matches: [], handKeys: new Set<string>(), baselines: {} };

describe("export and import", () => {
  it("reads back what it wrote", () => {
    const data = sample();
    data.hands.push({ ...data.hands[0]!, number: 2, play: null, ignored: true });
    expect(parseImport(exportText(data))).toEqual(data);
  });

  it("rejects anything damaged", () => {
    const broken = (change: (file: any) => void) => {
      const file = JSON.parse(exportText(sample()));
      change(file);
      return () => parseImport(JSON.stringify(file));
    };
    expect(() => parseImport("{")).toThrow(ImportError);
    expect(() => parseImport("null")).toThrow(ImportError);
    expect(broken((f) => (f.app = "other"))).toThrow(ImportError);
    expect(broken((f) => (f.format = 2))).toThrow("新しいバージョン");
    expect(broken((f) => delete f.hands)).toThrow(ImportError);
    expect(broken((f) => (f.matches[0].id = '"><img src=x>'))).toThrow(ImportError);
    expect(broken((f) => (f.hands[0].matchId = "missing"))).toThrow(ImportError);
    expect(broken((f) => (f.hands[0].hero[0].r = 15))).toThrow(ImportError);
    expect(broken((f) => (f.hands[0].change = "1"))).toThrow(ImportError);
    expect(broken((f) => (f.hands[0].play.actions[0].kind = "bluff"))).toThrow(ImportError);
    expect(broken((f) => (f.baselines["2-b"].bet.times = 3))).toThrow(ImportError);
  });

  it("adds only what is missing", () => {
    const data = sample();
    expect(newParts(nothing, data)).toEqual(data);
    const here = { matches: data.matches, handKeys: new Set(data.hands.map(handKey)), baselines: data.baselines };
    expect(newParts(here, data)).toEqual({ matches: [], hands: [], baselines: {} });
  });

  it("extends a match that was exported again later, but never shortens it", () => {
    const early = sample();
    const late: PlayData = {
      ...early,
      matches: [{ ...early.matches[0]!, hands: 2, result: "win" }],
      hands: [early.hands[0]!, { ...early.hands[0]!, number: 2 }],
    };
    const has = (d: PlayData) => ({ matches: d.matches, handKeys: new Set(d.hands.map(handKey)), baselines: d.baselines });
    expect(newParts(has(early), late)).toEqual({ matches: late.matches, hands: [late.hands[1]], baselines: {} });
    expect(newParts(has(late), early)).toEqual({ matches: [], hands: [], baselines: {} });
  });
});
