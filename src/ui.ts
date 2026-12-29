import { betScale, fractionTo, fromPosition, SCALE_MAX, toPosition } from "./bet-scale";
import { DEFAULT_LEVEL_MINUTES, LEVELS, levelAt } from "./blinds";
import { amountText, bbText, cardText, chipText, suitName, type Card } from "./cards";
import { chartHtml, handAt, plotHtml } from "./chart";
import { cpuDecision } from "./cpu";
import { cpuStrategy, STANDARD_STYLE } from "./cpu-rules";
import { rankBest } from "./eval";
import { Game, type PlayerAction, type SeatIndex } from "./game";
import { createHistoryDialog } from "./history-dialog";
import { matchResult, newId, recordHand, recordThought, type Thought } from "./match-record";
import { clearTendencies, loadTendencies, saveHand } from "./match-store";
import { loadAdapt, loadStyle, saveAdapt, saveStyle } from "./profile";
import { observeHand } from "./replay";
import { addTendencies, emptyTendencies, NO_READS, observe, readsFrom } from "./tendencies";
import { tendenciesHtml } from "./tendencies-panel";

const STREET: Record<string, string> = {
  preflop: "プリフロップ",
  flop: "フロップ",
  turn: "ターン",
  river: "リバー",
};

/** Pause before the CPU acts, so that its action can be followed. */
const CPU_THINK_MS = 1000;
const DEALER_MOVE_MS = 650;
const BET_PUSH_MS = 450;
/** The player checks, or folds when facing a bet, once this much time passes without an action. */
const TURN_LIMIT_MS = 30_000;
const TURN_WARN_MS = 10_000;
/** A finished hand's result is held, then faded out; the next hand is dealt once it is gone. */
const FOLD_HOLD_MS = 1200;
const SHOWDOWN_HOLD_MS = 3200;
const RESULT_FADE_MS = 800;
const AFTER_FADE_MS = 150;
const DEFAULT_STACK_BB = 200;
const LEVEL_MINUTE_CHOICES = [1, 2, 3, 5, 0];

