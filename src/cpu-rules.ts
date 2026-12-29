import { STANDARD_PUSH_FOLD, type PushFoldTable } from "./pushfold";
import { adjustments, NO_READS, readsFrom, type Tendencies } from "./tendencies";

/** The numbers the CPU's play depends on, unless others have been imported. */
const RULES = {
  /** Points for the higher card; a pair counts double. */
  highCardScore: { 14: 10, 13: 8, 12: 7, 11: 6, 10: 5, 9: 4.5, 8: 4, 7: 3.5, 6: 3, 5: 2.5, 4: 2, 3: 1.5, 2: 1 } as Record<number, number>,
  /** Which hands the CPU expects the player to do what with; see playerRange in range.ts. Shares count from the best hand. */
  range: {
    /** 0 ignores the player's actions and expects any hand, 1 fully relies on them. */
    trust: 0.9,
    softness: 0.1,
    /** Random boards for ranking the player's hands before the river. */
    runouts: 50,
    openShare: 0.5,
    raiseLimpShare: 0.25,
    reraiseShare: 0.15,
    limpShare: 0.85,
    callRaiseShare: 0.65,
    preflopBluffChance: 0.06,
    betShare: 0.4,
    betBluffChance: 0.18,
    raiseShare: 0.15,
    raiseBluffChance: 0.06,
    callShare: 0.6,
    /** How often hands strong enough to raise or bet with do so, rather than being played quietly. */
    raiseStrongChance: 0.65,
    /** How much a player who raises or bets more often than usual is expected to bluff more. */
    bluffPerRead: 1,
    /** How quickly bluffs are ruled out as bets grow beyond a normal size; 0 expects as many at any size. */
    bigBetDoubt: 2,
  },
  preflop: {
    openScore: 6,
    mixedOpenScore: 2,
    mixedOpenChance: 0.82,
    anyOpenChance: 0.22,
    openBbButton: 2.5,
    openBbBigBlind: 3,
    limpScore: 1,
    /** Chance to limp with fewer points than that. Such hands lose to any raise, so they are folded instead. */
    limpChance: 0,
    bluffBelowScore: 8,
    bluffMaxBetBb: 5,
    bluffPerRead: 1.5,
    bluffMaxChance: 0.5,
    shoveScore: 8,
    shoveMaxBb: 20,
    /** Least chance of winning against the player's likely hands to re-raise for value. */
    reraiseEquity: 0.54,
    reraiseScore: 14,
    mixedReraiseScore: 11,
    mixedReraiseChance: 0.72,
    reraiseTimes: 3,
    /** Added to the chance of winning when comparing it with the price of a call. */
    callMarginButton: -0.02,
    callMarginBigBlind: -0.05,
  },
  postflop: {
    trials: 220,
    /** Full width of the random spread added to the estimated equity. */
    noise: 0.08,
    earlyPotBb: 10,
    allInStrength: 0.8,
    raiseStrength: 0.67,
    raiseChance: 0.7,
    raisePot: 0.75,
    callMargin: 0,
    allInCallMargin: 0,
    bluffRaiseStrength: 0.33,
    bluffRaiseChance: 0.14,
    bluffRaisePot: 0.66,
    bluffRaiseMaxChance: 0.5,
    bigBetStrength: 0.8,
    bigBetPots: [0.7, 1],
    /** Chance to check a very strong hand before the river, so that a check does not always mean weakness. */
    slowPlayChance: 0.15,
    bigBetShovePots: 1.3,
    betStrength: 0.62,
    betPots: [0.5, 0.7],
    smallBetStrength: 0.5,
    smallBetPot: 0.33,
    smallBetChanceButton: 0.55,
    smallBetChanceBigBlind: 0.32,
    bluffBelowStrength: 0.42,
    /** The same sizes as with strong hands, so that the size gives nothing away. */
    bluffPots: [0.5, 0.7],
    bluffChanceButton: 0.16,
    bluffChanceBigBlind: 0.08,
    bluffMaxChance: 0.8,
  },
  /** How strongly each read shifts postflop play; tuned by simulation against several player types. */
  adapt: {
    bluff: 2.5,
    valueSize: 1.5,
    maxValueSize: 1.8,
    caution: 0.6,
    rareBettor: 0.3,
    frequentBettor: 0.15,
  },
};

