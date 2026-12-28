import type { Card } from "./cards";
import { STANDARD_STYLE, type CpuStrategy, type CpuStyle } from "./cpu-rules";
import type { HandAction } from "./game";
import type { HandRecord, MatchRecord, Thinking, Thought } from "./match-record";
import { HAND_NAMES, type PushFoldRange } from "./pushfold";
import type { HandPlay } from "./replay";
import { emptyTendencies, TENDENCY_KEYS, type Tendencies, type TendencyKey } from "./tendencies";

/** Tendencies from before hands were recorded, by the id of the browser record they came from. */
export type Baselines = Record<string, Tendencies>;
export type PlayData = { matches: MatchRecord[]; hands: HandRecord[]; baselines: Baselines };

const APP = "poker-heads-up";
const FORMAT = 1;

export class ImportError extends Error {}

/** What to add about the CPU. Importing its strategy makes the CPU play by it. */
export type CpuParts = { decisions: boolean; strategy: CpuStrategy | null };

export function exportText(data: PlayData, cpu: CpuParts, now = new Date()): string {
  const hands = cpu.decisions ? data.hands : data.hands.map(({ thinking: _, ...hand }) => hand);
  const strategy = cpu.strategy ? { cpuStrategy: cpu.strategy } : {};
  return JSON.stringify({ app: APP, format: FORMAT, exportedAt: now.toISOString(), ...strategy, ...data, hands });
}

/** How the CPU should play from now on. */
export type CpuSettings = { style: CpuStyle; adapt: boolean };
export type ImportedData = PlayData & { cpu: CpuSettings | null };

type Fields = Record<string, unknown>;

function check(ok: boolean): asserts ok {
  if (!ok) throw new ImportError("ファイルの内容が壊れているか、対応していない形式です。");
}
function fields(value: unknown): Fields {
  check(typeof value === "object" && value !== null && !Array.isArray(value));
  return value as Fields;
}
function list<T>(value: unknown, max: number, read: (item: unknown) => T): T[] {
  check(Array.isArray(value) && value.length <= max);
  return (value as unknown[]).map(read);
}
function int(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  check(Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max);
  return value as number;
}
function num(value: unknown, min: number, max: number): number {
  check(typeof value === "number" && value >= min && value <= max);
  return value as number;
}
function oneOf<T>(value: unknown, options: readonly T[]): T {
  check(options.includes(value as T));
  return value as T;
}
function text(value: unknown, pattern: RegExp): string {
  check(typeof value === "string" && pattern.test(value));
  return value as string;
}
const id = (value: unknown) => text(value, /^[A-Za-z0-9][\w.-]{0,63}$/);

function readCard(value: unknown): Card {
  const c = fields(value);
  return { r: int(c.r, 2, 14), s: int(c.s, 0, 3) };
}

function readMatch(value: unknown): MatchRecord {
  const m = fields(value);
  return {
    id: id(m.id),
    startedAt: int(m.startedAt, 0, 8.64e15),
    durationMs: int(m.durationMs),
    startBb: int(m.startBb, 1),
    levelMinutes: int(m.levelMinutes),
    hands: int(m.hands, 1),
    result: oneOf(m.result, ["win", "loss", null] as const),
  };
}

function readAction(value: unknown): HandAction {
  const a = fields(value);
  const seat = oneOf(a.seat, [0, 1] as const);
  const kind = oneOf(a.kind, ["fold", "check", "call", "raiseTo"] as const);
  return kind === "raiseTo" ? { seat, kind, to: int(a.to, 1) } : { seat, kind };
}

function readPlay(value: unknown): HandPlay | null {
  if (value === null) return null;
  const p = fields(value);
  return { button: oneOf(p.button, [0, 1] as const), sb: int(p.sb, 1), actions: list(p.actions, 1000, readAction) };
}

function readThought(value: unknown): Thought {
  const t = fields(value);
  const reads = fields(t.reads);
  const share = (n: unknown) => (n === null ? null : num(n, 0, 1));
  const read = (key: TendencyKey) => num(reads[key], -1, 1);
  return {
    at: int(t.at, 0, 1000),
    reason: text(t.reason, /^.{0,200}$/),
    street: oneOf(t.street, ["preflop", "flop", "turn", "river"] as const),
    pot: int(t.pot),
    toCall: int(t.toCall),
    effectiveBb: num(t.effectiveBb, 0, Number.MAX_SAFE_INTEGER),
    score: t.score === null ? null : num(t.score, -100, 100),
    equity: share(t.equity),
    strength: share(t.strength),
    callStrength: share(t.callStrength),
    requiredEquity: share(t.requiredEquity),
    reads: {
      enter: read("enter"),
      openRaise: read("openRaise"),
      foldPreflop: read("foldPreflop"),
      bet: read("bet"),
      foldPostflop: read("foldPostflop"),
    },
  };
}

function readThinking(value: unknown): Thinking {
  const t = fields(value);
  const hole = list(t.hole, 2, readCard);
  check(hole.length === 2);
  return { hole, decisions: list(t.decisions, 1000, readThought) };
}