export function mount(root: Element): void {
  const game = new Game();
  let stackBb = DEFAULT_STACK_BB;
  let levelMinutes = DEFAULT_LEVEL_MINUTES;
  /** Play time of this match; drives the blind level. Stops while the tab is hidden or the history is open. */
  let elapsedMs = 0;
  game.startMatch(stackBb);
  /** Hand pointed at in the stack chart. */
  let chartHover: number | null = null;
  let chartTableOpen = false;
  /** Identity of the current match in the history. */
  let match = { id: "", startedAt: 0 };
  let recordedHand = 0;
  /** The CPU's decisions in the hand being played. */
  let thoughts: Thought[] = [];
  /** From finished hands, and from the hand being played. */
  let tendencies = emptyTendencies();
  let handTendencies = emptyTendencies();
  const allTendencies = () => addTendencies(tendencies, handTendencies);
  let adapt = true;
  /** How the CPU plays: the standard way, or as in an imported file. */
  let style = STANDARD_STYLE;
  let tendenciesOpen = false;
  /** False once the browser refuses to store the record; play continues from memory. */
  let profileSaved = true;
  const persist = (work: Promise<void>) => {
    work.catch(() => {
      profileSaved = false;
      render();
    });
  };
  let busy = false;
  /** Time spent on the player's current decision. Stops together with the blind clock. */
  let turnMs = 0;
  let thinking = false;
  let sliderValue = 4;
  /** Bumped whenever a match starts or is abandoned so async work from an abandoned match can stop itself. */
  let matchId = 0;
  /** When the dealer button last changed sides (performance.now), or null if it should not animate. */
  let dealerMovedAt: number | null = null;
  /** The latest bet or raise, and when it was made (performance.now). */
  let betPushed: { seat: SeatIndex; at: number } | null = null;

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const heroToAct = () => !busy && game.phase === "betting" && game.toAct === 0;

  const matchLive = () => game.phase === "betting" || game.phase === "between" || game.phase === "hand_over";

  const history = createHistoryDialog(
    () => (matchLive() ? match.id : null),
    async () => {
      tendencies = await loadTendencies();
      render();
    },
    {
      strategy: () => cpuStrategy(allTendencies(), adapt, style),
      settings: () => ({ style, adapt }),
      apply: (settings) => {
        ({ style, adapt } = settings);
        persist(Promise.all([saveStyle(style), saveAdapt(adapt)]).then(() => undefined));
        render();
      },
    },
  );

  const render = () => {
    const legal = heroToAct() ? game.legal(0) : null;
    if (legal?.minTo != null) {
      if (sliderValue < legal.minTo || sliderValue > (legal.maxTo ?? legal.minTo)) sliderValue = legal.minTo;
    }
    const locked = matchLive() ? "disabled" : "";
    const tableScroll = document.querySelector(".chart-rows")?.scrollTop ?? 0;
    root.innerHTML = `
      <div class="app">
        <header>
          <div>
            <h1>No-Limit Hold'em · Heads-Up</h1>
          </div>
          <form class="setup" id="setup">
            <label>初期スタック
              <span class="with-unit">
                <input id="stack" type="number" min="1" max="100000" step="1" value="${stackBb}" ${locked} />
                BB
              </span>
            </label>
            <label>ブラインドアップ
              <select id="level-minutes" ${locked}>
                ${LEVEL_MINUTE_CHOICES.map((m) => `<option value="${m}" ${m === levelMinutes ? "selected" : ""}>${m ? `${m}分ごと` : "なし"}</option>`).join("")}
              </select>
            </label>
            <button type="submit" class="primary" ${locked}>
              ${game.phase === "match_over" ? "新しい対戦" : "対戦開始"}
            </button>
            <button type="button" id="resign" ${matchLive() ? "" : "disabled"}>最初から</button>
            <button type="button" id="open-history">対戦履歴</button>
          </form>
        </header>
        <main>
          <div class="blinds">
            <span>ブラインド <strong>${blindText(game.level)}</strong></span>
            <span id="next-blind">${nextBlindText()}</span>
          </div>
          <section class="felt" aria-label="ポーカーテーブル">
            ${seatHtml(game, 1, thinking)}
            <div class="center">
              <div class="pot">
                <span>ポット</span>
                <strong>${chipText(game.potShown())}</strong>
                <small>${bbText(game.potShown(), game.bb)}</small>
              </div>
              <div class="board">${boardHtml(game)}</div>
              <p class="street">${streetLabel(game)}</p>
            </div>
            ${seatHtml(game, 0, false)}
            ${bannerHtml(game)}
          </section>
          <section class="dock">
            <div class="turn-clock" id="turn-clock" role="timer" ${legal ? "" : "hidden"}><span></span><i><b></b></i></div>
            ${controlsHtml(game, legal, sliderValue)}
            <p class="hint">${hint(game, legal)}</p>
          </section>
        </main>
        <aside>
          <div class="rules">
            <p>ブラインドは ${blindText(0)} から始まり、時間が来ると次のハンドから上がります。ヘッズアップではボタンが SB で、プリフロップはボタンから行動します。</p>
            <p>先にスタックが 0 になった方が負けです。チップの合計は ${chipText(game.startChips * 2)}。</p>
          </div>
          ${chartHtml(game.history, chartHover, chartTableOpen)}
          ${tendenciesHtml(allTendencies(), adapt, profileSaved, tendenciesOpen)}
          <div class="log-head">
            <h2>アクション</h2>
          </div>
          <ol id="log">${game.log.map((line) => `<li>${line}</li>`).join("")}</ol>
        </aside>
      </div>
    `;
    bind();
    updateTurnClock();
    animateDealer();
    animateBet();
    const rows = document.querySelector(".chart-rows");
    if (rows) rows.scrollTop = tableScroll;
    const log = document.querySelector("#log");
    if (log) log.scrollTop = log.scrollHeight;
  };

  const updateTurnClock = () => {
    const clock = document.querySelector("#turn-clock");
    const label = clock?.querySelector("span");
    const bar = clock?.querySelector("b");
    if (!clock || !label || !bar) return;
    const left = Math.max(0, TURN_LIMIT_MS - turnMs);
    clock.classList.toggle("urgent", left <= TURN_WARN_MS);
    label.textContent = `残り ${Math.ceil(left / 1000)}秒`;
    bar.style.width = `${(left / TURN_LIMIT_MS) * 100}%`;
  };

  const nextBlindText = (): string => {
    if (levelMinutes === 0) return "固定";
    if (!matchLive()) return `${levelMinutes}分ごとに上昇`;
    const due = levelAt(elapsedMs, levelMinutes);
    if (due > game.level) return `次のハンドから ${blindText(due)}`;
    if (game.level === LEVELS.length - 1) return "最終レベル";
    const seconds = Math.ceil(((game.level + 1) * levelMinutes * 60_000 - elapsedMs) / 1000);
    return `次 ${blindText(game.level + 1)} まで ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };

  /** Slide the dealer button over from the other seat. Renders replace the DOM, so resume mid-way if needed. */
  const animateDealer = () => {
    if (dealerMovedAt === null) return;
    const elapsed = performance.now() - dealerMovedAt;
    const dealer = document.querySelector(".dealer");
    const from = document.querySelector(".dealer-slot:empty");
    if (!dealer || !from || elapsed >= DEALER_MOVE_MS) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a = from.getBoundingClientRect();
    const b = dealer.getBoundingClientRect();
    const animation = dealer.animate(
      [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: "none" }],
      { duration: DEALER_MOVE_MS, easing: "ease-in-out" },
    );
    animation.currentTime = elapsed;
  };

  /** Push the chip from the bettor's stack to in front of the seat. Resumes mid-way like the dealer button. */
  const animateBet = () => {
    if (betPushed === null) return;
    const elapsed = performance.now() - betPushed.at;
    const seat = document.querySelector(betPushed.seat === 0 ? ".seat.hero" : ".seat.cpu");
    const chip = seat?.querySelector(".bet-chip");
    const from = seat?.querySelector(".stack");
    if (!chip || !from || elapsed >= BET_PUSH_MS) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const a = from.getBoundingClientRect();
    const b = chip.getBoundingClientRect();
    const dx = a.left + a.width / 2 - (b.left + b.width / 2);
    const dy = a.top + a.height / 2 - (b.top + b.height / 2);
    const animation = chip.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(0.6)`, opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { transform: "none", opacity: 1 },
      ],
      { duration: BET_PUSH_MS, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" },
    );
    animation.currentTime = elapsed;
  };

  const setRaise = (to: number) => {
    sliderValue = to;
    const slider = document.querySelector<HTMLInputElement>("#slider");
    const { minTo, maxTo } = game.legal(0);
    if (slider && minTo != null && maxTo != null) {
      slider.value = String(toPosition(betScale(game, minTo, maxTo), to));
      slider.setAttribute("aria-valuetext", amountText(to, game.bb));
    }
    const label = document.querySelector("#aggressive");
    if (label) label.textContent = raiseLabel(game, to);
  };

  const bind = () => {
    document.querySelector("#setup")?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (busy || (game.phase !== "idle" && game.phase !== "match_over")) return;
      stackBb = readStack();
      startMatch();
    });
    document.querySelector("#stack")?.addEventListener("input", (event) => {
      const value = Number((event.target as HTMLInputElement).value);
      if (Number.isInteger(value) && value >= 1) stackBb = value;
    });
    document.querySelector("#level-minutes")?.addEventListener("change", (event) => {
      levelMinutes = Number((event.target as HTMLSelectElement).value);
      render();
      document.querySelector<HTMLElement>("#level-minutes")?.focus();
    });
    document.querySelector("#open-history")?.addEventListener("click", history.open);
    document.querySelector("#adapt")?.addEventListener("change", (event) => {
      adapt = (event.target as HTMLInputElement).checked;
      persist(saveAdapt(adapt));
      render();
      document.querySelector<HTMLElement>("#adapt")?.focus();
    });
    document.querySelector("#clear-tendencies")?.addEventListener("click", () => {
      if (!window.confirm("これまでのプレイ傾向の記録をすべて消しますか？元に戻せません。対戦履歴は残ります。")) return;
      tendencies = emptyTendencies();
      handTendencies = emptyTendencies();
      persist(clearTendencies());
      render();
    });
    document.querySelector("#resign")?.addEventListener("click", () => {
      if (!matchLive()) return;
      if (!window.confirm("この対戦をやめて、開始前の画面に戻りますか？")) return;
      resetMatch();
      render();
      document.querySelector<HTMLElement>("#setup .primary")?.focus();
    });
    document.querySelector("#fold")?.addEventListener("click", () => {
      void act({ kind: "fold" });
    });
    document.querySelector("#passive")?.addEventListener("click", () => {
      const legal = game.legal(0);
      void act(legal.check ? { kind: "check" } : { kind: "call" });
    });
    document.querySelector("#aggressive")?.addEventListener("click", () => {
      void act({ kind: "raiseTo", to: sliderValue });
    });
    document.querySelector("#slider")?.addEventListener("input", (event) => {
      const legal = game.legal(0);
      if (legal.minTo == null || legal.maxTo == null) return;
      setRaise(fromPosition(betScale(game, legal.minTo, legal.maxTo), Number((event.target as HTMLInputElement).value)));
    });
    for (const button of document.querySelectorAll<HTMLButtonElement>("[data-size]")) {
      button.addEventListener("click", (event) => {
        // After a mouse click, release focus so Enter bets instead of re-pressing the preset.
        if (event.detail > 0) button.blur();
        const legal = game.legal(0);
        if (legal.minTo == null || legal.maxTo == null) return;
        setRaise(presetTo(game, button.dataset.size ?? "", legal.minTo, legal.maxTo));
      });
    }
  };

  const act = async (action: PlayerAction) => {
    if (!heroToAct()) return;
    const seen = observe(game, action);
    game.act(0, action);
    if (action.kind === "raiseTo") betPushed = { seat: 0, at: performance.now() };
    handTendencies = addTendencies(handTendencies, seen);
    await advance();
  };

  const dealHand = () => {
    thoughts = [];
    game.startHand(undefined, levelAt(elapsedMs, levelMinutes));
    dealerMovedAt = game.handNumber > 1 ? performance.now() : null;
  };

  /** Back to the state before a match. Bumping matchId stops any CPU turn or deal still pending. */
  const resetMatch = () => {
    matchId += 1;
    busy = false;
    thinking = false;
    elapsedMs = 0;
    turnMs = 0;
    recordedHand = 0;
    handTendencies = emptyTendencies();
    chartHover = null;
    dealerMovedAt = null;
    betPushed = null;
    game.startMatch(stackBb);
  };

  const startMatch = () => {
    resetMatch();
    match = { id: newId(), startedAt: Date.now() };
    dealHand();
    void advance();
  };

  /** Run CPU turns and deals until the player must act, unless the match is abandoned meanwhile. */
  const advance = async () => {
    const id = matchId;
    busy = true;
    try {
      await runAuto(id);
    } finally {
      if (id === matchId) {
        busy = false;
        turnMs = 0;
        sliderValue = 0; // render() raises this to the minimum
        thinking = false;
        render();
      }
    }
  };

  const recordFinishedHand = () => {
    if ((game.phase !== "hand_over" && game.phase !== "match_over") || recordedHand === game.handNumber) return;
    recordedHand = game.handNumber;
    const summary = {
      ...match,
      durationMs: Math.round(elapsedMs),
      startBb: stackBb,
      levelMinutes,
      hands: game.handNumber,
      result: matchResult(game),
    };
    const hand = recordHand(game, match.id, thoughts);
    tendencies = addTendencies(tendencies, observeHand(hand) ?? emptyTendencies());
    handTendencies = emptyTendencies();
    persist(saveHand(summary, hand));
  };

  const runAuto = async (id: number) => {
    let guard = 0;
    while (guard++ < 30) {
      recordFinishedHand();
      if (game.phase === "betting" && game.toAct === 1) {
        thinking = true;
        render();
        await sleep(CPU_THINK_MS);
        if (id !== matchId) return;
        const decision = cpuDecision(game, adapt ? readsFrom(allTendencies()) : NO_READS, style);
        const { action } = decision;
        thoughts.push(recordThought(game, decision));
        game.act(1, action);
        if (action.kind === "raiseTo") betPushed = { seat: 1, at: performance.now() };
        thinking = false;
        continue;
      }
      if (game.phase === "between") {
        render();
        await sleep(420);
        if (id !== matchId) return;
        game.dealNext();
        continue;
      }
      if (game.phase === "hand_over") {
        render();
        await sleep(resultHoldMs(game) + RESULT_FADE_MS + AFTER_FADE_MS);
        if (id !== matchId) return;
        dealHand();
        guard = 0;
        continue;
      }
      break;
    }
  };

  // Listen on the document: renders replace the chart, so its own leave events are not reliable.
  const trackChart = (event: PointerEvent) => {
    const svg = event.target instanceof Element ? event.target.closest("#plot svg") : null;
    let hover: number | null = null;
    if (svg) {
      const box = svg.getBoundingClientRect();
      hover = handAt(game.history, (event.clientX - box.left) / box.width);
    }
    if (hover === chartHover) return;
    chartHover = hover;
    const plot = document.querySelector("#plot");
    if (plot) plot.innerHTML = plotHtml(game.history, chartHover);
  };
  document.addEventListener("pointermove", trackChart);
  document.addEventListener("pointerdown", trackChart);
  root.addEventListener(
    "toggle",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLDetailsElement) || !target.isConnected) return;
      if (target.id === "chart-table") chartTableOpen = target.open;
      if (target.id === "tendencies") tendenciesOpen = target.open;
    },
    true,
  );

  document.addEventListener("keydown", (event) => {
    if (history.isOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target instanceof HTMLInputElement && !["range", "checkbox"].includes(event.target.type)) return;
    if (!heroToAct()) return;
    let key = event.key.toLowerCase();
    // On the focused slider, up and down do the same as right and left.
    if (event.target instanceof HTMLInputElement && event.target.type === "range") {
      if (key === "arrowup") key = "arrowright";
      if (key === "arrowdown") key = "arrowleft";
    }
    if (key === "f") {
      event.preventDefault();
      if (game.legal(0).fold) void act({ kind: "fold" });
    } else if (key === "c" || key === "k") {
      event.preventDefault();
      const legal = game.legal(0);
      if (legal.check || legal.call > 0) void act(legal.check ? { kind: "check" } : { kind: "call" });
    } else if (key === "arrowleft" || key === "arrowright") {
      const legal = game.legal(0);
      if (legal.minTo == null || legal.maxTo == null) return;
      event.preventDefault();
      const to = sliderValue + (key === "arrowleft" ? -game.sb : game.sb);
      setRaise(Math.min(legal.maxTo, Math.max(legal.minTo, to)));
    } else if (key === "enter") {
      // Let a focused button handle Enter itself.
      if (event.target instanceof HTMLButtonElement) return;
      const legal = game.legal(0);
      if (legal.minTo == null) return;
      event.preventDefault();
      void act({ kind: "raiseTo", to: sliderValue });
    }
  });

  let lastTick = performance.now();
  setInterval(() => {
    const now = performance.now();
    // Cap the step so time spent asleep or in a throttled background tab is not counted.
    const step = document.hidden || history.isOpen() ? 0 : Math.min(1000, now - lastTick);
    lastTick = now;
    if (matchLive()) elapsedMs += step;
    if (heroToAct()) {
      turnMs += step;
      updateTurnClock();
      if (turnMs >= TURN_LIMIT_MS) {
        game.note("あなた: 時間切れ");
        void act({ kind: game.legal(0).check ? "check" : "fold" });
      }
    }
    const next = document.querySelector("#next-blind");
    const text = nextBlindText();
    if (next && next.textContent !== text) next.textContent = text;
  }, 250);

  render();
  Promise.all([loadAdapt(), loadStyle(), loadTendencies()]).then(
    ([savedAdapt, savedStyle, savedTendencies]) => {
      // Anything played while loading is already counted in memory.
      tendencies = addTendencies(savedTendencies, tendencies);
      adapt = savedAdapt;
      style = savedStyle;
      render();
    },
    () => {
      profileSaved = false;
      render();
    },
  );
}

