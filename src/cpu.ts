import type { Card } from "./cards";
import { estimateEquity } from "./eval";
import type { Game, Legal, PlayerAction } from "./game";
import { PUSH_FOLD_MAX_BB, shouldCallPush, shouldPush } from "./pushfold";
import { NO_READS, type Reads } from "./tendencies";

// How strongly each read shifts postflop play; tuned by simulation against several player types.
const BLUFF_SHIFT = 2.5;
const VALUE_SIZE_SHIFT = 1.5;
const CAUTION_SHIFT = 0.6;
const RARE_BETTOR_SHIFT = 0.3;
const FREQUENT_BETTOR_SHIFT = 0.15;

const CHEN: Record<number, number> = {
  14: 10,
  13: 8,
  12: 7,
  11: 6,
  10: 5,
  9: 4.5,
  8: 4,
  7: 3.5,
  6: 3,
  5: 2.5,
  4: 2,
  3: 1.5,
  2: 1,
};

export function chen(a: Card, b: Card): number {
  const high = Math.max(a.r, b.r);
  const low = Math.min(a.r, b.r);
  let score = CHEN[high] ?? 0;
  if (high === low) return Math.max(score * 2, 5);
  if (a.s === b.s) score += 2;
  const gap = high - low - 1;
  if (gap === 1) score -= 1;
  else if (gap === 2) score -= 2;
  else if (gap === 3) score -= 4;
  else if (gap >= 4) score -= 5;
  if (gap <= 1 && high < 12) score += 1;
  return score;
}

function fallback(legal: Legal): PlayerAction {
  if (legal.check) return { kind: "check" };
  if (legal.call > 0) return { kind: "call" };
  if (legal.minTo != null) return { kind: "raiseTo", to: legal.minTo };
  return { kind: "fold" };
}

function raiseTo(legal: Legal, to: number): PlayerAction {
  if (legal.minTo == null || legal.maxTo == null) return fallback(legal);
  return { kind: "raiseTo", to: Math.min(legal.maxTo, Math.max(legal.minTo, Math.round(to))) };
}

