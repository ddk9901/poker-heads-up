import { LEVELS } from "./blinds";
import { amountText, cardText, chipText, freshDeck, type Card } from "./cards";
import type { StackHistory } from "./chart";
import { rankBest } from "./eval";

export type SeatIndex = 0 | 1;
export type Street = "preflop" | "flop" | "turn" | "river";
export type Phase = "idle" | "betting" | "between" | "hand_over" | "match_over";
export type Winner = SeatIndex | "split" | null;

export type Seat = {
  stack: number;
  hole: Card[];
  bet: number;
  folded: boolean;
  allIn: boolean;
  acted: boolean;
  /** Latest action this street, for display beside the hole cards. */
  lastAction: string;
};

export type PlayerAction =
  | { kind: "fold" }
  | { kind: "check" }
  | { kind: "call" }
  | { kind: "raiseTo"; to: number };

/** An action as recorded for the match history. */
export type HandAction = PlayerAction & { seat: SeatIndex };

export type Legal = {
  fold: boolean;
  check: boolean;
  call: number;
  minTo: number | null;
  maxTo: number | null;
};

function emptySeat(stack: number): Seat {
  return { stack, hole: [], bet: 0, folded: false, allIn: false, acted: false, lastAction: "" };
}

export class Game {
  seats: [Seat, Seat];
  button: SeatIndex = 1;
  street: Street = "preflop";
  phase: Phase = "idle";
  toAct: SeatIndex | null = null;
  board: Card[] = [];
  deck: Card[] = [];
  pot = 0;
  currentBet = 0;
  minRaise = 2;
  /** Blind level of the current hand; index into LEVELS. */
  level = 0;
  handNumber = 0;
  startChips = 0;
  winner: Winner = null;
  /** Chips the winner collected from the last pot; each player's larger share when split. */
  potWon = 0;
  revealCpu = false;
  handNames: [string, string] = ["", ""];
  log: string[] = [];
  /** The current hand's part of the log, complete even when `log` drops old lines. */
  handLog: string[] = [];
  /** The current hand's actions, in order. */
  handActions: HandAction[] = [];
  history: StackHistory = [];

  constructor() {
    this.seats = [emptySeat(0), emptySeat(0)];
    this.startMatch(100);
  }

  get sb(): number {
    return LEVELS[this.level]!;
  }

  get bb(): number {
    return this.sb * 2;
  }

  startMatch(startBb: number): void {
    if (!Number.isInteger(startBb) || startBb < 1 || startBb > 100000) {
      throw new Error("invalid stack");
    }
    this.level = 0;
    const chips = startBb * this.bb;
    this.startChips = chips;
    this.handNumber = 0;
    this.button = 1;
    this.pot = 0;
    this.board = [];
    this.deck = [];
    this.street = "preflop";
    this.phase = "idle";
    this.toAct = null;
    this.currentBet = 0;
    this.minRaise = this.bb;
    this.winner = null;
    this.potWon = 0;
    this.revealCpu = false;
    this.handNames = ["", ""];
    this.log = [];
    this.seats = [emptySeat(chips), emptySeat(chips)];
    this.history = [[chips, chips]];
  }

  startHand(presetDeck?: Card[], level = this.level): void {
    if (this.seats[0].stack <= 0 || this.seats[1].stack <= 0) {
      this.phase = "match_over";
      this.toAct = null;
      return;
    }
    const raised = level > this.level;
    this.level = level;
    this.handNumber += 1;
    this.handLog = [];
    this.handActions = [];
    this.button = (1 - this.button) as SeatIndex;
    this.pot = 0;
    this.board = [];
    this.winner = null;
    this.potWon = 0;
    this.revealCpu = false;
    this.handNames = ["", ""];
    this.deck = presetDeck ? presetDeck.slice() : freshDeck();
    for (const seat of this.seats) {
      seat.hole = [];
      seat.bet = 0;
      seat.folded = false;
      seat.allIn = false;
      seat.acted = false;
      seat.lastAction = "";
    }
    const bb = (1 - this.button) as SeatIndex;
    this.pushLog(`— ハンド ${this.handNumber} —`);
    if (raised) this.pushLog(`ブラインドアップ: ${chipText(this.sb)} / ${chipText(this.bb)}`);
    this.pushLog(this.button === 0 ? "あなたがボタン（SB）" : "CPUがボタン（SB）");
    this.seats[this.button].hole.push(this.draw());
    this.seats[bb].hole.push(this.draw());
    this.seats[this.button].hole.push(this.draw());
    this.seats[bb].hole.push(this.draw());
    this.street = "preflop";
    this.post(this.button, this.sb);
    this.post(bb, this.bb);
    this.currentBet = Math.max(this.seats[0].bet, this.seats[1].bet);
    this.minRaise = this.bb;
    this.phase = "betting";
    this.toAct = this.nextToAct(null);
    if (this.toAct === null) this.endStreet();
  }

