import type { Card } from "./cards";
import type { CpuStyle } from "./cpu-rules";
import type { Game } from "./game";
import { strength } from "./eval";
import { HAND_NAMES, handIndex } from "./pushfold";
import { NO_READS, type Reads } from "./tendencies";

/** Starting hands from best to worst by their chance of winning against a random hand. */
const BY_STRENGTH = (
  "AA KK QQ JJ TT 99 88 AKs AQs 77 AJs AKo AQo ATs AJo KQs 66 A9s ATo KJs A8s KTs KQo A7s A9o KJo QJs 55 A8o K9s A6s KTo A5s QTs " +
  "A4s A7o K8s A3s QJo A6o A5o K9o Q9s K7s JTs QTo A2s 44 K6s A4o K8o Q8s A3o K5s J9s Q9o JTo K7o K4s A2o K6o Q7s T9s K3s J8s 33 Q8o J9o " +
  "Q6s K2s K5o Q5s T8s K4o J7s Q4s Q7o T9o K3o J8o Q6o Q3s 98s K2o J6s T7s 22 Q2s Q5o J5s J7o T8o 97s Q4o J4s T6s J3s Q3o 98o J6o 87s T7o " +
  "J2s 96s Q2o J5o T5s T4s 97o 86s T6o J4o 95s T3s J3o 76s 87o T2s 85s 96o T5o J2o 94s 75s T4o 93s 86o 65s 95o 84s T3o 92s 76o T2o 74s 85o " +
  "54s 64s 83s 94o 75o 82s 73s 93o 65o 53s 84o 63s 92o 43s 74o 54o 72s 64o 52s 62s 83o 42s 82o 73o 53o 32s 63o 43o 52o 72o 62o 42o 32o"
);

const cardOf = (id: number): Card => ({ r: 2 + (id >> 2), s: id & 3 });
const idOf = (c: Card) => (c.r - 2) * 4 + c.s;

const COMBOS = 1326;
const first = new Uint8Array(COMBOS);
const second = new Uint8Array(COMBOS);
/** Share of all starting hands that are better, by combination of two cards: 0 is the best. */
const preflopPlace = new Float64Array(COMBOS);
{
  let i = 0;
  for (let a = 0; a < 52; a++) {
    for (let b = a + 1; b < 52; b++) {
      first[i] = a;
      second[i++] = b;
    }
  }
  const order = new Map(BY_STRENGTH.split(" ").map((name, place) => [name, place]));
  const placeOf = (combo: number) => order.get(HAND_NAMES[handIndex(cardOf(first[combo]!), cardOf(second[combo]!))]!)!;
  const sorted = Array.from({ length: COMBOS }, (_, combo) => combo).sort((x, y) => placeOf(x) - placeOf(y));
  sorted.forEach((combo, place) => (preflopPlace[combo] = place / COMBOS));
}

/** How likely the opponent is to hold each combination of two cards. */
type Range = Float64Array;

const usable = (combo: number, dead: Uint8Array) => !dead[first[combo]!] && !dead[second[combo]!];

function marked(cards: Card[]): Uint8Array {
  const dead = new Uint8Array(52);
  for (const c of cards) dead[idOf(c)] = 1;
  return dead;
}

/** Complete the board at random `trials` times; a full board needs, and gets, only one go. */
function forEachRunout(board: Card[], known: Card[], trials: number, visit: (full: Int32Array, dead: Uint8Array) => void): void {
  const full = new Int32Array(5);
  board.forEach((c, i) => (full[i] = idOf(c)));
  const dead = marked([...board, ...known]);
  const times = board.length === 5 ? 1 : trials;
  for (let t = 0; t < times; t++) {
    for (let i = board.length; i < 5; ) {
      const id = Math.floor(Math.random() * 52);
      if (dead[id]) continue;
      dead[id] = 1;
      full[i++] = id;
    }
    visit(full, dead);
    for (let i = board.length; i < 5; i++) dead[full[i]!] = 0;
  }
}