function potTarget(game: Game, fraction: number): number {
  const seat = game.seats[1];
  const call = Math.max(0, game.currentBet - seat.bet);
  if (game.currentBet === 0) return Math.max(game.bb, Math.round(game.potShown() * fraction));
  const potAfterCall = game.potShown() + call;
  return game.currentBet + Math.max(game.minRaise, Math.round(potAfterCall * fraction));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function preflop(game: Game, legal: Legal, a: Card, b: Card, reads: Reads): PlayerAction {
  const score = chen(a, b);
  const inPosition = game.button === 1;
  const stack = game.seats[1].stack + game.seats[1].bet;
  const facingRaise = game.currentBet > game.bb;
  const toCall = legal.call;
  const effectiveBb = Math.min(stack, game.seats[0].stack + game.seats[0].bet) / game.bb;

  if (inPosition && !facingRaise && effectiveBb <= PUSH_FOLD_MAX_BB) {
    if (!shouldPush(a, b, effectiveBb)) return legal.fold ? { kind: "fold" } : fallback(legal);
    return raiseTo(legal, stack);
  }
  const facingAllIn = game.seats[0].allIn || toCall >= game.seats[1].stack;
  if (!inPosition && facingRaise && facingAllIn && game.seats[1].bet <= game.bb) {
    return { kind: shouldCallPush(a, b, effectiveBb) ? "call" : "fold" };
  }

  if (!facingRaise) {
    const open = score >= 6 || (score >= 2 && Math.random() < 0.82) || Math.random() < 0.22;
    if (open && legal.minTo != null) return raiseTo(legal, Math.min(stack, game.bb * (inPosition ? 2.5 : 3)));
    if (legal.check) return { kind: "check" };
    if (legal.call > 0 && (score >= 1 || Math.random() < 0.5)) return { kind: "call" };
    if (legal.fold) return { kind: "fold" };
    return fallback(legal);
  }

  const potOdds = toCall / Math.max(1, game.potShown() + toCall);
  // Against someone who gives up too often, sometimes re-raise hands that would otherwise fold.
  if (legal.minTo != null && score < 8 && game.currentBet <= 5 * game.bb && Math.random() < clamp(reads.foldPreflop * 1.5, 0, 0.5)) {
    return raiseTo(legal, Math.min(stack, game.currentBet * 3));
  }
  if (stack <= 20 * game.bb && score >= 8 && legal.minTo != null) return raiseTo(legal, stack);
  if (score >= 14) return raiseTo(legal, Math.max(legal.minTo ?? stack, Math.min(stack, game.currentBet * 3)));
  if (score >= 11 && Math.random() < 0.72) return raiseTo(legal, Math.min(stack, game.currentBet * 3));
  if (toCall > 0 && score >= 8 && toCall <= 8 * game.bb) return { kind: "call" };
  if (toCall > 0 && score + (inPosition ? 1.5 : 0) >= 6 && potOdds <= 0.4) return { kind: "call" };
  if (legal.fold && score < 8) return { kind: "fold" };
  return fallback(legal);
}

function postflop(game: Game, legal: Legal, reads: Reads): PlayerAction {
  const equity = estimateEquity(game.seats[1].hole, game.board, 220);
  // Once the pot has grown, someone who folds a lot is only still here with a real hand.
  const earlyPot = game.potShown() <= 10 * game.bb;
  const caution = earlyPot ? 0 : Math.max(0, reads.foldPostflop) * CAUTION_SHIFT;
  const strength = clamp(equity + (Math.random() - 0.5) * 0.08 - caution, 0.03, 0.97);
  // Bet bigger for value when the player rarely folds.
  const valueSize = clamp(1 - reads.foldPostflop * VALUE_SIZE_SHIFT, 1, 1.8);
  const pot = Math.max(1, game.potShown());
  const toCall = legal.call;
  const stack = game.seats[1].stack;
  const inPosition = game.button === 1;
  const committed = game.seats[1].bet + stack;

  if (toCall > 0) {
    // A frequent bettor's bets mean less, a rare bettor's bets mean more.
    const callStrength = clamp(strength + reads.bet * (reads.bet > 0 ? FREQUENT_BETTOR_SHIFT : RARE_BETTOR_SHIFT), 0.03, 0.97);
    const raiseStrength = Math.min(strength, callStrength);
    const odds = toCall / (pot + toCall);
    if (toCall >= stack) {
      if (callStrength + 0.03 >= odds || callStrength >= 0.46) return { kind: "call" };
      return legal.fold ? { kind: "fold" } : { kind: "call" };
    }
    if (raiseStrength >= 0.8) return raiseTo(legal, committed);
    if (raiseStrength >= 0.67 && Math.random() < 0.7) return raiseTo(legal, potTarget(game, 0.75));
    if (callStrength + 0.04 >= odds) return { kind: "call" };
    if (legal.minTo != null && strength >= 0.33 && inPosition && Math.random() < clamp(0.14 + reads.foldPostflop, 0, 0.5)) return raiseTo(legal, potTarget(game, 0.66));
    if (legal.fold) return { kind: "fold" };
    return fallback(legal);
  }

  if (legal.minTo == null) return { kind: "check" };
  if (strength >= 0.8) return raiseTo(legal, stack < pot * 1.3 ? committed : potTarget(game, 0.8 * valueSize));
  if (strength >= 0.62) return raiseTo(legal, potTarget(game, (Math.random() < 0.5 ? 0.5 : 0.7) * valueSize));
  if (strength >= 0.5 && Math.random() < (inPosition ? 0.55 : 0.32)) return raiseTo(legal, potTarget(game, 0.33));
  if (strength < 0.42 && Math.random() < clamp((inPosition ? 0.16 : 0.08) + (earlyPot ? reads.foldPostflop * BLUFF_SHIFT : Math.min(0, reads.foldPostflop)), 0, 0.8)) return raiseTo(legal, potTarget(game, 0.55));
  return { kind: "check" };
}

/** `reads` shifts the CPU's play towards what beats this player; by default it plays its usual game. */
export function cpuAction(game: Game, reads: Reads = NO_READS): PlayerAction {
  const legal = game.legal(1);
  const hole = game.seats[1].hole;
  if (hole.length < 2) return fallback(legal);
  const action = game.street === "preflop" ? preflop(game, legal, hole[0]!, hole[1]!, reads) : postflop(game, legal, reads);
  if (action.kind === "fold" && !legal.fold) return fallback(legal);
  if (action.kind === "check" && !legal.check) return fallback(legal);
  if (action.kind === "call" && legal.call <= 0) return fallback(legal);
  if (action.kind === "raiseTo" && (legal.minTo == null || action.to < legal.minTo || action.to > (legal.maxTo ?? 0))) {
    return fallback(legal);
  }
  return action;
}
