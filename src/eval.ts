import { rankLabel, unseenCards, type Card } from "./cards";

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

/** Win equity of hero hole cards vs one random opposing hand, using only cards the hero can see. */
export function estimateEquity(hero: Card[], board: Card[], trials: number): number {
  const needBoard = 5 - board.length;
  const need = 2 + needBoard;
  if (trials <= 0) return 0.5;
  let total = 0;
  const pool = unseenCards([...hero, ...board]);
  for (let t = 0; t < trials; t++) {
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(Math.random() * (pool.length - i));
      const tmp = pool[i]!;
      pool[i] = pool[j]!;
      pool[j] = tmp;
    }
    const opp = [pool[0]!, pool[1]!];
    const fullBoard = board.concat(pool.slice(2, 2 + needBoard));
    const heroScore = rankSeven([...hero, ...fullBoard]).score;
    const oppScore = rankSeven([...opp, ...fullBoard]).score;
    if (heroScore > oppScore) total += 1;
    else if (heroScore === oppScore) total += 0.5;
  }
  return total / trials;
}
