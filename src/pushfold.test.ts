import { describe, expect, it } from "vitest";
import { cards, type Card } from "./cards";
import { cpuAction } from "./cpu";
import { Game } from "./game";
import { handIndex, shouldCallPush, shouldPush } from "./pushfold";

const hand = (codes: string) => cards(codes) as [Card, Card];

/** Deal `cpu` to the CPU, seated on the button or in the big blind. */
function deal(cpu: string, stackBb: number, cpuOnButton: boolean): Game {
  const game = new Game();
  game.startMatch(stackBb);
  if (cpuOnButton) game.button = 0;
  const [a, b] = cpu.split(" ");
  const order = cpuOnButton ? `${a} 2c ${b} 3d` : `2c ${a} 3d ${b}`;
  game.startHand(cards(`${order} 9s 8h 6d 5s 4c`).reverse());
  return game;
}

describe("push or fold", () => {
  it("gives every starting hand its own index", () => {
    expect(handIndex(...hand("As Ah"))).toBe(0);
    expect(handIndex(...hand("Ks As"))).toBe(1);
    expect(handIndex(...hand("Ks Ah"))).toBe(13);
    expect(handIndex(...hand("2s 2h"))).toBe(168);
  });

  it("matches well-known ranges", () => {
    expect(shouldPush(...hand("2s 2h"), 10)).toBe(true);
    expect(shouldPush(...hand("Ah 2c"), 10)).toBe(true);
    expect(shouldPush(...hand("7h 2c"), 10)).toBe(false);
    expect(shouldPush(...hand("7h 2c"), 1)).toBe(true);
    expect(shouldCallPush(...hand("Ah 9c"), 10)).toBe(true);
    expect(shouldCallPush(...hand("Jh 4c"), 10)).toBe(false);
    expect(shouldCallPush(...hand("Ah 9c"), 200)).toBe(false);
    expect(shouldCallPush(...hand("As Ah"), 200)).toBe(true);
  });

  it("moves all-in or folds from the button with a short stack", () => {
    expect(cpuAction(deal("Ah 2s", 8, true))).toEqual({ kind: "raiseTo", to: 16 });
    expect(cpuAction(deal("7h 2s", 8, true))).toEqual({ kind: "fold" });
  });

  it("answers an all-in from the big blind by the table at any depth", () => {
    for (const [cpu, depth, kind] of [["Ah 9s", 10, "call"], ["Jh 4s", 10, "fold"], ["Kh Ts", 200, "fold"], ["Ah As", 200, "call"]] as const) {
      const game = deal(cpu, depth, false);
      game.act(0, { kind: "raiseTo", to: depth * 2 });
      expect(cpuAction(game)).toEqual({ kind });
    }
  });

  it("uses the shorter of the two stacks", () => {
    const game = new Game();
    game.startMatch(100);
    game.button = 0;
    game.seats[0].stack = 10;
    game.startHand(cards("7h 2c 2s 3d 9s 8h 6d 5s 4c").reverse());
    expect(cpuAction(game)).toEqual({ kind: "fold" });
  });
});
