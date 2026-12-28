export type Card = { r: number; s: number };

const RANK_CHARS = "23456789TJQKA";
const SUIT_CHARS = "shdc";
const SUIT_SYMBOLS = ["♠", "♥", "♦", "♣"];
const SUIT_NAMES = ["spade", "heart", "diamond", "club"];
const RANK_LABELS = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];

export function card(code: string): Card {
  const r = RANK_CHARS.indexOf(code[0]) + 2;
  const s = SUIT_CHARS.indexOf(code[1] ?? "");
  if (r < 2 || s < 0 || code.length !== 2) {
    throw new Error(`invalid card: ${code}`);
  }
  return { r, s };
}

export function cards(codes: string): Card[] {
  return codes.trim().split(/\s+/).filter(Boolean).map(card);
}

export function rankLabel(rank: number): string {
  return RANK_LABELS[rank - 2] ?? "?";
}

export function cardText(c: Card): string {
  return `${rankLabel(c.r)}${SUIT_SYMBOLS[c.s]}`;
}

export function suitName(c: Card): string {
  return SUIT_NAMES[c.s] ?? "";
}

export function freshDeck(): Card[] {
  const deck: Card[] = [];
  for (let s = 0; s < 4; s++) {
    for (let r = 2; r <= 14; r++) deck.push({ r, s });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = deck[i]!;
    deck[i] = deck[j]!;
    deck[j] = tmp;
  }
  return deck;
}

/** Every card not in `known`, i.e. what a player who sees only `known` must consider possible. */
export function unseenCards(known: Card[]): Card[] {
  return freshDeck().filter((c) => !known.some((k) => k.r === c.r && k.s === c.s));
}

/** What one internal chip (the first level's small blind) is worth on screen. */
const CHIP_VALUE = 50;

export function chipText(chips: number): string {
  return (chips * CHIP_VALUE).toLocaleString("ja-JP");
}

export function bbText(chips: number, bb: number): string {
  return `${Math.round((chips / bb) * 10) / 10}BB`;
}

export function amountText(chips: number, bb: number): string {
  return `${chipText(chips)}（${bbText(chips, bb)}）`;
}
