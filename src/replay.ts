import { bbText, freshDeck } from "./cards";
import { LEVELS } from "./blinds";
import { Game, type HandAction, type PlayerAction, type SeatIndex } from "./game";
import type { HandRecord, MatchRecord } from "./match-record";
import { addTendencies, emptyTendencies, observe, TENDENCY_KEYS, type Tendencies } from "./tendencies";

/** Everything needed to play a recorded hand through the rules again, apart from the cards. */
export type HandPlay = { button: SeatIndex; sb: number; actions: HandAction[] };

/** What a recorded hand says about the player, or null if it cannot be replayed. */
export function observeHand(hand: HandRecord): Tendencies | null {
  if (!hand.play) return null;
  const { button, sb, actions } = hand.play;
  const level = LEVELS.indexOf(sb);
  if (level < 0) return null;
  try {
    const game = new Game();
    game.seats[0].stack = hand.stacks[0] - hand.change;
    game.seats[1].stack = hand.stacks[1] + hand.change;
    game.button = (1 - button) as SeatIndex; // startHand passes it to the other seat
    game.startHand(freshDeck(), level);
    let seen = emptyTendencies();
    for (const { seat, ...action } of actions) {
      while (game.phase === "between") game.dealNext();
      if (seat === 0) seen = addTendencies(seen, observe(game, action));
      game.act(seat, action);
    }
    return seen;
  } catch {
    return null;
  }
}

/** Tendencies over all hands the player has not cleared. */
export function observeHands(hands: HandRecord[]): Tendencies {
  let total = emptyTendencies();
  for (const hand of hands) {
    const seen = hand.ignored ? null : observeHand(hand);
    if (seen) total = addTendencies(total, seen);
  }
  return total;
}

const AMOUNT = "([\\d,]+)（([\\d.]+BB)）";
const chipsOf = (shown: string) => Number(shown.replace(/,/g, "")) / 50;

/**
 * The small blind of a logged hand. A hand that raised the blinds names them. Otherwise every amount,
 * shown in chips and in big blinds, has to fit. Several levels can fit when a blind put someone all-in
 * for a sliver of it (100 is 0.1BB at two levels); the lowest is used then. Such a hand plays out the
 * same at each of them, and is too short-stacked to count towards the tendencies.
 */
function blindFromLines(lines: string[]): number | undefined {
  const raised = lines.map((line) => /^ブラインドアップ: ([\d,]+) \//.exec(line)).find(Boolean);
  if (raised) return LEVELS.find((level) => level === chipsOf(raised[1]!));
  const amounts = lines.flatMap((line) => [...line.matchAll(new RegExp(AMOUNT, "g"))]);
  if (amounts.length === 0) return undefined;
  return LEVELS.find((level) => amounts.every((m) => bbText(chipsOf(m[1]!), level * 2) === m[2]));
}

/** Recover the play from the log lines of hands recorded before `play` existed. */
export function playFromLines(lines: string[]): HandPlay | null {
  const button = lines.includes("あなたがボタン（SB）") ? 0 : lines.includes("CPUがボタン（SB）") ? 1 : null;
  if (button === null) return null;
  const sb = blindFromLines(lines);
  if (sb === undefined) return null;
  const actions: HandAction[] = [];
  for (const line of lines) {
    const spoken = /^(あなた|CPU): (.*)$/.exec(line);
    if (!spoken) continue;
    const text = spoken[2]!;
    let action: PlayerAction | null = null;
    const raise = new RegExp(`^(?:${AMOUNT} (?:をベット|にレイズ)|オールイン ${AMOUNT})$`).exec(text);
    if (text === "フォールド") action = { kind: "fold" };
    else if (text === "チェック") action = { kind: "check" };
    else if (new RegExp(`^(?:${AMOUNT} をコール|オールインでコール ${AMOUNT})$`).test(text)) action = { kind: "call" };
    else if (raise) action = { kind: "raiseTo", to: chipsOf((raise[1] ?? raise[3])!) };
    if (action) actions.push({ seat: spoken[1] === "CPU" ? 1 : 0, ...action });
  }
  return { button, sb, actions };
}

/**
 * Bring data from before `play` existed up to date. The old tendency totals had no link to hands,
 * so take out what the recorded hands explain and keep the rest as a separate baseline.
 */
export function migrate(
  matches: MatchRecord[],
  oldHands: Omit<HandRecord, "play">[],
  total: Tendencies,
): { hands: HandRecord[]; baseline: Tendencies } {
  const startedAt = new Map(matches.map((m) => [m.id, m.startedAt]));
  const newestFirst = [...oldHands].sort(
    (a, b) => (startedAt.get(b.matchId) ?? 0) - (startedAt.get(a.matchId) ?? 0) || b.number - a.number,
  );
  let explained = emptyTendencies();
  let cleared = false;
  const hands = newestFirst.map((old): HandRecord => {
    const hand: HandRecord = { ...old, play: playFromLines(old.lines) };
    const seen = observeHand(hand);
    if (!seen) return { ...hand, play: null };
    const next = addTendencies(explained, seen);
    // More than the total holds: these hands are from before the player cleared the record.
    cleared ||= TENDENCY_KEYS.some((k) => next[k].chances > total[k].chances || next[k].times > total[k].times);
    if (cleared) return { ...hand, ignored: true };
    explained = next;
    return hand;
  });
  const baseline = emptyTendencies();
  for (const key of TENDENCY_KEYS) {
    const chances = total[key].chances - explained[key].chances;
    baseline[key] = { chances, times: Math.min(chances, total[key].times - explained[key].times) };
  }
  return { hands, baseline };
}
