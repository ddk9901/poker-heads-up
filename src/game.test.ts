import { describe, expect, it } from "vitest";
import { cards, type Card } from "./cards";
import { cpuAction } from "./cpu";
import { Game, type PlayerAction, type SeatIndex } from "./game";

function deckFromDealOrder(order: string): Card[] {
  return cards(order).slice().reverse();
}

function playChecks(game: Game): void {
  let guard = 0;
  while (game.phase !== "hand_over" && game.phase !== "match_over") {
    if (++guard > 40) throw new Error("hand did not finish");
    if (game.phase === "between") {
      game.dealNext();
      continue;
    }
    const seat = game.toAct;
    if (seat === null) throw new Error("no actor");
    const legal = game.legal(seat);
    if (legal.check) game.act(seat, { kind: "check" });
    else if (legal.call > 0) game.act(seat, { kind: "call" });
    else throw new Error("expected check or call");
  }
}

function randomAction(game: Game, seat: SeatIndex): PlayerAction {
  const legal = game.legal(seat);
  const options: PlayerAction[] = [];
  if (legal.fold) options.push({ kind: "fold" });
  if (legal.check) options.push({ kind: "check" });
  if (legal.call > 0) options.push({ kind: "call" });
  if (legal.minTo != null && legal.maxTo != null) {
    options.push({ kind: "raiseTo", to: legal.minTo });
    options.push({ kind: "raiseTo", to: legal.maxTo });
  }
  const pick = options[Math.floor(Math.random() * options.length)];
  if (!pick) throw new Error("no legal action");
  return pick;
}

