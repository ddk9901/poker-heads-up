import type { Game, PlayerAction } from "./game";
import { PUSH_FOLD_MAX_BB } from "./pushfold";

/** How often the player did something, out of the times they could have. */
export type Tally = { times: number; chances: number };

export const TENDENCY_KEYS = ["enter", "openRaise", "foldPreflop", "bet", "foldPostflop"] as const;
export type TendencyKey = (typeof TENDENCY_KEYS)[number];

/** Built only from the player's visible actions, never from their hole cards. */
export type Tendencies = Record<TendencyKey, Tally>;

/** What an unremarkable opponent does; the CPU's default play assumes this. */
const TYPICAL: Record<TendencyKey, number> = {
  enter: 0.75,
  openRaise: 0.4,
  foldPreflop: 0.4,
  bet: 0.4,
  foldPostflop: 0.4,
};

/** Weight of TYPICAL, in observations: small samples barely move the estimate. */
const PRIOR_WEIGHT = 25;

export function emptyTendencies(): Tendencies {
  const tally = () => ({ times: 0, chances: 0 });
  return { enter: tally(), openRaise: tally(), foldPreflop: tally(), bet: tally(), foldPostflop: tally() };
}

export function addTendencies(a: Tendencies, b: Tendencies): Tendencies {
  const sum = emptyTendencies();
  for (const key of TENDENCY_KEYS) {
    sum[key] = { times: a[key].times + b[key].times, chances: a[key].chances + b[key].chances };
  }
  return sum;
}

/** What one player action adds to the record. Call before the action is applied to `game`. */
export function observe(game: Game, action: PlayerAction): Tendencies {
  const seen = emptyTendencies();
  const note = (key: TendencyKey, did: boolean) => {
    seen[key] = { times: did ? 1 : 0, chances: 1 };
  };
  const [player, cpu] = game.seats;
  const facingBet = game.currentBet > player.bet;
  if (game.street !== "preflop") {
    if (facingBet) note("foldPostflop", action.kind === "fold");
    else note("bet", action.kind === "raiseTo");
    return seen;
  }
  // Short stacks play all-in or fold, which says little about how someone plays otherwise.
  const effective = Math.min(player.stack + player.bet, cpu.stack + cpu.bet) / game.bb;
  if (effective <= PUSH_FOLD_MAX_BB) return seen;
  // `acted` is cleared by a re-raise, so tell the first decision by having only the blind in.
  if (player.bet <= (game.button === 0 ? game.sb : game.bb)) {
    note("enter", action.kind === "call" || action.kind === "raiseTo");
    note("openRaise", action.kind === "raiseTo");
  }
  if (game.currentBet > game.bb) note("foldPreflop", action.kind === "fold");
  return seen;
}

/** Estimated difference from a typical opponent, e.g. +0.2 = does it 20 points more often. */
export type Reads = Record<TendencyKey, number>;

export const NO_READS: Reads = { enter: 0, openRaise: 0, foldPreflop: 0, bet: 0, foldPostflop: 0 };

export function readsFrom(t: Tendencies): Reads {
  const reads = { ...NO_READS };
  for (const key of TENDENCY_KEYS) {
    const { times, chances } = t[key];
    reads[key] = (times + TYPICAL[key] * PRIOR_WEIGHT) / (chances + PRIOR_WEIGHT) - TYPICAL[key];
  }
  return reads;
}

/** Smallest difference worth telling the player about. */
const NOTABLE = 0.05;

/** The CPU's current adjustments in words. Mirrors how cpu.ts and range.ts use the reads. */
export function adjustments(reads: Reads): string[] {
  const lines: string[] = [];
  if (reads.openRaise > NOTABLE) lines.push("レイズに弱い手も多いとみて、コールを広げる");
  if (reads.openRaise < -NOTABLE) lines.push("レイズは強い手とみて、コールを絞る");
  if (reads.foldPreflop > NOTABLE) lines.push("プリフロップの再レイズを増やす");
  if (reads.foldPostflop > NOTABLE) lines.push("ブラフを増やす");
  if (reads.foldPostflop < -NOTABLE) lines.push("ブラフを減らし、強い手で大きく賭ける");
  if (reads.bet > NOTABLE) lines.push("コールの範囲を広げる");
  if (reads.bet < -NOTABLE) lines.push("ベットを警戒し、コールを絞る");
  return lines;
}
