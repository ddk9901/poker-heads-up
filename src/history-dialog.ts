import { cardText, chipText, type Card } from "./cards";
import { durationText, summarize, type HandRecord, type MatchRecord } from "./match-record";
import { clearMatches, loadHands, loadMatches } from "./match-store";

const dateText = (ms: number) =>
  new Date(ms).toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const cardsText = (cards: Card[]) => cards.map(cardText).join(" ");

const changeText = (chips: number) => (chips > 0 ? `+${chipText(chips)}` : chips < 0 ? `−${chipText(-chips)}` : "±0");

function resultHtml(match: MatchRecord, liveId: string | null): string {
  if (match.result === "win") return `<span class="result-win">勝ち</span>`;
  if (match.result === "loss") return `<span class="result-loss">負け</span>`;
  return match.id === liveId ? "対戦中" : "中断";
}

function listHtml(matches: MatchRecord[], saved: boolean, liveId: string | null): string {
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
    ${
      matches.length
        ? `<div class="history-scroll"><table>
            <thead><tr><th scope="col">開始日時</th><th scope="col">勝敗</th><th scope="col">対戦時間</th><th scope="col">ハンド数</th><th scope="col">詳細</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>`
        : `<p>まだ記録がありません。1ハンド終わるごとに記録されます。</p>`
    }
    <footer>
      <small>${saved ? "このブラウザの中だけに保存されます。" : "このブラウザでは保存できないため、ページを閉じると消えます。"}${liveId ? " 対戦中は消せません。" : ""}</small>
      <button type="button" data-clear ${matches.length && !liveId ? "" : "disabled"}>履歴をすべて消す</button>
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
      <ol>${hand.lines.map((line) => `<li>${line}</li>`).join("")}</ol>
    </details>`;
}

function matchHtml(match: MatchRecord, hands: HandRecord[], liveId: string | null): string {
  return `
    <header><h2>ハンド履歴</h2><button type="button" data-back>一覧に戻る</button><button type="button" data-close>閉じる</button></header>
    <p>${dateText(match.startedAt)}・${resultHtml(match, liveId)}・${durationText(match.durationMs)}・${match.hands}ハンド<br />
      初期スタック ${match.startBb}BB・ブラインドアップ ${match.levelMinutes ? `${match.levelMinutes}分ごと` : "なし"}</p>
    <div class="history-scroll history-hands">${hands.map(handHtml).join("")}</div>`;
}

export type HistoryDialog = { open: () => void; isOpen: () => boolean };

/** Lives outside the game's root, whose content is replaced on every render. */
export function createHistoryDialog(liveMatchId: () => string | null): HistoryDialog {
  const dialog = document.createElement("dialog");
  dialog.className = "history";
  dialog.setAttribute("aria-label", "対戦履歴");
  document.body.append(dialog);

  const showList = async () => {
    const { matches, saved } = await loadMatches();
    dialog.innerHTML = listHtml(matches, saved, liveMatchId());
    for (const button of dialog.querySelectorAll<HTMLButtonElement>("[data-match]")) {
      const match = matches.find((m) => m.id === button.dataset.match);
      if (match) button.addEventListener("click", () => void showMatch(match));
    }
    dialog.querySelector("[data-clear]")?.addEventListener("click", async () => {
      if (!window.confirm("対戦履歴をすべて消しますか？元に戻せません。")) return;
      await clearMatches().catch(() => undefined);
      await showList();
    });
    dialog.querySelector("[data-close]")?.addEventListener("click", () => dialog.close());
  };

  const showMatch = async (match: MatchRecord) => {
    const hands = await loadHands(match.id);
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