const remembered = new Map<string, Float64Array>();

/** Average share of random hands that each combination beats by the river, on this board. */
function boardStrength(board: Card[], runouts: number): Float64Array {
  const key = [runouts, ...board.map(idOf)].join();
  const known = remembered.get(key);
  if (known) return known;
  const total = new Float64Array(COMBOS);
  const count = new Uint16Array(COMBOS);
  forEachRunout(board, [], runouts, (full, dead) => {
    // Hand strength and combination packed into one number, so that a plain numeric sort orders them.
    const packed = new Float64Array(COMBOS);
    let n = 0;
    for (let i = 0; i < COMBOS; i++) if (usable(i, dead)) packed[n++] = strength(first[i]!, second[i]!, full) * 2048 + i;
    const sorted = packed.subarray(0, n).sort();
    for (let from = 0; from < n; ) {
      const value = Math.floor(sorted[from]! / 2048);
      let to = from + 1;
      while (to < n && Math.floor(sorted[to]! / 2048) === value) to++;
      for (let k = from; k < to; k++) {
        const combo = sorted[k]! % 2048;
        total[combo]! += (from + to) / 2 / n;
        count[combo]!++;
      }
      from = to;
    }
  });
  for (let i = 0; i < COMBOS; i++) if (count[i]) total[i]! /= count[i]!;
  if (remembered.size >= 8) remembered.clear();
  remembered.set(key, total);
  return total;
}

/** Share of the range that is better than each combination: 0 is its best hand, 1 its worst. */
function places(range: Range, board: Card[], runouts: number): Float64Array {
  if (board.length === 0) return preflopPlace;
  const value = boardStrength(board, runouts);
  const order = Array.from({ length: COMBOS }, (_, i) => i)
    .filter((i) => range[i]! > 0)
    .sort((a, b) => value[b]! - value[a]!);
  const all = order.reduce((sum, i) => sum + range[i]!, 0);
  const place = new Float64Array(COMBOS);
  let better = 0;
  for (const i of order) {
    place[i] = (better + range[i]! / 2) / all;
    better += range[i]!;
  }
  return place;
}

/** Close to 1 for hands well inside the best `share`, close to 0 well outside. */
const within = (place: number, share: number, softness: number) => 1 / (1 + Math.exp((place - share) / Math.max(0.01, softness)));

type RangeRule = CpuStyle["values"]["range"];

/** The expectations, shifted by how this player differs from a typical one. */
function adjusted(rule: RangeRule, reads: Reads): RangeRule {
  const share = (n: number) => Math.min(1, Math.max(0.03, n));
  const bluff = (chance: number, read: number) => Math.min(1, Math.max(0.01, chance + read * rule.bluffPerRead));
  return {
    ...rule,
    openShare: share(rule.openShare + reads.openRaise),
    raiseLimpShare: share(rule.raiseLimpShare + reads.openRaise),
    limpShare: share(rule.limpShare + reads.enter),
    callRaiseShare: share(rule.callRaiseShare - reads.foldPreflop),
    preflopBluffChance: bluff(rule.preflopBluffChance, reads.openRaise),
    betShare: share(rule.betShare + reads.bet),
    betBluffChance: bluff(rule.betBluffChance, reads.bet),
    callShare: share(rule.callShare - reads.foldPostflop),
  };
}

/**
 * What the player can hold, judged only from the cards the CPU sees and the actions so far.
 * Every action keeps the hands that would usually be played that way and plays down the others.
 */
