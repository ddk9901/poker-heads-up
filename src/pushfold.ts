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

function inRange(kind: "push" | "call", a: Card, b: Card, depthBb: number): boolean {
  const row = PUSH_FOLD.reduce((best, r) => (Math.abs(r.depth - depthBb) < Math.abs(best.depth - depthBb) ? r : best));
  return ((BigInt(`0x${row[kind]}`) >> BigInt(handIndex(a, b))) & 1n) === 1n;
}

/** Should the small blind move all-in (rather than fold) with this effective stack? */
export const shouldPush = (a: Card, b: Card, depthBb: number) => inRange("push", a, b, depthBb);

/** Should the big blind call an all-in from the small blind with this effective stack? */
export const shouldCallPush = (a: Card, b: Card, depthBb: number) => inRange("call", a, b, depthBb);

const RANKS = "AKQJT98765432";

/** Names such as "AA", "AKs" and "72o" of the hands in a range. */
function handNames(range: string): string {
  const bits = BigInt(`0x${range}`);
  const names: string[] = [];
  for (let i = 0; i < 169; i++) {
    if (((bits >> BigInt(i)) & 1n) === 0n) continue;
    const row = Math.floor(i / 13);
    const col = i % 13;
    names.push(row === col ? RANKS[row]! + RANKS[row]! : row < col ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`);
  }
  return names.join(" ");
}

/** The whole table in readable form. */
export const pushFoldRanges = () =>
  PUSH_FOLD.map(({ depth, push, call }) => ({ depthBb: depth, push: handNames(push), call: handNames(call) }));
