/** Small blind per level, in internal chips. The big blind is always double. */
export const LEVELS = [1, 2, 4, 8, 15, 25, 40];

export const DEFAULT_LEVEL_MINUTES = 3;

/** Blind level reached after `elapsedMs`. `minutes` of 0 means the blinds never go up. */
export function levelAt(elapsedMs: number, minutes: number): number {
  if (minutes <= 0) return 0;
  return Math.min(LEVELS.length - 1, Math.floor(elapsedMs / (minutes * 60_000)));
}