function blindText(level: number): string {
  const sb = LEVELS[level]!;
  return `${chipText(sb)} / ${chipText(sb * 2)}`;
}

function readStack(): number {
  const input = document.querySelector("#stack") as HTMLInputElement | null;
  const value = Number(input?.value ?? DEFAULT_STACK_BB);
  if (!Number.isInteger(value) || value < 1) return DEFAULT_STACK_BB;
  return Math.min(100000, value);
}

function streetLabel(game: Game): string {
  if (game.phase === "idle") return "対戦開始でハンドが始まります";
  if (game.phase === "match_over") return "対戦終了";
  if (game.phase === "hand_over") return game.revealCpu ? "ショーダウン" : "ハンド終了";
  if (game.phase === "between") return "次のカード";
  return STREET[game.street] ?? "";
}

function hint(game: Game, legal: ReturnType<Game["legal"]> | null): string {
  if (game.phase === "idle") return "初期スタックを決めて対戦を始めてください。F フォールド、C チェック / コール、←→ で 0.5BB ずつ調整、Enter でベット。";
  if (game.phase === "hand_over") return "まもなく次のハンドが始まります。";
  if (game.phase === "match_over") return game.seats[0].stack > 0 ? "CPUのスタックが0になりました。" : "あなたのスタックが0になりました。";
  if (game.phase === "between" || (game.phase === "betting" && game.toAct === 1)) return "CPUが考えています。";
  if (!legal) return "";
  if (legal.call > 0) {
    const pct = (legal.call / (game.potShown() + legal.call)) * 100;
    return `コール ${amountText(legal.call, game.bb)}。必要勝率 ${pct.toFixed(0)}%。`;
  }
  return game.button === 0 ? "あなたはボタン（SB）です。" : "あなたは BB です。フロップ以降はあなたが先に行動します。";
}

