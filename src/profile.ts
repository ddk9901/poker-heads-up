import { STANDARD_STYLE, type CpuStyle } from "./cpu-rules";
import { transact } from "./db";
import { readStyle, sameStyle } from "./transfer";

const ADAPT_KEY = "adapt";
const STYLE_KEY = "cpuStyle";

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

/** The imported way of playing, or the standard one if there is none. */
export async function loadStyle(): Promise<CpuStyle> {
  let stored: unknown;
  await transact(["profile"], "readonly", (store) => {
    const request = store("profile").get(STYLE_KEY);
    request.onsuccess = () => (stored = request.result);
  });
  if (stored === undefined) return STANDARD_STYLE;
  try {
    return readStyle(stored);
  } catch {
    return STANDARD_STYLE;
  }
}

/** The standard style is not stored, so that it follows later versions of the game. */
export function saveStyle(style: CpuStyle): Promise<void> {
  return transact(["profile"], "readwrite", (store) => {
    if (sameStyle(style, STANDARD_STYLE)) store("profile").delete(STYLE_KEY);
    else store("profile").put(style, STYLE_KEY);
  });
}