  /** Deal the next street. Used after a betting round closes, including all-in runouts. */
  dealNext(): void {
    if (this.phase !== "between") throw new Error("not between streets");
    if (this.street === "preflop") {
      this.board.push(this.draw(), this.draw(), this.draw());
      this.street = "flop";
      this.pushLog(`フロップ: ${this.board.map(cardText).join(" ")}`);
    } else if (this.street === "flop") {
      const turn = this.draw();
      this.board.push(turn);
      this.street = "turn";
      this.pushLog(`ターン: ${cardText(turn)}`);
    } else if (this.street === "turn") {
      const river = this.draw();
      this.board.push(river);
      this.street = "river";
      this.pushLog(`リバー: ${cardText(river)}`);
    } else {
      throw new Error("no more streets");
    }
    for (const seat of this.seats) {
      seat.acted = false;
      seat.lastAction = "";
    }
    this.currentBet = 0;
    this.minRaise = this.bb;
    const actors = this.seats.filter((seat) => !seat.folded && !seat.allIn).length;
    if (actors < 2) {
      if (this.board.length === 5) this.showdown();
      else this.phase = "between";
      return;
    }
    this.phase = "betting";
    this.toAct = this.nextToAct(null);
    if (this.toAct === null) this.endStreet();
  }

  legal(index: SeatIndex): Legal {
    const seat = this.seats[index];
    const toCall = Math.max(0, this.currentBet - seat.bet);
    const maxTo = seat.bet + seat.stack;
    let minTo: number | null = null;
    if (this.canRaise(index) && maxTo > this.currentBet) {
      const full = this.currentBet + this.minRaise;
      minTo = maxTo < full ? maxTo : full;
    }
    return {
      fold: toCall > 0 && !seat.allIn && !seat.folded,
      check: toCall === 0 && !seat.allIn && !seat.folded,
      call: toCall > 0 ? Math.min(toCall, seat.stack) : 0,
      minTo,
      maxTo: minTo === null ? null : maxTo,
    };
  }

  act(index: SeatIndex, action: PlayerAction): void {
    if (this.phase !== "betting" || this.toAct !== index) throw new Error("not your turn");
    const legal = this.legal(index);
    const seat = this.seats[index];

    if (action.kind === "fold") {
      if (!legal.fold) throw new Error("cannot fold");
      seat.folded = true;
      seat.acted = true;
      this.handActions.push({ seat: index, ...action });
      this.say(index, "フォールド", "フォールド");
      this.endStreet();
      return;
    }

    if (action.kind === "check") {
      if (!legal.check) throw new Error("cannot check");
      seat.acted = true;
      this.say(index, "チェック", "チェック");
    } else if (action.kind === "call") {
      if (legal.call <= 0) throw new Error("cannot call");
      const pay = legal.call;
      this.commit(index, seat.bet + pay);
      seat.acted = true;
      this.say(
        index,
        seat.allIn ? `オールインでコール ${this.amount(seat.bet)}` : `${this.amount(pay)} をコール`,
        seat.allIn ? `オールイン ${this.amount(seat.bet)}` : "コール",
      );
    } else {
      if (legal.minTo === null || legal.maxTo === null) throw new Error("cannot raise");
      const to = action.to;
      if (to < legal.minTo || to > legal.maxTo) throw new Error("illegal size");
      const opening = this.currentBet === 0;
      const increment = to - this.currentBet;
      const full = increment >= this.minRaise;
      this.commit(index, to);
      if (full) {
        this.minRaise = increment;
        const other = this.seats[(1 - index) as SeatIndex];
        if (!other.folded && !other.allIn) other.acted = false;
      }
      this.currentBet = Math.max(this.currentBet, seat.bet);
      seat.acted = true;
      const size = this.amount(to);
      this.say(
        index,
        seat.allIn ? `オールイン ${size}` : opening ? `${size} をベット` : `${size} にレイズ`,
        `${seat.allIn ? "オールイン" : opening ? "ベット" : "レイズ"} ${size}`,
      );
    }

    this.handActions.push({ seat: index, ...action });
    if (this.phase !== "betting") return;
    const next = this.nextToAct(index);
    if (next === null) this.endStreet();
    else this.toAct = next;
  }

  /** Add a remark to the log, such as why an action was taken for the player. */
  note(line: string): void {
    this.pushLog(line);
  }

  potShown(): number {
    return this.pot + this.seats[0].bet + this.seats[1].bet;
  }

  totalChips(): number {
    return this.potShown() + this.seats[0].stack + this.seats[1].stack;
  }

  private amount(chips: number): string {
    return amountText(chips, this.bb);
  }

  private draw(): Card {
    const next = this.deck.pop();
    if (!next) throw new Error("deck empty");
    return next;
  }