function resultHoldMs(game: Game): number {
  return game.revealCpu ? SHOWDOWN_HOLD_MS : FOLD_HOLD_MS;
}

function bannerHtml(game: Game): string {
  if (game.phase === "hand_over") {
    const title =
      game.winner === "split" ? "引き分け（それぞれ獲得）" : game.winner === 0 ? "あなたが獲得" : "CPUが獲得";
    const tone = game.winner === 0 ? "good" : game.winner === 1 ? "bad" : "";
    return `
      <div class="banner result ${tone}" style="animation: result-fade ${RESULT_FADE_MS}ms ease-in ${resultHoldMs(game)}ms forwards">
        <span>${title}</span>
        <strong>+${amountText(game.potWon, game.bb)}</strong>
      </div>`;
  }
  if (game.phase === "match_over") {
    const won = game.seats[0].stack > 0;
    return `<div class="banner ${won ? "good" : "bad"}"><strong>${won ? "あなたの勝ち" : "CPUの勝ち"}</strong><span>スタックが 0 になりました</span></div>`;
  }
  return "";
}

function seatHtml(game: Game, index: SeatIndex, thinking: boolean): string {
  const seat = game.seats[index];
  const you = index === 0;
  const folded = seat.folded;
  const won = game.winner === index;
  const holes = holeHtml(game, index);
  const made = madeHand(game, index);
  return `
    <div class="seat ${you ? "hero" : "cpu"} ${won ? "won" : ""} ${folded ? "folded" : ""} ${thinking && !you ? "thinking" : ""}">
      <div class="holes">${holes}</div>
      <div class="action">
        ${betChipHtml(game, index)}
        ${seat.lastAction ? `<div class="action-tag ${/\d/.test(seat.lastAction) ? "sized" : ""}">${seat.lastAction}</div>` : ""}
      </div>
      <div class="dealer-slot">${game.phase !== "idle" && game.button === index ? `<div class="dealer" role="img" aria-label="ディーラーボタン">D</div>` : ""}</div>
      <div class="meta">
        <div class="who">
          <strong>${you ? "あなた" : "CPU"}</strong>
          <span>${game.button === index ? "BTN / SB" : "BB"}</span>
          ${seat.allIn ? `<em>オールイン</em>` : ""}
        </div>
        <div class="stack">${chipText(seat.stack)} <small>${bbText(seat.stack, game.bb)}</small></div>
        ${made ? `<div class="made">${made}</div>` : ""}
      </div>
    </div>
  `;
}

