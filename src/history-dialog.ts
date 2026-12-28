import { cardText, chipText, type Card } from "./cards";
import { STANDARD_STYLE, type CpuStrategy } from "./cpu-rules";
import { durationText, summarize, type HandRecord, type MatchRecord } from "./match-record";
import { clearMatches, importData, loadAll } from "./match-store";
import { exportText, ImportError, parseImport, sameStyle, type CpuSettings } from "./transfer";

const dateText = (ms: number) =>
  new Date(ms).toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** Imported files are not trusted to contain only what this page would have written. */
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const cardsText = (cards: Card[]) => cards.map(cardText).join(" ");

const changeText = (chips: number) => (chips > 0 ? `+${chipText(chips)}` : chips < 0 ? `−${chipText(-chips)}` : "±0");

function resultHtml(match: MatchRecord, liveId: string | null): string {
  if (match.result === "win") return `<span class="result-win">勝ち</span>`;
  if (match.result === "loss") return `<span class="result-loss">負け</span>`;
  return match.id === liveId ? "対戦中" : "中断";
}

/** What the player chose to export about the CPU, besides the history and tendencies. */
type ExportChoice = { decisions: boolean; strategy: boolean };

/** How the CPU plays, as far as this dialog reads and changes it. */
export type CpuControl = {
  strategy: () => CpuStrategy;
  settings: () => CpuSettings;
  apply: (settings: CpuSettings) => void;
};

