import { chipText } from "./cards";

/** Stacks after each hand as [player, CPU]; index 0 is the start of the match. */
export type StackHistory = [number, number][];

const W = 300;
const H = 136;
const PLOT = { left: 46, right: W - 10, top: 8, bottom: H - 22 };
/** Keep the first few hands from stretching across the whole width. */
const MIN_HANDS = 10;

const compact = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 2 });

const lastHand = (history: StackHistory) => Math.max(MIN_HANDS, history.length - 1);

const xOf = (history: StackHistory, hand: number) =>
  PLOT.left + ((PLOT.right - PLOT.left) * hand) / lastHand(history);

/** Hand nearest to a horizontal position given as a 0-1 fraction of the chart's width. */
export function handAt(history: StackHistory, fraction: number): number {
  const hand = Math.round(((fraction * W - PLOT.left) / (PLOT.right - PLOT.left)) * lastHand(history));
  return Math.min(history.length - 1, Math.max(0, hand));
}

const handLabel = (hand: number) => (hand === 0 ? "開始時" : `ハンド ${hand}`);

function changeText(history: StackHistory, hand: number): string {
  if (hand === 0) return "—";
  const change = history[hand]![0] - history[hand - 1]![0];
  return change > 0 ? `+${chipText(change)}` : change < 0 ? `−${chipText(-change)}` : "±0";
}

export function plotHtml(history: StackHistory, hover: number | null): string {
  const total = history[0]![0] + history[0]![1];
  const y = (chips: number) => PLOT.bottom - ((PLOT.bottom - PLOT.top) * chips) / total;
  const last = history.length - 1;
  const grid = [0, total / 2, total]
    .map(
      (v) => `<line class="grid" x1="${PLOT.left}" x2="${PLOT.right}" y1="${y(v)}" y2="${y(v)}" />
        <text x="${PLOT.left - 6}" y="${y(v) + 3.5}" text-anchor="end">${compact.format(v * Number(chipText(1)))}</text>`,
    )
    .join("");
  const mark = hover ?? last;
  const series = (["cpu", "hero"] as const)
    .map((name) => {
      const seat = name === "hero" ? 0 : 1;
      const points = history.map((s, i) => `${xOf(history, i).toFixed(1)},${y(s[seat]).toFixed(1)}`).join(" ");
      return `<polyline class="line ${name}" points="${points}" />
        <circle class="dot ${name}" cx="${xOf(history, mark)}" cy="${y(history[mark]![seat])}" r="4" />`;
    })
    .join("");
  const crosshair =
    hover === null
      ? ""
      : `<line class="crosshair" x1="${xOf(history, hover)}" x2="${xOf(history, hover)}" y1="${PLOT.top}" y2="${PLOT.bottom}" />`;
  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="ハンドごとのスタックの推移。${handLabel(last)}: あなた ${chipText(history[last]![0])}、CPU ${chipText(history[last]![1])}">
      ${grid}
      <text x="${PLOT.left}" y="${H - 5}">開始</text>
      <text x="${PLOT.right}" y="${H - 5}" text-anchor="end">ハンド ${lastHand(history)}</text>
      ${crosshair}${series}
    </svg>
    ${hover === null ? "" : tooltipHtml(history, hover)}`;
}

function tooltipHtml(history: StackHistory, hand: number): string {
  const fraction = xOf(history, hand) / W;
  const side = fraction > 0.5 ? `right: calc(${(1 - fraction) * 100}% + 10px)` : `left: calc(${fraction * 100}% + 10px)`;
  const [hero, cpu] = history[hand]!;
  return `
    <div class="chart-tip" style="${side}">
      <div>${handLabel(hand)}</div>
      <div><i class="key hero"></i><strong>${chipText(hero)}</strong> あなた</div>
      <div><i class="key cpu"></i><strong>${chipText(cpu)}</strong> CPU</div>
      ${hand > 0 ? `<div>あなたの増減 ${changeText(history, hand)}</div>` : ""}
    </div>`;
}

export function chartHtml(history: StackHistory, hover: number | null, tableOpen: boolean): string {
  const rows = history
    .map((s, i) => `<tr><th scope="row">${handLabel(i)}</th><td>${chipText(s[0])}</td><td>${chipText(s[1])}</td><td>${changeText(history, i)}</td></tr>`)
    .reverse()
    .join("");
  return `
    <section class="chart" aria-label="スタックの推移">
      <div class="chart-head">
        <h2>スタックの推移</h2>
        <div class="legend"><span><i class="key hero"></i>あなた</span><span><i class="key cpu"></i>CPU</span></div>
      </div>
      <div id="plot">${plotHtml(history, hover)}</div>
      <details id="chart-table" ${tableOpen ? "open" : ""}>
        <summary>数値で見る</summary>
        <div class="chart-rows">
          <table>
            <thead><tr><th scope="col">ハンド</th><th scope="col">あなた</th><th scope="col">CPU</th><th scope="col">増減</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </details>
    </section>`;
}
