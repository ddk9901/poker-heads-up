/** This browser's IndexedDB, shared by the player's record and the match history. */
const DB_NAME = "poker-heads-up";
const VERSION = 2;

export type StoreName = "profile" | "matches" | "hands";

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, VERSION);
    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (event.oldVersion < 1) db.createObjectStore("profile");
      if (event.oldVersion < 2) {
        db.createObjectStore("matches", { keyPath: "id" });
        db.createObjectStore("hands", { keyPath: ["matchId", "number"] });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let a newer version of the page in another tab upgrade; reopen on the next use.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  return opening;
}

/** Run requests in one transaction; resolves once it has been committed. */
export async function transact(
  names: StoreName[],
  mode: IDBTransactionMode,
  run: (store: (name: StoreName) => IDBObjectStore) => void,
): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(names, mode);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
    run((name) => tx.objectStore(name));
  });
}