  private post(index: SeatIndex, amount: number): void {
    const seat = this.seats[index];
    const pay = Math.min(amount, seat.stack);
    seat.stack -= pay;
    seat.bet += pay;
    seat.lastAction = `ブラインド ${this.amount(pay)}`;
    if (seat.stack === 0) seat.allIn = true;
  }

  private commit(index: SeatIndex, to: number): void {
    const seat = this.seats[index];
    const pay = to - seat.bet;
    if (pay < 0 || pay > seat.stack) throw new Error("bad commit");
    seat.stack -= pay;
    seat.bet = to;
    if (seat.stack === 0) seat.allIn = true;
  }

  private canRaise(index: SeatIndex): boolean {
    const seat = this.seats[index];
    if (seat.folded || seat.allIn) return false;
    if (seat.bet + seat.stack <= this.currentBet) return false;
    // Heads-up, nobody is left to respond to a raise once the opponent is all-in.
    return !this.seats[(1 - index) as SeatIndex].allIn;
  }

  private needsAction(index: SeatIndex): boolean {
    const seat = this.seats[index];
    if (seat.folded || seat.allIn) return false;
    if (seat.bet < this.currentBet) return true;
    return !seat.acted;
  }

  private nextToAct(from: SeatIndex | null): SeatIndex | null {
    const bb = (1 - this.button) as SeatIndex;
    const order: SeatIndex[] = this.street === "preflop" ? [this.button, bb] : [bb, this.button];
    const candidates: SeatIndex[] = from === null ? order : [(1 - from) as SeatIndex, from];
    for (const index of candidates) {
      if (this.needsAction(index)) return index;
    }
    return null;
  }

  private endStreet(): void {
    this.pullBets();
    this.toAct = null;
    if (this.seats[0].folded || this.seats[1].folded) {
      this.awardPot((this.seats[0].folded ? 1 : 0) as SeatIndex);
      return;
    }
    if (this.street === "river") {
      this.showdown();
      return;
    }
    this.phase = "between";
  }

  private pullBets(): void {
    const matched = Math.min(this.seats[0].bet, this.seats[1].bet);
    for (const seat of this.seats) {
      const extra = seat.bet - matched;
      if (extra > 0) {
        seat.stack += extra;
        seat.bet -= extra;
      }
    }
    this.pot += this.seats[0].bet + this.seats[1].bet;
    this.seats[0].bet = 0;
    this.seats[1].bet = 0;
  }

  private awardPot(winner: SeatIndex): void {
    const amount = this.pot;
    this.seats[winner].stack += amount;
    this.pot = 0;
    this.winner = winner;
    this.potWon = amount;
    this.revealCpu = false;
    this.pushLog(`${winner === 0 ? "あなた" : "CPU"}が ${this.amount(amount)} を獲得`);
    this.finishHand();
  }

  private showdown(): void {
    const hero = rankBest([...this.seats[0].hole, ...this.board]);
    const cpu = rankBest([...this.seats[1].hole, ...this.board]);
    this.handNames = [hero.name, cpu.name];
    this.revealCpu = true;
    this.pushLog(`あなた: ${hero.name} / CPU: ${cpu.name}`);
    if (hero.score > cpu.score) this.give(0);
    else if (cpu.score > hero.score) this.give(1);
    else this.split();
  }

  private give(winner: SeatIndex): void {
    const amount = this.pot;
    this.seats[winner].stack += amount;
    this.pot = 0;
    this.winner = winner;
    this.potWon = amount;
    this.pushLog(`${winner === 0 ? "あなた" : "CPU"}が ${this.amount(amount)} を獲得`);
    this.finishHand();
  }

  private split(): void {
    const half = Math.floor(this.pot / 2);
    const rem = this.pot % 2;
    const bb = (1 - this.button) as SeatIndex;
    this.seats[this.button].stack += half;
    this.seats[bb].stack += half + rem;
    this.pot = 0;
    this.winner = "split";
    this.potWon = half + rem;
    this.pushLog("ポットを分割");
    this.finishHand();
  }

  private finishHand(): void {
    this.history.push([this.seats[0].stack, this.seats[1].stack]);
    this.toAct = null;
    if (this.seats[0].stack <= 0 || this.seats[1].stack <= 0) {
      this.phase = "match_over";
      this.pushLog(this.seats[0].stack > 0 ? "あなたの勝ちです" : "CPUの勝ちです");
      return;
    }
    this.phase = "hand_over";
  }

  private say(index: SeatIndex, text: string, short: string): void {
    const name = index === 0 ? "あなた" : "CPU";
    this.pushLog(`${name}: ${text}`);
    this.seats[index].lastAction = short;
  }

  private pushLog(line: string): void {
    this.log.push(line);
    this.handLog.push(line);
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
  }
}
