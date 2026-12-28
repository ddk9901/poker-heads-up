import { STANDARD_PUSH_FOLD, type PushFoldTable } from "./pushfold";
import { adjustments, NO_READS, readsFrom, type Tendencies } from "./tendencies";

/** The numbers the CPU's play depends on, unless others have been imported. */
const RULES = {
  /** Points for the higher card; a pair counts double. */
  highCardScore: { 14: 10, 13: 8, 12: 7, 11: 6, 10: 5, 9: 4.5, 8: 4, 7: 3.5, 6: 3, 5: 2.5, 4: 2, 3: 1.5, 2: 1 } as Record<number, number>,
  preflop: {
    openScore: 6,
    mixedOpenScore: 2,
    mixedOpenChance: 0.82,
    anyOpenChance: 0.22,
    openBbButton: 2.5,
    openBbBigBlind: 3,
    limpScore: 1,
    limpChance: 0.5,
    bluffBelowScore: 8,
    bluffMaxBetBb: 5,
    bluffPerRead: 1.5,
    bluffMaxChance: 0.5,
    shoveScore: 8,
    shoveMaxBb: 20,
    reraiseScore: 14,
    mixedReraiseScore: 11,
    mixedReraiseChance: 0.72,
    reraiseTimes: 3,
    callScore: 8,
    callMaxBb: 8,
    looseCallScore: 6,
    looseCallButtonBonus: 1.5,
    looseCallMaxOdds: 0.4,
    foldBelowScore: 8,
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
    callMargin: 0.04,
    allInCallMargin: 0.03,
    allInCallStrength: 0.46,
    bluffRaiseStrength: 0.33,
    bluffRaiseChance: 0.14,
    bluffRaisePot: 0.66,
    bluffRaiseMaxChance: 0.5,
    bigBetStrength: 0.8,
    bigBetPot: 0.8,
    bigBetShovePots: 1.3,
    betStrength: 0.62,
    betPots: [0.5, 0.7],
    smallBetStrength: 0.5,
    smallBetPot: 0.33,
    smallBetChanceButton: 0.55,
    smallBetChanceBigBlind: 0.32,
    bluffBelowStrength: 0.42,
    bluffPot: 0.55,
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
  return {
    手札の点数: [
      "高い方のカードの点数（values.highCardScore）を基本にし、ペアは2倍（最低5点）にする",
      "スーテッドは+2点。2枚の間が1つ空くと-1点、2つで-2点、3つで-4点、4つ以上で-5点",
      "間が1つ以下で、高い方がJ以下なら+1点",
    ],
    プリフロップ_浅いスタック: [
      `短い方が${pushFold.maxBb}BB以下のボタンでは、pushFoldの表に従ってオールインかフォールド`,
      "ビッグブラインドで最初のオールインを受けたときも、pushFoldの表に従ってコールかフォールド（表より深いスタックでは、最も近い深さを使う）",
    ],
    プリフロップ_レイズを受けていないとき: [
      `${p.openScore}点以上は必ずレイズ、${p.mixedOpenScore}点以上は${pct(p.mixedOpenChance)}でレイズ。それ以外も${pct(p.anyOpenChance)}でレイズ`,
      `レイズ額はボタンなら${p.openBbButton}BB、ビッグブラインドなら${p.openBbBigBlind}BB`,
      `レイズしないとき、チェックできればチェック。できなければ${p.limpScore}点以上はコール、未満は${pct(p.limpChance)}でコール、残りはフォールド`,
    ],
    プリフロップ_レイズを受けたとき: [
      `${p.bluffBelowScore}点未満でも、相手がレイズに降りやすければブラフで再レイズ（相手のベットが${p.bluffMaxBetBb}BB以下のとき。確率は foldPreflop × ${p.bluffPerRead}、上限${pct(p.bluffMaxChance)}）`,
      `自分のスタックが${p.shoveMaxBb}BB以下で${p.shoveScore}点以上ならオールイン`,
      `${p.reraiseScore}点以上は必ず、${p.mixedReraiseScore}点以上は${pct(p.mixedReraiseChance)}で、相手の額の${p.reraiseTimes}倍に再レイズ`,
      `${p.callScore}点以上で、必要な額が${p.callMaxBb}BB以下ならコール`,
      `${p.looseCallScore}点以上（ボタンでは${p.looseCallButtonBonus}点を加えて判定）で、必要勝率が${pct(p.looseCallMaxOdds)}以下ならコール`,
      `どれにも当てはまらず${p.foldBelowScore}点未満ならフォールド、以上ならコール`,
    ],
    フロップ以降_強さの見積もり: [
      `相手の手札と残りのボードをランダムに${f.trials}回配って勝率を推定し、±${f.noise / 2}の乱数を加えたものを「強さ」とする`,
      `ポットが${f.earlyPotBb}BBを超えたら、降りやすい相手ほど強さを低く見積もる（foldPostflop × ${a.caution} を引く）`,
      `相手のベットを受けたときは bet × ${a.frequentBettor}（よくベットする相手）または bet × ${a.rareBettor}（あまりベットしない相手）を加えて、コールの強さとする`,
    ],
    フロップ以降_ベットを受けたとき: [
      `コールに残り全額が必要なら、コールの強さ+${f.allInCallMargin}が必要勝率以上か、コールの強さが${f.allInCallStrength}以上でコール、それ以外はフォールド`,
      `強さが${f.allInStrength}以上ならオールイン、${f.raiseStrength}以上なら${pct(f.raiseChance)}でポットの${pct(f.raisePot)}のレイズ（強さとコールの強さの低い方で判定）`,
      `コールの強さ+${f.callMargin}が必要勝率以上ならコール`,
      `ボタンで強さが${f.bluffRaiseStrength}以上なら、${pct(f.bluffRaiseChance)} + foldPostflop の確率（上限${pct(f.bluffRaiseMaxChance)}）でポットの${pct(f.bluffRaisePot)}のブラフレイズ`,
      "それ以外はフォールド",
    ],
    フロップ以降_ベットを受けていないとき: [
      `強さが${f.bigBetStrength}以上ならポットの${pct(f.bigBetPot)}をベット（スタックがポットの${f.bigBetShovePots}倍未満ならオールイン）`,
      `強さが${f.betStrength}以上ならポットの${f.betPots.map(pct).join("か")}をベット`,
      `強さが${f.smallBetStrength}以上なら、ボタンで${pct(f.smallBetChanceButton)}、ビッグブラインドで${pct(f.smallBetChanceBigBlind)}の確率でポットの${pct(f.smallBetPot)}をベット`,
      `強さが${f.bluffBelowStrength}未満なら、ボタンで${pct(f.bluffChanceButton)}、ビッグブラインドで${pct(f.bluffChanceBigBlind)}を基本の確率として、ポットの${pct(f.bluffPot)}をブラフでベット`,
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
