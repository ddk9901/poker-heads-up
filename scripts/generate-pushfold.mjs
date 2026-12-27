// Computes the heads-up all-in-or-fold equilibrium and writes src/pushfold-data.ts.
// Usage: npm run generate:pushfold
//
// Model: the small blind either moves all-in or folds; the big blind either calls or folds.
// Payoffs are chips in big blinds, blinds 0.5 / 1, no antes. Equities between the 169
// starting-hand classes come from random boards, so results vary very slightly per run.
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

const SAMPLES = 20_000;
const ITERATIONS = 20_000;
const DEPTHS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 30, 50, 100, 200];
const N = 169;

// Class index: row * 13 + col with ranks ordered A..2; row < col suited, row > col offsuit.
function combos(index) {
  const row = Math.floor(index / 13);
  const col = index % 13;
  const out = [];
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      if (row === col ? a < b : row < col ? a === b : a !== b) out.push([(14 - row) * 4 + a, (14 - col) * 4 + b]);
    }
  }
  return out;
}

const high = (mask) => 31 - Math.clz32(mask);
function straight(mask) {
  if (mask & (1 << 14)) mask |= 2;
  const run = mask & (mask >> 1) & (mask >> 2) & (mask >> 3) & (mask >> 4);
  return run ? high(run) + 4 : 0;
}
function top(mask, count, value) {
  for (let i = 0; i < count; i++) {
    const h = mask ? high(mask) : 0;
    value = value * 16 + h;
    mask &= ~(1 << h);
  }
  return value;
}

/** Strength of the best five of seven cards; cards are rank * 4 + suit. */
const suitMask = new Int32Array(4);
const suitCount = new Int32Array(4);
function strength(c0, c1, board) {
  suitMask.fill(0);
  suitCount.fill(0);
  let one = 0, two = 0, three = 0, four = 0;
  for (let i = 0; i < 7; i++) {
    const card = i === 0 ? c0 : i === 1 ? c1 : board[i - 2];
    const bit = 1 << (card >> 2);
    four |= three & bit;
    three |= two & bit;
    two |= one & bit;
    one |= bit;
    suitMask[card & 3] |= bit;
    suitCount[card & 3]++;
  }
  let flush = 0;
  for (let s = 0; s < 4; s++) if (suitCount[s] >= 5) flush = suitMask[s];
  if (flush) {
    const h = straight(flush);
    if (h) return (8 * 16 + h) * 65536;
  }
  if (four) return top(one & ~(1 << high(four)), 1, 7 * 16 + high(four)) * 4096;
  if (three) {
    const h = high(three);
    const pair = two & ~(1 << h);
    if (pair) return ((6 * 16 + h) * 16 + high(pair)) * 4096;
  }
  if (flush) return top(flush, 5, 5);
  const h = straight(one);
  if (h) return (4 * 16 + h) * 65536;
  if (three) return top(one & ~(1 << high(three)), 2, 3 * 16 + high(three)) * 256;
  if (two) {
    const p = high(two);
    const rest = two & ~(1 << p);
    if (rest) {
      const q = high(rest);
      return top(one & ~(1 << p) & ~(1 << q), 1, (2 * 16 + p) * 16 + q) * 256;
    }
    return top(one & ~(1 << p), 3, 16 + p) * 16;
  }
  return top(one, 5, 0);
}

function matchup(i, j) {
  const pairs = [];
  for (const a of combos(i)) {
    for (const b of combos(j)) if (!a.some((card) => b.includes(card))) pairs.push([a, b]);
  }
  if (i === j) return { weight: pairs.length, equity: 0.5 };
  const board = new Int32Array(5);
  let score = 0;
  for (let s = 0; s < SAMPLES; s++) {
    const [a, b] = pairs[s % pairs.length];
    for (let k = 0; k < 5; ) {
      const card = 8 + Math.floor(Math.random() * 52);
      if (card === a[0] || card === a[1] || card === b[0] || card === b[1]) continue;
      let used = false;
      for (let m = 0; m < k; m++) if (board[m] === card) used = true;
      if (!used) board[k++] = card;
    }
    const x = strength(a[0], a[1], board);
    const y = strength(b[0], b[1], board);
    score += x > y ? 1 : x === y ? 0.5 : 0;
  }
  return { weight: pairs.length, equity: score / SAMPLES };
}