/** Everything that decides how the CPU plays. cpu.ts plays by it, and it can be exported and imported. */
export type CpuStyle = { values: typeof RULES; pushFold: PushFoldTable };
export const STANDARD_STYLE: CpuStyle = { values: RULES, pushFold: STANDARD_PUSH_FOLD };

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** The rules in words, in the order the CPU checks them. */
function describe({ values, pushFold }: CpuStyle) {
  const p = values.preflop;
  const f = values.postflop;
  const a = values.adapt;
  const r = values.range;
  return {
    手札の点数: [
      "高い方のカードの点数（values.highCardScore）を基本にし、ペアは2倍（最低5点）にする",
      "スーテッドは+2点。2枚の間が1つ空くと-1点、2つで-2点、3つで-4点、4つ以上で-5点",
      "間が1つ以下で、高い方がJ以下なら+1点",
    ],
    相手の手札の範囲: [
      "相手の手札は見ずに、そのハンドで相手が取った行動から、各手札を持っている可能性を推定する（values.range）。勝率はすべてこの範囲に対して計算する",
      `プリフロップでは、レイズは上位${pct(r.openShare)}、再レイズは上位${pct(r.reraiseShare)}、レイズへのコールは上位${pct(r.callRaiseShare)}の手が中心と考える`,
      `フロップ以降では、ベットは範囲の上位${pct(r.betShare)}、レイズは上位${pct(r.raiseShare)}、コールは上位${pct(r.callShare)}の手が中心と考え、ベットには${pct(r.betBluffChance)}、レイズには${pct(r.raiseBluffChance)}の割合でブラフも見込む`,
      "賭け額が大きいほど、範囲を狭く、ブラフの割合も低く見積もる",
      `プレイ傾向への対策がオンなら、上の割合を相手の傾向の分だけ増減する（ブラフの割合は傾向 × ${r.bluffPerRead}）`,
    ],
    プリフロップ_浅いスタック: [
      `短い方が${pushFold.maxBb}BB以下のボタンでは、pushFoldの表に従ってオールインかフォールド`,
      "ビッグブラインドで最初のオールインを受けたときも、pushFoldの表に従ってコールかフォールド（表より深いスタックでは、最も近い深さを使う）",
    ],
    プリフロップ_レイズを受けていないとき: [
      `${p.openScore}点以上は必ずレイズ、${p.mixedOpenScore}点以上は${pct(p.mixedOpenChance)}でレイズ。それ以外も${pct(p.anyOpenChance)}でレイズ`,
      `レイズ額はボタンなら${p.openBbButton}BB、ビッグブラインドなら${p.openBbBigBlind}BB`,
      `レイズしないとき、チェックできればチェック。できなければ${p.limpScore}点以上はコール、未満は${p.limpChance > 0 ? `${pct(p.limpChance)}でコール、残りはフォールド` : "フォールド"}`,
    ],
    プリフロップ_レイズを受けたとき: [
      `${p.bluffBelowScore}点未満でも、相手がレイズに降りやすければブラフで再レイズ（コールに見合わない手で、相手のベットが${p.bluffMaxBetBb}BB以下のとき。確率は foldPreflop × ${p.bluffPerRead}、上限${pct(p.bluffMaxChance)}）`,
      `自分のスタックが${p.shoveMaxBb}BB以下で${p.shoveScore}点以上、勝率が${p.reraiseEquity}以上ならオールイン`,
      `勝率が${p.reraiseEquity}以上のときだけ、${p.reraiseScore}点以上は必ず、${p.mixedReraiseScore}点以上は${pct(p.mixedReraiseChance)}で、相手の額の${p.reraiseTimes}倍に再レイズ（スタックの45%以上になるならオールイン）`,
      `勝率に補正（ボタン${p.callMarginButton}、ビッグブラインド${p.callMarginBigBlind}、オールインには0）を加えて必要勝率以上ならコール、足りなければフォールド`,
    ],
    フロップ以降_強さの見積もり: [
      `残りのボードをランダムに${f.trials}回配って、相手の手札の範囲に対する勝率を推定し、±${f.noise / 2}の乱数を加えたものを「強さ」とする`,
      `ポットが${f.earlyPotBb}BBを超えたら、降りやすい相手ほど強さを低く見積もる（foldPostflop × ${a.caution} を引く）`,
      `相手のベットを受けたときは bet × ${a.frequentBettor}（よくベットする相手）または bet × ${a.rareBettor}（あまりベットしない相手）を加えて、コールの強さとする`,
    ],
    フロップ以降_ベットを受けたとき: [
      `コールに残り全額が必要なら、コールの強さ+${f.allInCallMargin}が必要勝率以上でコール、それ以外はフォールド`,
      `強さが${f.allInStrength}以上なら必ず（賭け額がスタックの45%以上になるならオールイン）、${f.raiseStrength}以上なら${pct(f.raiseChance)}でポットの${pct(f.raisePot)}のレイズ（強さとコールの強さの低い方で判定）`,
      `コールの強さ+${f.callMargin}が必要勝率以上ならコール`,
      `ボタンで強さが${f.bluffRaiseStrength}以上なら、${pct(f.bluffRaiseChance)} + foldPostflop の確率（上限${pct(f.bluffRaiseMaxChance)}）でポットの${pct(f.bluffRaisePot)}のブラフレイズ`,
      "それ以外はフォールド",
    ],
    フロップ以降_ベットを受けていないとき: [
      `強さが${f.bigBetStrength}以上ならポットの${f.bigBetPots.map(pct).join("か")}をベット（スタックがポットの${f.bigBetShovePots}倍未満ならオールイン）。リバーより前では${pct(f.slowPlayChance)}でチェック`,
      `強さが${f.betStrength}以上ならポットの${f.betPots.map(pct).join("か")}をベット`,
      `強さが${f.smallBetStrength}以上なら、ボタンで${pct(f.smallBetChanceButton)}、ビッグブラインドで${pct(f.smallBetChanceBigBlind)}の確率でポットの${pct(f.smallBetPot)}をベット`,
      `強さが${f.bluffBelowStrength}未満なら、ボタンで${pct(f.bluffChanceButton)}、ビッグブラインドで${pct(f.bluffChanceBigBlind)}を基本の確率として、ポットの${f.bluffPots.map(pct).join("か")}をブラフでベット`,
      `ブラフの確率には、ポットが${f.earlyPotBb}BB以下なら foldPostflop × ${a.bluff} を加え、超えていれば foldPostflop が負のときだけそのまま加える（上限${pct(f.bluffMaxChance)}）`,
      `降りにくい相手には、強い手のベット額を最大${a.maxValueSize}倍まで大きくする（1 - foldPostflop × ${a.valueSize}）`,
      "それ以外はチェック",
    ],
  };
}

/** How the CPU plays, and how it is currently adjusting to the player; for the exported file. */
export function cpuStrategy(tendencies: Tendencies, adapt: boolean, style = STANDARD_STYLE) {
  const reads = adapt ? readsFrom(tendencies) : NO_READS;
  return {
    rules: describe(style),
    ...style,
    current: { adapt, tendencies, reads, adjustments: adjustments(reads) },
  };
}
export type CpuStrategy = ReturnType<typeof cpuStrategy>;
