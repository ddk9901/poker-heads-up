import type { Card } from "./cards";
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
};

export const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function recordHand(game: Game, matchId: string): HandRecord {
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
