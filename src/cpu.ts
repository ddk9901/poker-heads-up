import type { Card } from "./cards";
import { STANDARD_STYLE, type CpuStyle } from "./cpu-rules";
import { estimateEquity } from "./eval";
import type { Game, Legal, PlayerAction, Street } from "./game";
import { shouldCallPush, shouldPush } from "./pushfold";
import { NO_READS, type Reads } from "./tendencies";

/** What a decision was based on. Null where it played no part. */
export type Basis = {
  street: Street;
  /** Pot and the amount needed to call, in chips. */
  pot: number;
  toCall: number;
  /** The shorter stack, in big blinds. */
  effectiveBb: number;
  /** Preflop: points for the hole cards. */
  score: number | null;
  /** Postflop: estimated chance of winning, and what the CPU made of it after chance and reads. */
  equity: number | null;
  strength: number | null;
  /** Postflop, facing a bet: the strength used for calling. */
  callStrength: number | null;
  /** Chance of winning at which a call breaks even. */
  requiredEquity: number | null;
  /** The adjustments to the player in force; all zero when switched off. */
  reads: Reads;
};
export type Decision = { action: PlayerAction; reason: string; basis: Basis };

type Choice = { action: PlayerAction; reason: string };

export function chen(a: Card, b: Card, { highCardScore } = STANDARD_STYLE.values): number {
  const high = Math.max(a.r, b.r);
  const low = Math.min(a.r, b.r);
  let score = highCardScore[high] ?? 0;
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

function raiseTo(legal: Legal, to: number, reason: string): Choice {
  if (legal.minTo == null || legal.maxTo == null) {
    return { action: fallback(legal), reason: `${reason}（これ以上レイズできないため変更）` };
  }
  return { action: { kind: "raiseTo", to: Math.min(legal.maxTo, Math.max(legal.minTo, Math.round(to))) }, reason };
}

const fold = (reason: string): Choice => ({ action: { kind: "fold" }, reason });
const check = (reason: string): Choice => ({ action: { kind: "check" }, reason });
const call = (reason: string): Choice => ({ action: { kind: "call" }, reason });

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

function preflop(game: Game, legal: Legal, a: Card, b: Card, reads: Reads, { values, pushFold }: CpuStyle, basis: Basis): Choice {
  const rule = values.preflop;
  const score = chen(a, b, values);
  basis.score = score;
  const inPosition = game.button === 1;
  const stack = game.seats[1].stack + game.seats[1].bet;
  const facingRaise = game.currentBet > game.bb;
  const toCall = legal.call;
  const { effectiveBb } = basis;

  if (inPosition && !facingRaise && effectiveBb <= pushFold.maxBb) {
    if (!shouldPush(a, b, effectiveBb, pushFold)) {
      const reason = "浅いスタックの表で、オールインしない手";
      return legal.fold ? fold(reason) : { action: fallback(legal), reason };
    }
    return raiseTo(legal, stack, "浅いスタックの表で、オールインする手");
  }
  const facingAllIn = game.seats[0].allIn || toCall >= game.seats[1].stack;
  if (!inPosition && facingRaise && facingAllIn && game.seats[1].bet <= game.bb) {
    return shouldCallPush(a, b, effectiveBb, pushFold)
      ? call("オールインに対する表で、コールする手")
      : fold("オールインに対する表で、コールしない手");
  }

  if (!facingRaise) {
    const open =
      score >= rule.openScore
        ? "レイズする点数の手"
        : score >= rule.mixedOpenScore && Math.random() < rule.mixedOpenChance
          ? "一定の確率でレイズする点数の手"
          : Math.random() < rule.anyOpenChance
            ? "弱い手だが、一定の確率でレイズ"
            : null;
    if (open && legal.minTo != null) {
      return raiseTo(legal, Math.min(stack, game.bb * (inPosition ? rule.openBbButton : rule.openBbBigBlind)), open);
    }
    if (legal.check) return check("レイズを選ばず、無料で次のカードを見る");
    if (legal.call > 0 && (score >= rule.limpScore || Math.random() < rule.limpChance)) return call("レイズを選ばず、コールで参加");
    if (legal.fold) return fold("点数が低い手");
    return { action: fallback(legal), reason: "ほかに選べる行動がない" };
  }

  const potOdds = toCall / Math.max(1, game.potShown() + toCall);
  // Against someone who gives up too often, sometimes re-raise hands that would otherwise fold.
  if (
    legal.minTo != null &&
    score < rule.bluffBelowScore &&
    game.currentBet <= rule.bluffMaxBetBb * game.bb &&
    Math.random() < clamp(reads.foldPreflop * rule.bluffPerRead, 0, rule.bluffMaxChance)
  ) {
    return raiseTo(legal, Math.min(stack, game.currentBet * rule.reraiseTimes), "相手がレイズに降りやすいため、ブラフで再レイズ");
  }
  if (stack <= rule.shoveMaxBb * game.bb && score >= rule.shoveScore && legal.minTo != null) {
    return raiseTo(legal, stack, "スタックが浅く、点数が高い手なのでオールイン");
  }
  const reraise = Math.min(stack, game.currentBet * rule.reraiseTimes);
  if (score >= rule.reraiseScore) return raiseTo(legal, Math.max(legal.minTo ?? stack, reraise), "必ず再レイズする点数の手");
  if (score >= rule.mixedReraiseScore && Math.random() < rule.mixedReraiseChance) {
    return raiseTo(legal, reraise, "一定の確率で再レイズする点数の手");
  }
  if (toCall > 0 && score >= rule.callScore && toCall <= rule.callMaxBb * game.bb) return call("コールする点数の手で、必要な額も大きくない");
  if (toCall > 0 && score + (inPosition ? rule.looseCallButtonBonus : 0) >= rule.looseCallScore && potOdds <= rule.looseCallMaxOdds) {
    return call("中程度の手で、必要勝率が低い");
  }
  if (legal.fold && score < rule.foldBelowScore) return fold("レイズに対して点数が足りない手");
  return { action: fallback(legal), reason: "必要な額は大きいが、降りるには点数が高い手" };
}

function postflop(game: Game, legal: Legal, reads: Reads, { values }: CpuStyle, basis: Basis): Choice {
  const rule = values.postflop;
  const adapt = values.adapt;
  const equity = estimateEquity(game.seats[1].hole, game.board, rule.trials);
  // Once the pot has grown, someone who folds a lot is only still here with a real hand.
  const earlyPot = game.potShown() <= rule.earlyPotBb * game.bb;
  const caution = earlyPot ? 0 : Math.max(0, reads.foldPostflop) * adapt.caution;
  const strength = clamp(equity + (Math.random() - 0.5) * rule.noise - caution, 0.03, 0.97);
  basis.equity = equity;
  basis.strength = strength;
  // Bet bigger for value when the player rarely folds.
  const valueSize = clamp(1 - reads.foldPostflop * adapt.valueSize, 1, adapt.maxValueSize);
  const pot = Math.max(1, game.potShown());
  const toCall = legal.call;
  const stack = game.seats[1].stack;
  const inPosition = game.button === 1;
  const committed = game.seats[1].bet + stack;

  if (toCall > 0) {
    // A frequent bettor's bets mean less, a rare bettor's bets mean more.
    const callStrength = clamp(strength + reads.bet * (reads.bet > 0 ? adapt.frequentBettor : adapt.rareBettor), 0.03, 0.97);
    basis.callStrength = callStrength;
    const raiseStrength = Math.min(strength, callStrength);
    const odds = toCall / (pot + toCall);
    if (toCall >= stack) {
      if (callStrength + rule.allInCallMargin >= odds || callStrength >= rule.allInCallStrength) return call("残り全額のコールに見合う強さ");
      const reason = "残り全額のコールには強さが足りない";
      return legal.fold ? fold(reason) : call(reason);
    }
    if (raiseStrength >= rule.allInStrength) return raiseTo(legal, committed, "非常に強いためオールイン");
    if (raiseStrength >= rule.raiseStrength && Math.random() < rule.raiseChance) {
      return raiseTo(legal, potTarget(game, rule.raisePot), "強いためレイズ");
    }
    if (callStrength + rule.callMargin >= odds) return call("強さが必要勝率に見合う");
    if (
      legal.minTo != null &&
      strength >= rule.bluffRaiseStrength &&
      inPosition &&
      Math.random() < clamp(rule.bluffRaiseChance + reads.foldPostflop, 0, rule.bluffRaiseMaxChance)
    ) {
      return raiseTo(legal, potTarget(game, rule.bluffRaisePot), "コールには足りないが、ブラフでレイズ");
    }
    const reason = "強さが必要勝率に足りない";
    return legal.fold ? fold(reason) : { action: fallback(legal), reason };
  }

  if (legal.minTo == null) return check("これ以上ベットできない");
  if (strength >= rule.bigBetStrength) {
    return stack < pot * rule.bigBetShovePots
      ? raiseTo(legal, committed, "非常に強く、残りスタックも少ないためオールイン")
      : raiseTo(legal, potTarget(game, rule.bigBetPot * valueSize), "非常に強いため大きくベット");
  }
  if (strength >= rule.betStrength) {
    return raiseTo(legal, potTarget(game, rule.betPots[Math.random() < 0.5 ? 0 : 1]! * valueSize), "強いためベット");
  }
  if (strength >= rule.smallBetStrength && Math.random() < (inPosition ? rule.smallBetChanceButton : rule.smallBetChanceBigBlind)) {
    return raiseTo(legal, potTarget(game, rule.smallBetPot), "やや有利なため小さくベット");
  }
  if (
    strength < rule.bluffBelowStrength &&
    Math.random() <
      clamp(
        (inPosition ? rule.bluffChanceButton : rule.bluffChanceBigBlind) +
          (earlyPot ? reads.foldPostflop * adapt.bluff : Math.min(0, reads.foldPostflop)),
        0,
        rule.bluffMaxChance,
      )
  ) {
    return raiseTo(legal, potTarget(game, rule.bluffPot), "弱いため、ブラフでベット");
  }
  return check("ベットを選ばず、チェック");
}

function isLegal(action: PlayerAction, legal: Legal): boolean {
  if (action.kind === "fold") return legal.fold;
  if (action.kind === "check") return legal.check;
  if (action.kind === "call") return legal.call > 0;
  return legal.minTo != null && action.to >= legal.minTo && action.to <= (legal.maxTo ?? 0);
}

/** `reads` shifts the CPU's play towards what beats this player; by default it plays its usual game. */
export function cpuDecision(game: Game, reads: Reads = NO_READS, style = STANDARD_STYLE): Decision {
  const legal = game.legal(1);
  const [player, cpu] = game.seats;
  const pot = game.potShown();
  const basis: Basis = {
    street: game.street,
    pot,
    toCall: legal.call,
    effectiveBb: Math.min(cpu.stack + cpu.bet, player.stack + player.bet) / game.bb,
    score: null,
    equity: null,
    strength: null,
    callStrength: null,
    requiredEquity: legal.call > 0 ? legal.call / (pot + legal.call) : null,
    reads: { ...reads },
  };
  const hole = cpu.hole;
  if (hole.length < 2) return { action: fallback(legal), reason: "手札がない", basis };
  const choice =
    game.street === "preflop"
      ? preflop(game, legal, hole[0]!, hole[1]!, reads, style, basis)
      : postflop(game, legal, reads, style, basis);
  if (isLegal(choice.action, legal)) return { ...choice, basis };
  return { action: fallback(legal), reason: `${choice.reason}（選べない行動のため変更）`, basis };
}

export const cpuAction = (game: Game, reads: Reads = NO_READS, style = STANDARD_STYLE): PlayerAction =>
  cpuDecision(game, reads, style).action;
