import { transact } from "./db";
import type { HandRecord, MatchRecord } from "./match-record";

/** What this page has recorded itself; used when the browser refuses to store anything. */
const memory = { matches: new Map<string, MatchRecord>(), hands: new Map<string, HandRecord[]>() };

/** Store a finished hand together with its match's updated summary. */
export function saveHand(match: MatchRecord, hand: HandRecord): Promise<void> {
  memory.matches.set(match.id, match);
  memory.hands.set(match.id, [...(memory.hands.get(match.id) ?? []), hand]);
  return transact(["matches", "hands"], "readwrite", (store) => {
    store("matches").put(match);
    store("hands").put(hand);
  });
}

/** All matches, newest first. `saved` is false when they only exist in this page. */
export async function loadMatches(): Promise<{ matches: MatchRecord[]; saved: boolean }> {
  let matches = [...memory.matches.values()];
  let saved = true;
  try {
    await transact(["matches"], "readonly", (store) => {
      const request = store("matches").getAll();
      request.onsuccess = () => (matches = request.result);
    });
  } catch {
    saved = false;
  }
  return { matches: matches.sort((a, b) => b.startedAt - a.startedAt), saved };
}

export async function loadHands(matchId: string): Promise<HandRecord[]> {
  let hands = memory.hands.get(matchId) ?? [];
  try {
    await transact(["hands"], "readonly", (store) => {
      const request = store("hands").getAll(IDBKeyRange.bound([matchId, 0], [matchId, Infinity]));
      request.onsuccess = () => (hands = request.result);
    });
  } catch {
    // Fall back to what this page remembers.
  }
  return hands;
}

export function clearMatches(): Promise<void> {
  memory.matches.clear();
  memory.hands.clear();
  return transact(["matches", "hands"], "readwrite", (store) => {
    store("matches").clear();
    store("hands").clear();
  });
}
