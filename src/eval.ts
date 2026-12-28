import { rankLabel, type Card } from "./cards";

export type HandValue = { score: number; name: string };

function pack(category: number, parts: number[]): number {
  const padded = parts.slice(0, 5);
  while (padded.length < 5) padded.push(0);
  let value = category;
  for (const part of padded) value = value * 16 + part;
  return value;
}

function straightHigh(ranksDesc: number[]): number {
  const unique = [...new Set(ranksDesc)].sort((a, b) => b - a);
  for (let i = 0; i <= unique.length - 5; i++) {
    if (unique[i]! - unique[i + 4]! === 4) return unique[i]!;
  }
  if (
    unique.includes(14) &&
    unique.includes(5) &&
    unique.includes(4) &&
    unique.includes(3) &&
    unique.includes(2)
  ) {
    return 5;
  }
  return 0;
}

export function rankFive(cards: Card[]): HandValue {
  if (cards.length !== 5) throw new Error("rankFive expects 5 cards");
  const ranks = cards.map((c) => c.r).sort((a, b) => b - a);
  const flush = cards.every((c) => c.s === cards[0]!.s);
  const straight = straightHigh(ranks);
  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (flush && straight) {
    const royal = straight === 14;
    return {
      score: pack(8, [straight]),
      name: royal ? "ロイヤルフラッシュ" : `ストレートフラッシュ（${rankLabel(straight)}ハイ）`,
    };
  }
  if (groups[0]![1] === 4) {
    const quad = groups[0]![0];
    const kicker = groups[1]![0];
    return { score: pack(7, [quad, kicker]), name: `フォーカード（${rankLabel(quad)}）` };
  }
  if (groups[0]![1] === 3 && groups[1]?.[1] === 2) {
    const trip = groups[0]![0];
    const pair = groups[1]![0];
    return { score: pack(6, [trip, pair]), name: `フルハウス（${rankLabel(trip)}フル）` };
  }
  if (flush) {
    return { score: pack(5, ranks), name: `フラッシュ（${rankLabel(ranks[0]!)}ハイ）` };
  }
  if (straight) {
    return { score: pack(4, [straight]), name: `ストレート（${rankLabel(straight)}ハイ）` };
  }
  if (groups[0]![1] === 3) {
    const trip = groups[0]![0];
    const kickers = groups.slice(1).map(([rank]) => rank);
    return { score: pack(3, [trip, ...kickers]), name: `スリーカード（${rankLabel(trip)}）` };
  }
  if (groups[0]![1] === 2 && groups[1]?.[1] === 2) {
    const high = groups[0]![0];
    const low = groups[1]![0];
    const kicker = groups[2]![0];
    return {
      score: pack(2, [high, low, kicker]),
      name: `ツーペア（${rankLabel(high)}と${rankLabel(low)}）`,
    };
  }
  if (groups[0]![1] === 2) {
    const pair = groups[0]![0];
    const kickers = groups.slice(1).map(([rank]) => rank);
    return { score: pack(1, [pair, ...kickers]), name: `ワンペア（${rankLabel(pair)}）` };
  }
  return { score: pack(0, ranks), name: `ハイカード（${rankLabel(ranks[0]!)}）` };
}

export function rankSeven(cards: Card[]): HandValue {
  if (cards.length !== 7) throw new Error("rankSeven expects 7 cards");
  let best: HandValue | null = null;
  for (let a = 0; a < 3; a++) {
    for (let b = a + 1; b < 4; b++) {
      for (let c = b + 1; c < 5; c++) {
        for (let d = c + 1; d < 6; d++) {
          for (let e = d + 1; e < 7; e++) {
            const value = rankFive([cards[a]!, cards[b]!, cards[c]!, cards[d]!, cards[e]!]);
            if (!best || value.score > best.score) best = value;
          }
        }
      }
    }
  }
  return best!;
}

export function rankBest(hand: Card[]): HandValue {
  if (hand.length === 5) return rankFive(hand);
  if (hand.length === 7) return rankSeven(hand);
  if (hand.length !== 6) throw new Error("rankBest expects 5 to 7 cards");
  let best: HandValue | null = null;
  for (let skip = 0; skip < 6; skip++) {
    const five = hand.filter((_, index) => index !== skip);
    const value = rankFive(five);
    if (!best || value.score > best.score) best = value;
  }
  return best!;
}

const highest = (ranks: number) => 31 - Math.clz32(ranks);

/** High card of the best straight in a set of rank bits, or 0. */
function straightIn(ranks: number): number {
  if (ranks & (1 << 14)) ranks |= 2;
  const run = ranks & (ranks >> 1) & (ranks >> 2) & (ranks >> 3) & (ranks >> 4);
  return run ? highest(run) + 4 : 0;
}

function withKickers(ranks: number, count: number, value: number): number {
  for (let i = 0; i < count; i++) {
    const h = ranks ? highest(ranks) : 0;
    value = value * 16 + h;
    ranks &= ~(1 << h);
  }
  return value;
}

const suitRanks = new Int32Array(4);
const suitCount = new Int32Array(4);

/**
 * The same score as rankSeven, many times faster, for judging thousands of hands per decision.
 * Cards are numbered (rank - 2) * 4 + suit.
 */
export function strength(c0: number, c1: number, board: Int32Array): number {
  suitRanks.fill(0);
  suitCount.fill(0);
  let one = 0;
  let two = 0;
  let three = 0;
  let four = 0;
  for (let i = 0; i < 7; i++) {
    const id = i === 0 ? c0 : i === 1 ? c1 : board[i - 2]!;
    const bit = 1 << ((id >> 2) + 2);
    four |= three & bit;
    three |= two & bit;
    two |= one & bit;
    one |= bit;
    suitRanks[id & 3]! |= bit;
    suitCount[id & 3]!++;
  }
  let flush = 0;
  for (let s = 0; s < 4; s++) if (suitCount[s]! >= 5) flush = suitRanks[s]!;
  if (flush) {
    const h = straightIn(flush);
    if (h) return (8 * 16 + h) * 65536;
  }
  if (four) return withKickers(one & ~(1 << highest(four)), 1, 7 * 16 + highest(four)) * 4096;
  if (three) {
    const h = highest(three);
    const pair = two & ~(1 << h);
    if (pair) return ((6 * 16 + h) * 16 + highest(pair)) * 4096;
  }
  if (flush) return withKickers(flush, 5, 5);
  const h = straightIn(one);
  if (h) return (4 * 16 + h) * 65536;
  if (three) return withKickers(one & ~(1 << highest(three)), 2, 3 * 16 + highest(three)) * 256;
  if (two) {
    const p = highest(two);
    const rest = two & ~(1 << p);
    if (rest) {
      const q = highest(rest);
      return withKickers(one & ~(1 << p) & ~(1 << q), 1, (2 * 16 + p) * 16 + q) * 256;
    }
    return withKickers(one & ~(1 << p), 3, 16 + p) * 16;
  }
  return withKickers(one, 5, 0);
}
