import { describe, expect, it } from "vitest";
import { cards } from "./cards";
import { cpuAction } from "./cpu";
import { Game } from "./game";

/** What the CPU does first on the button with these cards, over many tries. */
function openings(first: string, second: string): Set<string> {
  const game = new Game();
  game.startMatch(100);
  game.button = 0;
  game.startHand(cards(`${first} Kc ${second} Kd 9s 8h 6d 5s 4c`).reverse());
  expect(game.seats[1].hole).toEqual(cards(`${first} ${second}`));
  return new Set(Array.from({ length: 300 }, () => cpuAction(game).kind));
}

describe("limping", () => {
  it("folds or raises the weakest hands, but never limps them", () => {
    expect(openings("7h", "2s")).toEqual(new Set(["fold", "raiseTo"]));
  });

  it("still limps hands with enough points", () => {
    expect(openings("Jh", "2s")).toEqual(new Set(["call", "raiseTo"]));
  });
});