function listHtml(
  matches: MatchRecord[],
  saved: boolean,
  liveId: string | null,
  message: string,
  choice: ExportChoice,
  standardCpu: boolean,
): string {
  const { wins, losses, winRate, averageMs } = summarize(matches);
  const totals =
    winRate === null || averageMs === null
      ? "決着した対戦はまだありません。"
      : `${wins}勝 ${losses}敗（勝率 ${Math.round(winRate * 100)}%）・平均対戦時間 ${durationText(averageMs)}`;
  const rows = matches
    .map(
      (m) => `<tr>
        <td>${dateText(m.startedAt)}</td><td>${resultHtml(m, liveId)}</td><td>${durationText(m.durationMs)}</td><td>${m.hands}</td>
        <td><button type="button" data-match="${m.id}" aria-label="${dateText(m.startedAt)} の対戦のハンド履歴を見る">見る</button></td>
      </tr>`,
    )
    .join("");
  return `
    <header><h2>対戦履歴</h2><button type="button" data-close>閉じる</button></header>
    <p>${totals}</p>
    ${message ? `<p class="history-message" role="status">${message}</p>` : ""}
    ${
      matches.length
        ? `<div class="history-scroll"><table>
            <thead><tr><th scope="col">開始日時</th><th scope="col">勝敗</th><th scope="col">対戦時間</th><th scope="col">ハンド数</th><th scope="col">詳細</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : `<p>まだ記録がありません。1ハンド終わるごとに記録されます。</p>`
    }
    <fieldset class="export-choice">
      <legend>書き出す内容（対戦履歴とプレイ傾向は常に含みます）</legend>
      <label><input type="checkbox" data-choice="decisions" ${choice.decisions ? "checked" : ""} /> CPUの1手ごとの判断（非公開だった手札も含む）</label>
      <label><input type="checkbox" data-choice="strategy" ${choice.strategy ? "checked" : ""} /> CPUの打ち方のルールと現在の対策（読み込むと、CPUがこのとおりに行動します）</label>
    </fieldset>
    <div class="cpu-style">
      <span>現在のCPUの打ち方: ${standardCpu ? "標準" : "読み込んだ打ち方"}</span>
      ${standardCpu ? "" : `<button type="button" data-standard ${liveId ? "disabled" : ""}>標準に戻す</button>`}
    </div>
    <footer>
      <small>${saved ? "このブラウザの中だけに保存されます。" : "このブラウザでは保存できないため、ページを閉じると消えます。"}${liveId ? " 対戦中は、読み込み、消去、CPUの打ち方の変更ができません。" : ""}</small>
      <div class="history-actions">
        <button type="button" data-export>書き出す</button>
        <button type="button" data-import ${liveId ? "disabled" : ""}>読み込む</button>
        <button type="button" data-clear ${matches.length && !liveId ? "" : "disabled"}>履歴をすべて消す</button>
      </div>
      <input type="file" accept=".json,application/json" aria-label="読み込むファイル" hidden />
    </footer>`;
}

function handHtml(hand: HandRecord): string {
  const winner = hand.winner === "split" ? "引き分け" : hand.winner === 0 ? "あなたが獲得" : "CPUが獲得";
  return `
    <details>
      <summary><span>ハンド ${hand.number}</span><span>${cardsText(hand.hero)}</span><span>${winner}</span><span>${changeText(hand.change)}</span></summary>
      <dl>
        <dt>あなた</dt><dd>${cardsText(hand.hero)}</dd>
        <dt>CPU</dt><dd>${hand.cpu ? cardsText(hand.cpu) : "非公開"}</dd>
        <dt>ボード</dt><dd>${hand.board.length ? cardsText(hand.board) : "なし"}</dd>
        <dt>終了後</dt><dd>あなた ${chipText(hand.stacks[0])} / CPU ${chipText(hand.stacks[1])}</dd>
      </dl>
      <ol>${hand.lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ol>
    </details>`;
}

function matchHtml(match: MatchRecord, hands: HandRecord[], liveId: string | null): string {
  const newestFirst = [...hands].sort((a, b) => b.number - a.number);
  return `
    <header><h2>ハンド履歴</h2><button type="button" data-back>一覧に戻る</button><button type="button" data-close>閉じる</button></header>
    <p>${dateText(match.startedAt)}・${resultHtml(match, liveId)}・${durationText(match.durationMs)}・${match.hands}ハンド<br />
      初期スタック ${match.startBb}BB・ブラインドアップ ${match.levelMinutes ? `${match.levelMinutes}分ごと` : "なし"}</p>
    <div class="history-scroll history-hands">${newestFirst.map(handHtml).join("")}</div>`;
}

export type HistoryDialog = { open: () => void; isOpen: () => boolean };

function download(name: string, content: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Export a file and say what is in it. */
async function exportFile(choice: ExportChoice, strategy: () => CpuStrategy): Promise<string> {
  const { matches, hands, baselines } = await loadAll();
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  const cpu = { decisions: choice.decisions, strategy: choice.strategy ? strategy() : null };
  download(`poker-history-${day}.json`, exportText({ matches, hands, baselines }, cpu, now));
  const explained = hands.filter((h) => h.thinking).length;
  const missing = choice.decisions && explained < hands.length;
  return `書き出しました。${missing ? `CPUの判断が入っているのは、${hands.length}ハンド中${explained}ハンドです。残りは判断の記録がありません。` : ""}`;
}

/** Make the CPU play as in the file and say what changed. */
function applyCpu(incoming: CpuSettings | null, cpu: CpuControl): string {
  if (!incoming) return "CPUの打ち方はファイルに入っていないため、変わりません。";
  const now = cpu.settings();
  if (now.adapt === incoming.adapt && sameStyle(now.style, incoming.style)) return "CPUの打ち方は、すでにファイルと同じです。";
  cpu.apply(incoming);
  return `CPUの打ち方をファイルの内容に変更しました（傾向への対策は${incoming.adapt ? "オン" : "オフ"}）。`;
}

/** Import a file and say what happened. */
async function importFile(file: File, cpu: CpuControl): Promise<string> {
  try {
    const incoming = parseImport(await file.text());
    const added = await importData(incoming);
    const nothingNew = added.hands.length + added.matches.length + Object.keys(added.baselines).length === 0;
    const matches = new Set(added.hands.map((h) => h.matchId)).size;
    const records = nothingNew
      ? "このファイルの記録は、すべて読み込み済みです。"
      : `${matches}対戦・${added.hands.length}ハンドを追加し、プレイ傾向を計算し直しました。`;
    return records + applyCpu(incoming.cpu, cpu);
  } catch (error) {
    const reason = error instanceof ImportError ? error.message : "保存できませんでした。空き容量を確認してください。";
    return `読み込めませんでした。${reason}`;
  }
}

/** Lives outside the game's root, whose content is replaced on every render. */
export function createHistoryDialog(
  liveMatchId: () => string | null,
  onChange: () => Promise<void>,
  cpu: CpuControl,
): HistoryDialog {
  const choice: ExportChoice = { decisions: true, strategy: true };
  const dialog = document.createElement("dialog");
  dialog.className = "history";
  dialog.setAttribute("aria-label", "対戦履歴");
  document.body.append(dialog);

  const showList = async (message = "") => {
    const { matches, hands, saved } = await loadAll();
    dialog.innerHTML = listHtml(matches, saved, liveMatchId(), message, choice, sameStyle(cpu.settings().style, STANDARD_STYLE));
    for (const button of dialog.querySelectorAll<HTMLButtonElement>("[data-match]")) {
      const match = matches.find((m) => m.id === button.dataset.match);
      if (match) button.addEventListener("click", () => showMatch(match, hands.filter((h) => h.matchId === match.id)));
    }
    dialog.querySelector("[data-clear]")?.addEventListener("click", async () => {
      if (!window.confirm("対戦履歴と、そこから計算したプレイ傾向をすべて消しますか？元に戻せません。")) return;
      await clearMatches().catch(() => undefined);
      await onChange();
      await showList();
    });
    dialog.querySelector("[data-export]")?.addEventListener("click", async () => {
      await showList(await exportFile(choice, cpu.strategy));
      dialog.querySelector<HTMLElement>("[data-export]")?.focus();
    });
    dialog.querySelector("[data-standard]")?.addEventListener("click", async () => {
      cpu.apply({ ...cpu.settings(), style: STANDARD_STYLE });
      await showList("CPUの打ち方を標準に戻しました。");
    });
    for (const box of dialog.querySelectorAll<HTMLInputElement>("[data-choice]")) {
      box.addEventListener("change", () => (choice[box.dataset.choice as keyof ExportChoice] = box.checked));
    }
    const input = dialog.querySelector<HTMLInputElement>("input[type=file]");
    dialog.querySelector("[data-import]")?.addEventListener("click", () => input?.click());
    input?.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      const message = await importFile(file, cpu);
      await onChange();
      await showList(message);
    });
    dialog.querySelector("[data-close]")?.addEventListener("click", () => dialog.close());
  };

  const showMatch = (match: MatchRecord, hands: HandRecord[]) => {
    dialog.innerHTML = matchHtml(match, hands, liveMatchId());
    dialog.querySelector("[data-back]")?.addEventListener("click", () => void showList());
    dialog.querySelector("[data-close]")?.addEventListener("click", () => dialog.close());
    dialog.querySelector<HTMLElement>("[data-back]")?.focus();
  };

  return {
    open: () => {
      void showList().then(() => {
        if (!dialog.open) dialog.showModal();
      });
    },
    isOpen: () => dialog.open,
  };
}
