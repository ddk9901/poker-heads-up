import { BASELINES_KEY, transact } from "./db";
import type { HandRecord, MatchRecord } from "./match-record";
import { observeHands } from "./replay";
import { addTendencies, emptyTendencies, type Tendencies } from "./tendencies";
import { handKey, newParts, type Baselines, type PlayData } from "./transfer";

/** What this page has recorded or imported itself; used when the browser refuses to store anything. */
const memory = { matches: new Map<string, MatchRecord>(), hands: new Map<string, HandRecord>(), baselines: {} as Baselines };

function remember(data: PlayData): void {
  for (const match of data.matches) memory.matches.set(match.id, match);
  for (const hand of data.hands) memory.hands.set(handKey(hand), hand);
  Object.assign(memory.baselines, data.baselines);
}

/** Store a finished hand together with its match's updated summary. */
export function saveHand(match: MatchRecord, hand: HandRecord): Promise<void> {
  remember({ matches: [match], hands: [hand], baselines: {} });
  return transact(["matches", "hands"], "readwrite", (store) => {
    store("matches").put(match);
    store("hands").put(hand);
  });
}

/** Everything recorded, newest match first. `saved` is false when it only exists in this page. */
export async function loadAll(): Promise<PlayData & { saved: boolean }> {
  let data: PlayData = {
    matches: [...memory.matches.values()],
    hands: [...memory.hands.values()],
    baselines: memory.baselines,
  };
  let saved = true;
  try {
    const stored: PlayData = { matches: [], hands: [], baselines: {} };
    await transact(["matches", "hands", "profile"], "readonly", (store) => {
      const matches = store("matches").getAll();
      matches.onsuccess = () => (stored.matches = matches.result);
      const hands = store("hands").getAll();
      hands.onsuccess = () => (stored.hands = hands.result);
      const baselines = store("profile").get(BASELINES_KEY);
      baselines.onsuccess = () => (stored.baselines = baselines.result ?? {});
    });
    data = stored;
  } catch {
    saved = false;
  }
  return { ...data, matches: data.matches.sort((a, b) => b.startedAt - a.startedAt), saved };
}

export async function loadTendencies(): Promise<Tendencies> {
  const { hands, baselines } = await loadAll();
  return Object.values(baselines).reduce(addTendencies, observeHands(hands));
}

/** Add whatever is missing here, all or nothing. Returns what was added. */
export async function importData(incoming: PlayData): Promise<PlayData> {
  let added = newParts(
    { matches: [...memory.matches.values()], handKeys: new Set(memory.hands.keys()), baselines: memory.baselines },
    incoming,
  );
  const fromMemory = added;
  try {
    await transact(["matches", "hands", "profile"], "readwrite", (store) => {
      const matches = store("matches").getAll();
      const keys = store("hands").getAllKeys();
      const baselines = store("profile").get(BASELINES_KEY);
      // Requests finish in order, so the other two are ready as well.
      baselines.onsuccess = () => {
        const handKeys = new Set((keys.result as [string, number][]).map(([matchId, number]) => handKey({ matchId, number })));
        added = newParts({ matches: matches.result, handKeys, baselines: baselines.result ?? {} }, incoming);
        for (const match of added.matches) store("matches").put(match);
        for (const hand of added.hands) store("hands").put(hand);
        store("profile").put({ ...baselines.result, ...added.baselines }, BASELINES_KEY);
      };
    });
  } catch (error) {
    // Out of space: nothing was written, so say so rather than keep it for this page only.
    if (error instanceof DOMException && error.name === "QuotaExceededError") throw error;
    added = fromMemory;
    remember(added);
  }
  return added;
}

/** Forget the matches, and with them what their hands said about the player. */
export function clearMatches(): Promise<void> {
  memory.matches.clear();
  memory.hands.clear();
  return transact(["matches", "hands"], "readwrite", (store) => {
    store("matches").clear();
    store("hands").clear();
  });
}

/** Start the tendencies afresh but keep the match history. */
export function clearTendencies(): Promise<void> {
  // Emptied rather than removed, so importing an old export does not bring them back.
  const emptied = (baselines: Baselines): Baselines =>
    Object.fromEntries(Object.keys(baselines).map((key) => [key, emptyTendencies()]));
  memory.baselines = emptied(memory.baselines);
  for (const [key, hand] of memory.hands) memory.hands.set(key, { ...hand, ignored: true });
  return transact(["hands", "profile"], "readwrite", (store) => {
    const baselines = store("profile").get(BASELINES_KEY);
    baselines.onsuccess = () => store("profile").put(emptied(baselines.result ?? {}), BASELINES_KEY);
    const hands = store("hands").openCursor();
    hands.onsuccess = () => {
      const cursor = hands.result;
      if (!cursor) return;
      cursor.update({ ...cursor.value, ignored: true });
      cursor.continue();
    };
  });
}