/** A chip showing the total bet, while the seat's latest action this street is a bet or raise. */
function betChipHtml(game: Game, index: SeatIndex): string {
  // lastAction is cleared on each new street, handActions only on each new hand.
  if (!game.seats[index].lastAction) return "";
  const last = game.handActions.filter((action) => action.seat === index).pop();
  if (last?.kind !== "raiseTo") return "";
  return `<div class="bet-chip" aria-hidden="true"><span>${chipText(last.to)}</span></div>`;
}

function holeHtml(game: Game, index: SeatIndex): string {
  const seat = game.seats[index];
  if (seat.hole.length === 0) return `<div class="card ghost"></div><div class="card ghost"></div>`;
  const hidden = index === 1 && !game.revealCpu;
  if (hidden) return `<div class="card back"></div><div class="card back"></div>`;
  return seat.hole.map((card) => face(card)).join("");
}

function boardHtml(game: Game): string {
  if (game.board.length === 0) return `<span class="empty">ボード</span>`;
  return game.board.map((card) => face(card)).join("");
}

function face(card: Card): string {
  const text = cardText(card);
  const suit = text.slice(-1);
  const rank = text.slice(0, -1);
  return `<div class="card ${suitName(card)}"><b>${rank}</b><i>${suit}</i></div>`;
}

