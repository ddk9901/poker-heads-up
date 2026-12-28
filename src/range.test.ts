import { describe, expect, it } from "vitest";
import { cards } from "./cards";
import { cpuAction, cpuDecision } from "./cpu";
import { STANDARD_STYLE } from "./cpu-rules";
import { Game, type PlayerAction, type SeatIndex } from "./game";
import { playerRange, rangeEquity } from "./range";
import { NO_READS } from "./tendencies";

const rule = STANDARD_STYLE.values.range;

/** The player is on the button; `deck` is player, CPU, player, CPU, then the board. */
function play(deck: string, actions: [SeatIndex, PlayerAction][], stackBb = 100): Game {
  const game = new Game();
  game.startMatch(stackBb);
  game.startHand(cards(deck).reverse());
  for (const [seat, action] of actions) {
    while (game.phase === "between") game.dealNext();
    game.act(seat, action);
  }
  while (game.phase === "between") game.dealNext();
  return game;
}
const to = (n: number): PlayerAction => ({ kind: "raiseTo", to: n });
const check: PlayerAction = { kind: "check" };
const call: PlayerAction = { kind: "call" };
const equity = (game: Game) => rangeEquity(game.seats[1].hole, game.board, playerRange(game, rule), 300);

describe("the player's likely hands", () => {
  const deck = "2c Ah 7d 8s As Kd 8h 4c 3s";
  const flop: [SeatIndex, PlayerAction][] = [[0, to(5)], [1, call], [1, check]];

  it("leaves out the cards the CPU can see", () => {
    const range = playerRange(play(deck, []), rule);
    expect(range.filter((weight) => weight > 0)).toHaveLength((50 * 49) / 2);
  });

  it("does not depend on the cards the player really holds", () => {
    // Settled on the river, where nothing is left to chance.
    const line: [SeatIndex, PlayerAction][] = [[0, call], [1, check], [1, check], [0, check], [1, check], [0, check], [1, check], [0, to(4)]];
    const weak = play("2c Ah 7d 8s As Kd 8h 4c 3s", line);
    const strong = play("Ac Ah Ad 8s As Kd 8h 4c 3s", line);
    const seen = equity(weak);
    expect(Math.abs(seen - equity(strong))).toBeLessThan(0.03);
  });

  it("expects better hands after each bet, and more so after a big one", () => {
    // The CPU has a pair of eights under the ace and king.
    const medium = "2c Qh 7d 8s As Kd 8h 4c 3s";
    const before = equity(play(medium, flop));
    const small = equity(play(medium, [...flop, [0, to(4)]]));
    const big = equity(play(medium, [...flop, [0, to(20)]]));
    expect(small).toBeLessThan(before);
    expect(big).toBeLessThan(small);
  });

  it("trusts the bets of a frequent bettor less", () => {
    const game = play("2c Qh 7d 8s As Kd 8h 4c 3s", [...flop, [0, to(10)]]);
    const against = (bet: number) =>
      rangeEquity(game.seats[1].hole, game.board, playerRange(game, rule, { ...NO_READS, bet }), 300);
    expect(against(0.4)).toBeGreaterThan(against(-0.3));
  });
});

describe("the CPU's use of them", () => {
  it("gives up a weak pair against three big bets", () => {
    const line: [SeatIndex, PlayerAction][] = [
      [0, to(5)], [1, call], [1, check], [0, to(10)], [1, call], [1, check], [0, to(30)], [1, call], [1, check], [0, to(90)],
    ];
    const game = play("Ac 5h Kc 4s As Kd 4h 9c Js", line);
    for (let i = 0; i < 20; i++) expect(cpuAction(game)).toEqual({ kind: "fold" });
  });

  it("raises a very strong hand without moving in for a deep stack", () => {
    const game = play("2c As 7d Ad Ah Ac 8h 4c 3s", [[0, to(5)], [1, call], [1, check], [0, to(5)]], 200);
    const { action } = cpuDecision(game);
    expect(action.kind).toBe("raiseTo");
    expect(action.kind === "raiseTo" && action.to).toBeLessThan(60);
  });

  it("folds a middling hand to a huge raise, but not aces", () => {
    const facing = (a: string, b: string) => play(`2c ${a} 7d ${b} As Kd 8h 4c 3s`, [[0, to(5)], [1, to(15)], [0, to(150)]]);
    expect(cpuAction(facing("9h", "8h"))).toEqual({ kind: "fold" });
    expect(cpuAction(facing("Ah", "Ad")).kind).not.toBe("fold");
  });
});