describe("heads-up no-limit", () => {
  it("returns the uncalled blind when the small blind folds", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand(deckFromDealOrder("Ah Kd 2c 3d 9s 8c 7d 6h 5s"));
    expect(game.toAct).toBe(0);
    expect(game.totalChips()).toBe(400);
    game.act(0, { kind: "fold" });
    expect(game.phase).toBe("hand_over");
    expect(game.seats[0].stack).toBe(199);
    expect(game.seats[1].stack).toBe(201);
    expect(game.potWon).toBe(2);
    expect(game.pot).toBe(0);
    expect(game.totalChips()).toBe(400);
  });

  it("awards the showdown to the better hand", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"));
    playChecks(game);
    expect(game.revealCpu).toBe(true);
    expect(game.winner).toBe(0);
    expect(game.handNames[0]).toContain("ツーペア");
    expect(game.seats[0].stack).toBe(202);
    expect(game.potWon).toBe(4);
    expect(game.history).toEqual([[200, 200], [202, 198]]);
    expect(game.seats[1].stack).toBe(198);
    expect(game.totalChips()).toBe(400);
  });

  it("splits a chopped board", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand(deckFromDealOrder("2c 3c 7d 8d As Kh Qd Jc Td"));
    playChecks(game);
    expect(game.winner).toBe("split");
    expect(game.potWon).toBe(2);
    expect(game.seats[0].stack).toBe(200);
    expect(game.seats[1].stack).toBe(200);
  });

  it("does not let the original raiser reraise a short all-in", () => {
    const game = new Game();
    game.startMatch(100);
    game.seats[1].stack = 12;
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"));
    expect(game.toAct).toBe(0);
    game.act(0, { kind: "raiseTo", to: 10 });
    const cpu = game.legal(1);
    expect(cpu.maxTo).toBe(12);
    expect(cpu.minTo).toBe(12);
    game.act(1, { kind: "raiseTo", to: 12 });
    const hero = game.legal(0);
    expect(hero.call).toBe(2);
    expect(hero.minTo).toBeNull();
    expect(hero.fold).toBe(true);
  });

  it("offers only call or fold against a full all-in raise", () => {
    const game = new Game();
    game.startMatch(100);
    game.seats[1].stack = 40;
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"));
    game.act(0, { kind: "raiseTo", to: 6 });
    game.act(1, { kind: "raiseTo", to: 40 });
    const hero = game.legal(0);
    expect(hero.fold).toBe(true);
    expect(hero.call).toBe(34);
    expect(hero.minTo).toBeNull();
    expect(hero.maxTo).toBeNull();
  });

  it("exposes each seat's latest action size until the next street", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"));
    expect(game.seats.map((s) => s.lastAction)).toEqual(["ブラインド 50（0.5BB）", "ブラインド 100（1BB）"]);
    game.act(0, { kind: "raiseTo", to: 5 });
    game.act(1, { kind: "raiseTo", to: 15 });
    expect(game.seats.map((s) => s.lastAction)).toEqual(["レイズ 250（2.5BB）", "レイズ 750（7.5BB）"]);
    game.act(0, { kind: "call" });
    expect(game.seats[0].lastAction).toBe("コール");
    game.dealNext();
    expect(game.seats.map((s) => s.lastAction)).toEqual(["", ""]);
    game.act(1, { kind: "raiseTo", to: 10 });
    expect(game.seats[1].lastAction).toBe("ベット 500（5BB）");
  });

  it("reopens action after a full raise", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"));
    game.act(0, { kind: "raiseTo", to: 4 });
    game.act(1, { kind: "raiseTo", to: 8 });
    const hero = game.legal(0);
    expect(hero.minTo).toBe(12);
    expect(hero.call).toBe(4);
  });

  it("ends the match when a stack reaches zero", () => {
    const game = new Game();
    game.startMatch(1);
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"));
    const seat = game.toAct;
    if (seat === null) throw new Error("expected an actor");
    const legal = game.legal(seat);
    if (legal.call > 0) game.act(seat, { kind: "call" });
    else if (legal.check) game.act(seat, { kind: "check" });
    else game.act(seat, { kind: "fold" });
    let guard = 0;
    while (game.phase !== "match_over") {
      if (++guard > 20) throw new Error("match did not end");
      if (game.phase === "between") game.dealNext();
      else if (game.phase === "betting" && game.toAct !== null) {
        const actor = game.toAct;
        const choices = game.legal(actor);
        if (choices.check) game.act(actor, { kind: "check" });
        else if (choices.call > 0) game.act(actor, { kind: "call" });
        else game.act(actor, { kind: "fold" });
      } else break;
    }
    expect(game.phase).toBe("match_over");
    expect(game.seats[0].stack === 0 || game.seats[1].stack === 0).toBe(true);
    expect(game.totalChips()).toBe(4);
  });

  it("applies the blind level from the hand it is given", () => {
    const game = new Game();
    game.startMatch(100);
    game.startHand();
    game.act(0, { kind: "fold" });
    game.startHand(undefined, 4);
    expect([game.sb, game.bb]).toEqual([15, 30]);
    expect([game.seats[1].bet, game.seats[0].bet]).toEqual([15, 30]);
    expect(game.legal(1).minTo).toBe(60);
    expect(game.log).toContain("ブラインドアップ: 750 / 1,500");
    game.act(1, { kind: "call" });
    game.act(0, { kind: "check" });
    game.dealNext();
    expect(game.legal(0).minTo).toBe(30);
    game.startMatch(100);
    expect(game.bb).toBe(2);
    expect(game.history).toEqual([[200, 200]]);
  });

  it("puts a player who cannot cover the big blind all-in", () => {
    const game = new Game();
    game.startMatch(10);
    game.startHand(deckFromDealOrder("Ah 2c Kh 7d As Kd 2h 9c 3s"), 4);
    expect(game.seats[1].allIn).toBe(true);
    expect(game.legal(0)).toMatchObject({ fold: true, call: 5, minTo: null });
    playChecks(game);
    expect(game.phase).toBe("match_over");
    expect(game.totalChips()).toBe(40);
  });

  it("conserves chips across random hands, cpu decisions and blind levels", () => {
    const game = new Game();
    game.startMatch(20);
    for (let hand = 0; hand < 25 && game.phase !== "match_over"; hand++) {
      if (game.phase === "idle" || game.phase === "hand_over") game.startHand(undefined, Math.floor(hand / 5));
      let guard = 0;
      while (game.phase === "betting" || game.phase === "between") {
        if (++guard > 80) throw new Error("stalled");
        expect(game.totalChips()).toBe(80);
        if (game.phase === "between") {
          game.dealNext();
          continue;
        }
        const seat = game.toAct;
        if (seat === null) throw new Error("missing actor");
        const action = seat === 1 ? cpuAction(game) : randomAction(game, seat);
        game.act(seat, action);
      }
      expect(game.totalChips()).toBe(80);
      expect(game.pot).toBe(0);
    }
  });
});
