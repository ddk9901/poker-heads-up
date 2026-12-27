import { adjustments, readsFrom, TENDENCY_KEYS, type Tendencies, type TendencyKey } from "./tendencies";

const LABELS: Record<TendencyKey, string> = {
  enter: "ハンドに参加",
  openRaise: "最初にレイズ",
  foldPreflop: "プリフロップでレイズに降りる",
  bet: "フロップ以降に自分からベット",
  foldPostflop: "フロップ以降でベットに降りる",
};

export function tendenciesHtml(t: Tendencies, adapt: boolean, saved: boolean, open: boolean): string {
  const rows = TENDENCY_KEYS.map((key) => {
    const { times, chances } = t[key];
    const rate = chances === 0 ? "—" : `${Math.round((times / chances) * 100)}%`;
    return `<tr><th scope="row">${LABELS[key]}</th><td>${rate}</td><td>${times} / ${chances}</td></tr>`;
  }).join("");
  const lines = adjustments(readsFrom(t));
  const status = !adapt
    ? "対策はオフです。記録は続けます。"
    : lines.length === 0
      ? "目立った傾向がまだないため、通常の打ち方です。"
      : `CPUの対策: ${lines.join("、")}`;
  const empty = TENDENCY_KEYS.every((key) => t[key].chances === 0);
  return `
    <details id="tendencies" class="tendencies" ${open ? "open" : ""}>
      <summary>あなたのプレイ傾向</summary>
      <table>
        <thead><tr><th scope="col">行動</th><th scope="col">割合</th><th scope="col">回数</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p>${status}</p>
      <div class="tendency-actions">
        <label><input type="checkbox" id="adapt" ${adapt ? "checked" : ""} /> CPUが傾向に合わせて対策する</label>
        <button type="button" id="clear-tendencies" ${empty ? "disabled" : ""}>記録を消す</button>
      </div>
      <p>${saved ? "このブラウザの中だけに保存されます。" : "このブラウザでは保存できないため、ページを閉じると消えます。"}</p>
    </details>`;
}
