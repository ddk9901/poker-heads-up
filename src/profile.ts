import { addTendencies, emptyTendencies, type Tendencies } from "./tendencies";

/** The player's record, kept in this browser's IndexedDB. Nothing is sent anywhere. */
const DB_NAME = "poker-heads-up";
const STORE = "profile";
const RECORD_KEY = "tendencies";
const ADAPT_KEY = "adapt";

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function transact(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
    run(tx.objectStore(STORE));
  });
}

export async function loadProfile(): Promise<{ tendencies: Tendencies; adapt: boolean }> {
  const profile = { tendencies: emptyTendencies(), adapt: true };
  await transact("readonly", (store) => {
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
  return transact("readwrite", (store) => {
    const record = store.get(RECORD_KEY);
    record.onsuccess = () => {
      store.put(addTendencies({ ...emptyTendencies(), ...record.result }, seen), RECORD_KEY);
    };
  });
}

export function saveAdapt(adapt: boolean): Promise<void> {
  return transact("readwrite", (store) => void store.put(adapt, ADAPT_KEY));
}

export function clearTendencies(): Promise<void> {
  return transact("readwrite", (store) => void store.delete(RECORD_KEY));
}