function madeHand(game: Game, index: SeatIndex): string {
  if (index === 1 && !game.revealCpu) return "";
  if (game.handNames[index] && (game.phase === "hand_over" || game.phase === "match_over")) return game.handNames[index];
  const cards = [...game.seats[index].hole, ...game.board];
  if (index === 0 && cards.length >= 5 && cards.length <= 7 && game.phase !== "idle") {
    return rankBest(cards).name;
  }
  return "";
}

function controlsHtml(game: Game, legal: ReturnType<Game["legal"]> | null, sliderValue: number): string {
  if (!legal) {
    return `<div class="actions idle"><span>${game.phase === "betting" ? "CPUの番です" : " "}</span></div>`;
  }
  const allInCall = legal.call > 0 && legal.call === game.seats[0].stack;
  const passive = legal.check
    ? "チェック"
    : legal.call > 0
      ? `${allInCall ? "オールイン" : "コール"} ${amountText(legal.call, game.bb)}`
      : "";
  const scale = legal.minTo == null || legal.maxTo == null ? null : betScale(game, legal.minTo, legal.maxTo);
  const raise =
    scale === null
      ? ""
      : `
        <div class="raise">
          <div class="slider">
            <input id="slider" type="range" min="0" max="${SCALE_MAX}" step="any" value="${toPosition(scale, sliderValue)}" aria-label="ベット額" aria-valuetext="${amountText(sliderValue, game.bb)}" ${scale.minTo === scale.maxTo ? "disabled" : ""} />
            <div class="marks" aria-hidden="true">${scale.marks.map((m) => `<span style="left: ${(toPosition(scale, m.to) / SCALE_MAX) * 100}%">${m.label}</span>`).join("")}</div>
          </div>
          <div class="presets">
            <button type="button" data-size="third">1/3</button>
            <button type="button" data-size="half">1/2</button>
            <button type="button" data-size="two">2/3</button>
            <button type="button" data-size="pot">ポット</button>
            <button type="button" data-size="all">オールイン</button>
          </div>
          <button type="button" class="primary" id="aggressive">${raiseLabel(game, sliderValue)}</button>
        </div>`;
  return `
    <div class="actions">
      ${legal.fold ? `<button type="button" id="fold" class="danger">フォールド</button>` : ""}
      ${passive ? `<button type="button" id="passive" class="call">${passive}</button>` : ""}
      ${raise}
    </div>
  `;
}

function raiseLabel(game: Game, to: number): string {
  const legal = game.legal(0);
  const allIn = legal.maxTo != null && to === legal.maxTo && to === game.seats[0].bet + game.seats[0].stack;
  if (allIn) return `オールイン ${amountText(to, game.bb)}`;
  return game.currentBet > 0 ? `${amountText(to, game.bb)} にレイズ` : `${amountText(to, game.bb)} をベット`;
}

function presetTo(game: Game, kind: string, minTo: number, maxTo: number): number {
  if (kind === "all") return maxTo;
  const fraction = kind === "third" ? 1 / 3 : kind === "half" ? 0.5 : kind === "two" ? 2 / 3 : 1;
  return Math.min(maxTo, Math.max(minTo, fractionTo(game, fraction)));
}
