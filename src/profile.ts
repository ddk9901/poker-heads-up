import { transact } from "./db";

const ADAPT_KEY = "adapt";

/** Whether the CPU should adapt to the player; on unless switched off. */
export async function loadAdapt(): Promise<boolean> {
  let adapt = true;
  await transact(["profile"], "readonly", (store) => {
    const request = store("profile").get(ADAPT_KEY);
    request.onsuccess = () => {
      if (typeof request.result === "boolean") adapt = request.result;
    };
  });
  return adapt;
}

export function saveAdapt(adapt: boolean): Promise<void> {
  return transact(["profile"], "readwrite", (store) => void store("profile").put(adapt, ADAPT_KEY));
}
