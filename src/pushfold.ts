import type { Card } from "./cards";
import { PUSH_FOLD } from "./pushfold-data";

/** At or below this effective stack (in big blinds) the small blind only moves all-in or folds. */
export const PUSH_FOLD_MAX_BB = 10;

/** One of 169 starting hands: row * 13 + column, ranks from ace down, suited above the diagonal. */
export function handIndex(a: Card, b: Card): number {
  const high = 14 - Math.max(a.r, b.r);
  const low = 14 - Math.min(a.r, b.r);
  return a.s === b.s ? high * 13 + low : low * 13 + high;
}

const RANKS = "AKQJT98765432";

/** Names of the starting hands, such as "AA", "AKs" and "72o", by hand index. */
export const HAND_NAMES: readonly string[] = Array.from({ length: 169 }, (_, i) => {
  const row = Math.floor(i / 13);
  const col = i % 13;
  return row === col ? RANKS[row]! + RANKS[row]! : row < col ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`;
});

/** Hands to move all-in with, and to call an all-in with, at one depth; hand names separated by spaces. */
export type PushFoldRange = { depthBb: number; push: string; call: string };
export type PushFoldTable = { maxBb: number; ranges: PushFoldRange[] };

function handNames(range: string): string {
  const bits = BigInt(`0x${range}`);
  return HAND_NAMES.filter((_, i) => ((bits >> BigInt(i)) & 1n) === 1n).join(" ");
}

export const STANDARD_PUSH_FOLD: PushFoldTable = {
  maxBb: PUSH_FOLD_MAX_BB,
  ranges: PUSH_FOLD.map(({ depth, push, call }) => ({ depthBb: depth, push: handNames(push), call: handNames(call) })),
};

function inRange(kind: "push" | "call", a: Card, b: Card, depthBb: number, table: PushFoldTable): boolean {
  const row = table.ranges.reduce((best, r) => (Math.abs(r.depthBb - depthBb) < Math.abs(best.depthBb - depthBb) ? r : best));
  return row[kind].split(" ").includes(HAND_NAMES[handIndex(a, b)]!);
}

/** Should the small blind move all-in (rather than fold) with this effective stack? */
export const shouldPush = (a: Card, b: Card, depthBb: number, table = STANDARD_PUSH_FOLD) => inRange("push", a, b, depthBb, table);

/** Should the big blind call an all-in from the small blind with this effective stack? */
export const shouldCallPush = (a: Card, b: Card, depthBb: number, table = STANDARD_PUSH_FOLD) =>
  inRange("call", a, b, depthBb, table);
