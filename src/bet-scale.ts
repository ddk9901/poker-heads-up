import type { Game } from "./game";

/** Slider positions run from 0 (minimum) to this (all-in). */
export const SCALE_MAX = 1000;
/** Where a pot-sized bet sits when more than the pot can be bet. */
const POT_POSITION = 600;
/** Positions this close to a mark snap to it. */
const MARK_SNAP = 10;

const MARKS = [
  { label: "1/3", fraction: 1 / 3 },
  { label: "1/2", fraction: 1 / 2 },
  { label: "2/3", fraction: 2 / 3 },
  { label: "ポット", fraction: 1 },
];

export type BetScale = { minTo: number; maxTo: number; potTo: number; step: number; marks: { label: string; to: number }[] };

/** The player's total bet when betting or raising by a fraction of the pot (after calling). May not be legal. */
export function fractionTo(game: Game, fraction: number): number {
  const call = Math.max(0, game.currentBet - game.seats[0].bet);
  return game.currentBet + Math.round((game.potShown() + call) * fraction);
}

/** Marks cover only the sizes that can be bet; equal sizes share one. */
export function betScale(game: Game, minTo: number, maxTo: number): BetScale {
  const marks: BetScale["marks"] = [];
  if (minTo < maxTo) {
    for (const { label, fraction } of MARKS) {
      const to = fractionTo(game, fraction);
      const last = marks[marks.length - 1];
      if (to < minTo || to > maxTo) continue;
      if (last?.to === to) last.label += "・" + label;
      else marks.push({ label, to });
    }
  }
  return { minTo, maxTo, potTo: fractionTo(game, 1), step: game.sb, marks };
}

/**
 * Even steps up to the pot, then growing ones up to all-in. On an evenly spaced slider,
 * every size up to the pot would be squeezed into the left end when stacks are deep.
 */
export function toPosition({ minTo, maxTo, potTo }: BetScale, to: number): number {
  if (maxTo <= minTo) return 0;
  if (potTo <= minTo || potTo >= maxTo) return ((to - minTo) / (maxTo - minTo)) * SCALE_MAX;
  if (to <= potTo) return ((to - minTo) / (potTo - minTo)) * POT_POSITION;
  return POT_POSITION + (Math.log(to / potTo) / Math.log(maxTo / potTo)) * (SCALE_MAX - POT_POSITION);
}

/** The bet at a slider position: an end, a mark, or a half-big-blind step from the minimum. */
export function fromPosition(scale: BetScale, position: number): number {
  const { minTo, maxTo, potTo, step, marks } = scale;
  if (position <= 0 || maxTo <= minTo) return minTo;
  if (position >= SCALE_MAX) return maxTo;
  const mark = marks.find((m) => Math.abs(toPosition(scale, m.to) - position) <= MARK_SNAP);
  if (mark) return mark.to;
  let value: number;
  if (potTo <= minTo || potTo >= maxTo) value = minTo + (position / SCALE_MAX) * (maxTo - minTo);
  else if (position <= POT_POSITION) value = minTo + (position / POT_POSITION) * (potTo - minTo);
  else value = potTo * (maxTo / potTo) ** ((position - POT_POSITION) / (SCALE_MAX - POT_POSITION));
  if (value >= maxTo - step / 2) return maxTo;
  return Math.min(maxTo, minTo + Math.round((value - minTo) / step) * step);
}