function solve(depth, weight, equity) {
  const push = new Float64Array(N).fill(1);
  const call = new Float64Array(N).fill(1);
  const pushGain = (range, i) => {
    let gain = 0, total = 0;
    for (let j = 0; j < N; j++) {
      const w = weight[i * N + j];
      total += w;
      gain += w * (range[j] * depth * (2 * equity[i * N + j] - 1) + (1 - range[j]));
    }
    return gain / total + 0.5; // relative to folding the small blind
  };
  const callGain = (range, j) => {
    let gain = 0;
    for (let i = 0; i < N; i++) gain += weight[i * N + j] * range[i] * (depth * (1 - 2 * equity[i * N + j]) + 1);
    return gain; // relative to folding the big blind
  };
  // Fictitious play: each side keeps averaging in its best response to the other's average.
  for (let t = 1; t <= ITERATIONS; t++) {
    const step = 1 / (t + 1);
    if (t % 2) for (let i = 0; i < N; i++) push[i] += step * ((pushGain(call, i) > 0 ? 1 : 0) - push[i]);
    else for (let j = 0; j < N; j++) call[j] += step * ((callGain(push, j) > 0 ? 1 : 0) - call[j]);
  }
  const p = push.map(Math.round);
  const c = call.map(Math.round);
  // How much a perfect opponent could gain per hand against the rounded, pure strategy.
  let all = 0, lossPush = 0, lossCall = 0;
  for (let i = 0; i < N; i++) {
    let w = 0;
    for (let j = 0; j < N; j++) w += weight[i * N + j];
    all += w;
    const g = pushGain(c, i);
    lossPush += w * (Math.max(0, g) - p[i] * g);
  }
  for (let j = 0; j < N; j++) {
    const g = callGain(p, j);
    lossCall += Math.max(0, g) - c[j] * g;
  }
  return { depth, push: p, call: c, exploit: (lossPush + lossCall) / all };
}

function runWorkers(kind, items, shared) {
  const count = Math.max(1, Math.min(items.length, availableParallelism() - 2));
  return Promise.all(
    Array.from({ length: count }, (_, k) =>
      new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), {
          workerData: { kind, items: items.filter((_, i) => i % count === k), shared },
        });
        worker.once("message", resolve);
        worker.once("error", reject);
      }),
    ),
  ).then((parts) => parts.flat());
}

const toHex = (range) => {
  let bits = 0n;
  range.forEach((on, i) => { if (on) bits |= 1n << BigInt(i); });
  return bits.toString(16);
};
const percent = (range) => {
  let n = 0;
  range.forEach((on, i) => { if (on) n += combos(i).length; });
  return ((n / 1326) * 100).toFixed(1);
};

if (!isMainThread) {
  const { kind, items, shared } = workerData;
  parentPort.postMessage(
    kind === "equity"
      ? items.map(([i, j]) => ({ i, j, ...matchup(i, j) }))
      : items.map((depth) => solve(depth, shared.weight, shared.equity)),
  );
} else {
  const pairs = [];
  for (let i = 0; i < N; i++) for (let j = i; j < N; j++) pairs.push([i, j]);
  const weight = new Float64Array(N * N);
  const equity = new Float64Array(N * N);
  for (const m of await runWorkers("equity", pairs)) {
    weight[m.i * N + m.j] = weight[m.j * N + m.i] = m.weight;
    equity[m.i * N + m.j] = m.equity;
    equity[m.j * N + m.i] = 1 - m.equity;
  }
  const solved = (await runWorkers("solve", DEPTHS, { weight, equity })).sort((a, b) => a.depth - b.depth);
  for (const s of solved) {
    console.log(`${s.depth}BB push ${percent(s.push)}% call ${percent(s.call)}% exploitable by ${(s.exploit * 1000).toFixed(2)} mBB/hand`);
  }
  const rows = solved.map((s) => `  { depth: ${s.depth}, push: "${toHex(s.push)}", call: "${toHex(s.call)}" },`);
  writeFileSync(
    new URL("../src/pushfold-data.ts", import.meta.url),
    `// Generated by scripts/generate-pushfold.mjs. Do not edit by hand.
// Each range is a hex bit set over the 169 starting hands (see handIndex in pushfold.ts).
export const PUSH_FOLD = [
${rows.join("\n")}
];
`,
  );
}