export function playerRange(game: Game, standard: RangeRule, reads: Reads = NO_READS): Range {
  const rule = adjusted(standard, reads);
  const dead = marked([...game.seats[1].hole, ...game.board]);
  let range = new Float64Array(COMBOS);
  for (let i = 0; i < COMBOS; i++) range[i] = usable(i, dead) ? 1 : 0;

  let boardSize = 0;
  let pot = 0;
  let bets = game.button === 0 ? [game.sb, game.bb] : [game.bb, game.sb];
  let raises = 0;
  let actions = 0;
  for (const action of game.handActions) {
    const { seat } = action;
    const facing = Math.max(...bets) - bets[seat]!;
    const potNow = pot + bets[0]! + bets[1]!;
    if (seat === 0 && action.kind !== "fold") {
      const place = places(range, game.board.slice(0, boardSize), rule.runouts);
      // How far the action goes beyond a normal-sized one: bigger bets are made with fewer hands.
      const shrink = (size: number, normal: number) => Math.min(1.2, Math.sqrt(normal / Math.max(size, 0.01)));
      let likely: (place: number) => number;
      const raiseShare = boardSize === 0
        ? raises === 0 ? (game.button === 0 ? rule.openShare : rule.raiseLimpShare) : rule.reraiseShare * 0.45 ** (raises - 1)
        : facing > 0 ? rule.raiseShare * 0.6 ** (raises - 1) : rule.betShare;
      const bluff = boardSize === 0 ? rule.preflopBluffChance : facing > 0 ? rule.raiseBluffChance : rule.betBluffChance;
      const raising = (p: number, share: number, bluffs = bluff) => bluffs + (1 - bluffs) * within(p, share, rule.softness * Math.min(1, share * 3));
      if (action.kind === "raiseTo") {
        const size = boardSize === 0
          ? action.to / (raises === 0 ? game.bb * 2.5 : Math.max(...bets) * 3)
          : (action.to - bets[seat]! - facing) / (potNow + facing) / 0.6;
        const share = raiseShare * shrink(size, 1);
        const bluffs = bluff * Math.min(1, shrink(size, 1)) ** rule.bigBetDoubt;
        likely = (p) => raising(p, share, bluffs);
      } else if (action.kind === "call") {
        // The better the price, the more hands go on.
        const odds = facing / (potNow + facing);
        const share = boardSize === 0
          ? raises === 0 ? rule.limpShare : Math.min(1, (rule.callRaiseShare * 0.3) / odds) * 0.6 ** (raises - 1)
          : Math.min(0.95, (rule.callShare * 0.27) / odds);
        likely = (p) => (0.03 + 0.97 * within(p, share, rule.softness)) * (1 - rule.raiseStrongChance * raising(p, raiseShare));
      } else {
        likely = (p) => 1 - rule.raiseStrongChance * raising(p, raiseShare);
      }
      const next = range.map((weight, i) => (weight > 0 ? weight * (1 - rule.trust + rule.trust * likely(place[i]!)) : 0));
      if (next.some((weight) => weight > 0)) range = next;
    }

    // Follow the betting, to know the pot and the street of the next action.
    actions++;
    if (action.kind === "raiseTo") {
      bets[seat] = action.to;
      raises++;
    } else if (action.kind === "call") bets[seat] = Math.max(...bets);
    const limp = boardSize === 0 && actions === 1;
    if ((action.kind === "call" && !limp) || (action.kind === "check" && actions > 1)) {
      pot += bets[0]! + bets[1]!;
      bets = [0, 0];
      raises = 0;
      actions = 0;
      boardSize = boardSize === 0 ? 3 : boardSize + 1;
    }
  }
  return range;
}

/** The CPU's chance of winning at showdown against a range, over `trials` random boards. */
export function rangeEquity(hole: Card[], board: Card[], range: Range, trials: number): number {
  const [a, b] = [idOf(hole[0]!), idOf(hole[1]!)];
  let won = 0;
  let all = 0;
  forEachRunout(board, hole, trials, (full, dead) => {
    const mine = strength(a, b, full);
    for (let i = 0; i < COMBOS; i++) {
      const weight = range[i]!;
      if (weight === 0 || !usable(i, dead)) continue;
      const theirs = strength(first[i]!, second[i]!, full);
      all += weight;
      won += mine > theirs ? weight : mine === theirs ? weight / 2 : 0;
    }
  });
  return all > 0 ? won / all : 0.5;
}
