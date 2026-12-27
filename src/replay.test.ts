import { describe, expect, it } from "vitest";
import { LEVELS } from "./blinds";
import { cpuAction } from "./cpu";
import { Game, type PlayerAction } from "./game";
import { recordHand, type HandRecord, type MatchRecord } from "./match-record";
import { migrate, observeHand, observeHands, playFromLines } from "./replay";
import { addTendencies, emptyTendencies, observe, type Tendencies } from "./tendencies";

function randomAction(game: Game): PlayerAction {
  const legal = game.legal(0);
  const roll = Math.random();
  if (legal.minTo !== null && roll < 0.35) {
    const spread = Math.random() < 0.15 ? 1 : Math.random() * 0.1;
    return { kind: "raiseTo", to: Math.round(legal.minTo + (legal.maxTo! - legal.minTo) * spread) };
  }
  if (legal.check) return { kind: "check" };
  return roll < 0.55 && legal.fold ? { kind: "fold" } : { kind: "call" };
}

/** Play matches at rising blinds, returning each hand with what was observed live. */
function play(matches: number, startBb: number) {
  const records: MatchRecord[] = [];
  const hands: HandRecord[] = [];
  const seen: Tendencies[] = [];
  for (let m = 0; m < matches; m++) {
    const game = new Game();
    game.startMatch(startBb);
    const id = `m${m}`;
    for (let n = 0; n < 40 && game.phase !== "match_over"; n++) {
      game.startHand(undefined, Math.min(LEVELS.length - 1, Math.floor(n / 4)));
      let live = emptyTendencies();
      while (game.phase === "betting" || game.phase === "between") {
        if (game.phase === "between") game.dealNext();
        else if (game.toAct === 1) game.act(1, cpuAction(game));
        else {
          const action = randomAction(game);
          live = addTendencies(live, observe(game, action));
          game.act(0, action);
        }
      }
      hands.push(recordHand(game, id));
      seen.push(live);
    }
    records.push({ id, startedAt: m, durationMs: 0, startBb, levelMinutes: 3, hands: game.handNumber, result: null });
  }
  return { records, hands, seen };
}

const sum = (list: Tendencies[]) => list.reduce(addTendencies, emptyTendencies());

describe("replaying recorded hands", () => {
  it("observes the same as when the hands were played", () => {
    for (const startBb of [5, 37, 200]) {
      const { hands, seen } = play(12, startBb);
      expect(hands.length).toBeGreaterThan(12);
      hands.forEach((hand, i) => expect(observeHand(hand)).toEqual(seen[i]));
    }
  });

  it("recovers the play of old records from their log", () => {
    for (const startBb of [5, 37, 200]) {
      for (const hand of play(12, startBb).hands) {
        // A split pot after a blind put someone all-in mentions no amount, so the blinds are unknown.
        const known = hand.lines.some((line) => line.includes("BB）"));
        expect(playFromLines(hand.lines)).toEqual(known ? hand.play : null);
      }
    }
  });

  it("does not count hands that were cleared or make no sense", () => {
    const [hand] = play(1, 200).hands;
    expect(observeHands([{ ...hand!, ignored: true }])).toEqual(emptyTendencies());
    expect(observeHand({ ...hand!, play: { button: 0, sb: 1, actions: [{ seat: 1, kind: "check" }] } })).toBeNull();
    expect(observeHand({ ...hand!, play: { button: 0, sb: 3, actions: [] } })).toBeNull();
    expect(playFromLines(["???"])).toBeNull();
  });
});

describe("migrating old records", () => {
  const strip = (hands: HandRecord[]) => hands.map(({ play: _, ...old }) => old);

  it("keeps the total the same and separates what no hand explains", () => {
    const { records, hands, seen } = play(5, 200);
    const earlier = { ...emptyTendencies(), bet: { times: 7, chances: 9 } };
    const total = addTendencies(sum(seen), earlier);
    const { hands: updated, baseline } = migrate(records, strip(hands), total);
    expect(baseline).toEqual(earlier);
    expect(addTendencies(baseline, observeHands(updated))).toEqual(total);
  });

  it("does not bring back tendencies the player had cleared", () => {
    const { records, hands, seen } = play(5, 200);
    const cut = hands.findIndex((h) => h.matchId === "m3");
    const total = sum(seen.slice(cut));
    const { hands: updated, baseline } = migrate(records, strip(hands), total);
    expect(addTendencies(baseline, observeHands(updated))).toEqual(total);
  });
});
