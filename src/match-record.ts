import type { Card } from "./cards";
import type { Basis, Decision } from "./cpu";
import type { Game, Winner } from "./game";
import type { HandPlay } from "./replay";

export type MatchRecord = {
  id: string;
  /** Epoch milliseconds. */
  startedAt: number;
  /** Play time up to the last finished hand. */
  durationMs: number;
  startBb: number;
  levelMinutes: number;
  hands: number;
  /** Null while being played, and for good if the match was abandoned. */
  result: "win" | "loss" | null;
};

/** Why the CPU did what it did; `at` is the position of the action in the hand's `play.actions`. */
export type Thought = Basis & { at: number; reason: string };
/** Only for the exported file: holds the CPU's cards even when they were never shown. */
export type Thinking = { hole: Card[]; decisions: Thought[] };

export type HandRecord = {
  matchId: string;
  number: number;
  hero: Card[];
  /** Null unless the CPU's cards were shown. */
  cpu: Card[] | null;
  board: Card[];
  winner: Winner;
  /** Change in the player's stack, in chips. */
  change: number;
  /** Stacks after the hand: player, CPU. */
  stacks: [number, number];
  lines: string[];
  /** Null if the hand cannot be replayed. */
  play: HandPlay | null;
  /** Set when the player cleared their tendencies: shown in the history, but not counted. */
  ignored?: true;
  /** Missing from hands played before this was recorded. */
  thinking?: Thinking;
};

export const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const round = (n: number) => Math.round(n * 1000) / 1000;
const roundOrNull = (n: number | null) => (n === null ? null : round(n));

/** Call before the action is applied to `game`. */
export function recordThought(game: Game, { reason, basis }: Decision): Thought {
  const { reads } = basis;
  return {
    at: game.handActions.length,
    reason,
    ...basis,
    effectiveBb: round(basis.effectiveBb),
    equity: roundOrNull(basis.equity),
    strength: roundOrNull(basis.strength),
    callStrength: roundOrNull(basis.callStrength),
    requiredEquity: roundOrNull(basis.requiredEquity),
    reads: {
      enter: round(reads.enter),
      openRaise: round(reads.openRaise),
      foldPreflop: round(reads.foldPreflop),
      bet: round(reads.bet),
      foldPostflop: round(reads.foldPostflop),
    },
  };
}

export function recordHand(game: Game, matchId: string, decisions: Thought[] = []): HandRecord {
  const after = game.history[game.history.length - 1]!;
  const before = game.history[game.history.length - 2]!;
  return {
    matchId,
    number: game.handNumber,
    hero: game.seats[0].hole.slice(),
    cpu: game.revealCpu ? game.seats[1].hole.slice() : null,
    board: game.board.slice(),
    winner: game.winner,
    change: after[0] - before[0],
    stacks: [after[0], after[1]],
    lines: game.handLog.slice(),
    play: { button: game.button, sb: game.sb, actions: game.handActions.slice() },
    thinking: { hole: game.seats[1].hole.slice(), decisions: decisions.slice() },
  };
}

export function matchResult(game: Game): MatchRecord["result"] {
  if (game.phase !== "match_over") return null;
  return game.seats[0].stack > 0 ? "win" : "loss";
}

export function summarize(matches: MatchRecord[]) {
  const wins = matches.filter((m) => m.result === "win").length;
  const losses = matches.filter((m) => m.result === "loss").length;
  const finished = matches.filter((m) => m.result !== null);
  const totalMs = finished.reduce((sum, m) => sum + m.durationMs, 0);
  return {
    wins,
    losses,
    winRate: finished.length ? wins / finished.length : null,
    averageMs: finished.length ? totalMs / finished.length : null,
  };
}

export function durationText(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor(seconds / 60) % 60;
  const s = seconds % 60;
  return `${h ? `${h}時間` : ""}${h || m ? `${m}分` : ""}${s}秒`;
}