function readHand(value: unknown): HandRecord {
  const h = fields(value);
  const stacks = list(h.stacks, 2, (n) => int(n));
  const hero = list(h.hero, 2, readCard);
  const cpu = h.cpu === null ? null : list(h.cpu, 2, readCard);
  check(stacks.length === 2 && hero.length === 2 && (!cpu || cpu.length === 2));
  const hand: HandRecord = {
    matchId: id(h.matchId),
    number: int(h.number, 1),
    hero,
    cpu,
    board: list(h.board, 5, readCard),
    winner: oneOf(h.winner, [0, 1, "split", null] as const),
    change: int(h.change, Number.MIN_SAFE_INTEGER),
    stacks: [stacks[0]!, stacks[1]!],
    lines: list(h.lines, 1000, (line) => text(line, /^.{0,200}$/)),
    play: readPlay(h.play),
  };
  if (h.ignored === true) hand.ignored = true;
  if (h.thinking !== undefined) hand.thinking = readThinking(h.thinking);
  return hand;
}

function readTendencies(value: unknown): Tendencies {
  const t = fields(value);
  const result = emptyTendencies();
  for (const key of TENDENCY_KEYS) {
    const tally = fields(t[key]);
    const chances = int(tally.chances);
    result[key] = { times: int(tally.times, 0, chances), chances };
  }
  return result;
}

/** One of the CPU's numbers, within limits that keep its play working and its decisions recordable. */
function readRule(key: string, value: unknown): number {
  if (key === "trials" || key === "runouts") return int(value, 1, 5000);
  if (key === "noise" || key === "trust" || key.includes("Chance")) return num(value, 0, 1);
  if (/^\d+$/.test(key)) return num(value, 0, 40);
  return num(value, -100, 100);
}

/** Read numbers laid out like `standard`. A setting the file does not have yet keeps its standard value. */
function readLike<T>(standard: T, value: unknown, name = ""): T {
  if (value === undefined) return standard;
  if (typeof standard === "number") return readRule(name, value) as T;
  if (Array.isArray(standard)) {
    const items = list(value, standard.length, (item) => item);
    check(items.length === standard.length);
    return standard.map((item, i) => readLike(item, items[i], name)) as T;
  }
  const from = fields(value);
  return Object.fromEntries(Object.entries(standard as Fields).map(([key, item]) => [key, readLike(item, from[key], key)])) as T;
}

function readRange(value: unknown): PushFoldRange {
  const r = fields(value);
  const hands = (names: unknown) => {
    const wanted = new Set(text(names, /^[\w ]{0,1000}$/).split(" ").filter(Boolean));
    const known = HAND_NAMES.filter((name) => wanted.has(name));
    check(known.length === wanted.size);
    return known.join(" ");
  };
  return { depthBb: num(r.depthBb, 0, 100_000), push: hands(r.push), call: hands(r.call) };
}

export function readStyle(value: unknown): CpuStyle {
  const s = fields(value);
  const pushFold = fields(s.pushFold);
  const ranges = list(pushFold.ranges, 200, readRange);
  check(ranges.length > 0);
  return {
    values: readLike(STANDARD_STYLE.values, fields(s.values)),
    pushFold: { maxBb: num(pushFold.maxBb, 0, 100_000), ranges },
  };
}

function readCpu(value: unknown): CpuSettings {
  return { style: readStyle(value), adapt: oneOf(fields(fields(value).current).adapt, [true, false]) };
}

export const sameStyle = (a: CpuStyle, b: CpuStyle) => JSON.stringify(a) === JSON.stringify(b);

/** Read an exported file. Throws ImportError, without having changed anything, if any part is wrong. */
export function parseImport(source: string): ImportedData {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    check(false);
  }
  const file = fields(json);
  check(file.app === APP);
  if (typeof file.format === "number" && file.format > FORMAT) {
    throw new ImportError("新しいバージョンで書き出されたファイルです。このページを再読み込みしてから試してください。");
  }
  check(file.format === FORMAT);
  const matches = list(file.matches, Infinity, readMatch);
  const hands = list(file.hands, Infinity, readHand);
  const ids = new Set(matches.map((m) => m.id));
  check(hands.every((h) => ids.has(h.matchId)));
  const baselines: Baselines = {};
  for (const [key, value] of Object.entries(fields(file.baselines))) baselines[id(key)] = readTendencies(value);
  return { matches, hands, baselines, cpu: file.cpuStrategy === undefined ? null : readCpu(file.cpuStrategy) };
}

export const handKey = (h: { matchId: string; number: number }) => `${h.matchId}/${h.number}`;

/** The parts of `incoming` that are missing here. What is already recorded always stays as it is. */
export function newParts(
  existing: { matches: MatchRecord[]; handKeys: Set<string>; baselines: Baselines },
  incoming: PlayData,
): PlayData {
  const known = new Map(existing.matches.map((m) => [m.id, m]));
  return {
    // A later export of the same match carries its continuation.
    matches: incoming.matches.filter((m) => m.hands > (known.get(m.id)?.hands ?? 0)),
    hands: incoming.hands.filter((h) => !existing.handKeys.has(handKey(h))),
    baselines: Object.fromEntries(Object.entries(incoming.baselines).filter(([key]) => !(key in existing.baselines))),
  };
}
