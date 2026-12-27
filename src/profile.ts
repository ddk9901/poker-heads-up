import { transact } from "./db";
import { addTendencies, emptyTendencies, type Tendencies } from "./tendencies";

/** The player's record, kept in this browser's IndexedDB. Nothing is sent anywhere. */
const RECORD_KEY = "tendencies";
const ADAPT_KEY = "adapt";

export async function loadProfile(): Promise<{ tendencies: Tendencies; adapt: boolean }> {
  const profile = { tendencies: emptyTendencies(), adapt: true };
  await transact(["profile"], "readonly", (open) => {
    const store = open("profile");
    const record = store.get(RECORD_KEY);
    record.onsuccess = () => {
      // Merging tolerates records saved before a tendency was added.
      if (record.result) profile.tendencies = addTendencies(emptyTendencies(), { ...emptyTendencies(), ...record.result });
    };
    const adapt = store.get(ADAPT_KEY);
    adapt.onsuccess = () => {
      if (typeof adapt.result === "boolean") profile.adapt = adapt.result;
    };
  });
  return profile;
}

/** Add to the stored record in one transaction, so two open tabs do not overwrite each other. */
export function saveObservation(seen: Tendencies): Promise<void> {
  return transact(["profile"], "readwrite", (open) => {
    const store = open("profile");
    const record = store.get(RECORD_KEY);
    record.onsuccess = () => {
      store.put(addTendencies({ ...emptyTendencies(), ...record.result }, seen), RECORD_KEY);
    };
  });
}

export function saveAdapt(adapt: boolean): Promise<void> {
  return transact(["profile"], "readwrite", (store) => void store("profile").put(adapt, ADAPT_KEY));
}

export function clearTendencies(): Promise<void> {
  return transact(["profile"], "readwrite", (store) => void store("profile").delete(RECORD_KEY));
}
