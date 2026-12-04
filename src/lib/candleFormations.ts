import type {
  Candle,
  Coin,
  ExchangeId,
  FormationPattern,
  FormationSettings,
  FormationSignal,
  ImbalanceSettings,
  Timeframe,
} from '../types';
import { calculateATR, closedCandleCount } from './indicators';

const ATR_PERIOD = 14;

export interface FormationTuning {
  /** Required wick depth beyond the level as a fraction of ATR. */
  minSweepAtr: number;
  /** Absolute floor of the wick depth in percent, so ticks cannot trigger. */
  minSweepPct: number;
  /** No two reported sweeps of the same pattern closer than this many bars. */
  minSignalGapBars: number;
  maxSignals: number;
}

export const FORMATION_DEFAULTS: FormationTuning = {
  minSweepAtr: 0.1,
  minSweepPct: 0.03,
  minSignalGapBars: 5,
  maxSignals: 3,
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

interface SweepCandidate {
  index: number;
  level: number;
  levelIndex: number;
  ageBars: number;
  pattern: FormationPattern;
}

/**
 * Candle sweeps of a previous extreme:
 * - `low_sweep`  — the wick pierces the previous low, the candle closes back
 *   above it with the whole body inside the range (bullish rejection);
 * - `high_sweep` — the wick pierces the previous high, the candle closes back
 *   below it with the whole body inside the range (bearish rejection).
 *
 * The level is always the extreme of the candle immediately before the
 * pattern candle — no lookback window: `candles[i - 1].low` /
 * `candles[i - 1].high`. Only closed candles are inspected, and only those
 * no older than `maxSignalAgeBars` closed bars are reported. Both patterns
 * can trigger on the same candle — a wide bar that sweeps the previous one
 * from both sides produces two separate signals.
 */
export function detectFormations(
  coin: Coin,
  timeframe: Timeframe,
  candles: Candle[],
  settings: FormationSettings,
  exchange: ExchangeId,
  volume24h: number,
  tuning: Partial<FormationTuning> = {},
): FormationSignal[] {
  const config: FormationTuning = { ...FORMATION_DEFAULTS, ...tuning };
  const maxAge = Math.max(1, Math.round(settings.maxSignalAgeBars));
  const wantLow = settings.lowSweep;
  const wantHigh = settings.highSweep;
  if (!wantLow && !wantHigh) return [];

  const closedCount = closedCandleCount(candles, timeframe);
  if (closedCount < 2) return [];

  const atr = calculateATR(candles, ATR_PERIOD);
  const lastAtr = [...atr].reverse().find((value) => value !== null) ?? null;
  const lastClose = candles[candles.length - 1].close;
  const atrPrice = lastAtr ?? lastClose * (config.minSweepPct / 100);
  const minSweep = Math.max((lastClose * config.minSweepPct) / 100, atrPrice * config.minSweepAtr);

  const recentVolume = candles.slice(-20).reduce((sum, candle) => sum + candle.volume, 0) / 20;
  const previousVolume = candles.slice(-60, -20).reduce((sum, candle) => sum + candle.volume, 0) / 40;
  const volumeRatio = previousVolume > 0 ? recentVolume / previousVolume : 1;

  // Walk closed candles from the newest one backwards; the age filter lets
  // us stop as soon as the window is exhausted. The level is strictly the
  // extreme of the immediately preceding candle.
  const candidates: SweepCandidate[] = [];
  for (let i = closedCount - 1; i >= 1; i -= 1) {
    const ageBars = closedCount - 1 - i;
    if (ageBars > maxAge) break;

    const candle = candles[i];
    const previous = candles[i - 1];

    // Low sweep: the wick pierces the previous low, the whole body (open and
    // close) stays above it — a genuine sweep, not a breakdown candle.
    if (
      wantLow &&
      candle.low < previous.low &&
      candle.close > previous.low &&
      candle.open > previous.low &&
      previous.low - candle.low >= minSweep
    ) {
      candidates.push({ index: i, level: previous.low, levelIndex: i - 1, ageBars, pattern: 'low_sweep' });
    }

    // High sweep: the wick pierces the previous high, the whole body stays
    // below it — buyers failed to hold price above the resistance.
    if (
      wantHigh &&
      candle.high > previous.high &&
      candle.close < previous.high &&
      candle.open < previous.high &&
      candle.high - previous.high >= minSweep
    ) {
      candidates.push({ index: i, level: previous.high, levelIndex: i - 1, ageBars, pattern: 'high_sweep' });
    }
  }

  const signals: FormationSignal[] = [];
  const lastAccepted = new Map<FormationPattern, number>();
  const perPatternCount = new Map<FormationPattern, number>();

  for (const candidate of candidates) {
    // The per-coin cap is counted per pattern, so three low sweeps cannot
    // hide the high sweeps of the same pair.
    const count = perPatternCount.get(candidate.pattern) ?? 0;
    if (count >= config.maxSignals) continue;

    // Candidates come newest first: collapse consecutive sweeps of one episode.
    const accepted = lastAccepted.get(candidate.pattern);
    if (accepted !== undefined && accepted - candidate.index < config.minSignalGapBars) continue;

    const candle = candles[candidate.index];
    const sweepDepth =
      candidate.pattern === 'low_sweep' ? candidate.level - candle.low : candle.high - candidate.level;
    const range = candle.high - candle.low;
    // How strongly the candle rejected the swept side: close near the opposite
    // end of the range means the wick was fully bought/sold back.
    const rejection = range > 0
      ? (candidate.pattern === 'low_sweep'
        ? (candle.close - candle.low) / range
        : (candle.high - candle.close) / range)
      : 0;

    const score = Math.round(
      clamp01(
        clamp01(sweepDepth / atrPrice / 1.5) * 0.35 +
          rejection * 0.3 +
          clamp01(1 - candidate.ageBars / maxAge) * 0.2 +
          clamp01((volumeRatio - 0.9) / 0.8) * 0.15,
      ) * 100,
    );

    const direction = candidate.pattern === 'low_sweep' ? 'bullish' : 'bearish';

    signals.push({
      id: `${exchange}-${coin.symbol}-${timeframe}-${candidate.pattern}-${candle.time}`,
      symbol: coin.symbol,
      exchange,
      timeframe,
      pattern: candidate.pattern,
      direction,
      candleTime: candle.time,
      levelTime: candles[candidate.levelIndex].time,
      level: candidate.level,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      sweepDepthPct: candidate.level > 0 ? (sweepDepth / candidate.level) * 100 : 0,
      atr: atrPrice,
      ageBars: candidate.ageBars,
      score,
      volume24h,
      detectedAt: Date.now(),
    });

    lastAccepted.set(candidate.pattern, candidate.index);
    perPatternCount.set(candidate.pattern, count + 1);
  }

  return signals;
}
export interface ImbalanceTuning {
  /** Required gap height as a fraction of ATR. */
  minGapAtr: number;
  /** Absolute floor of the gap in percent, so ticks cannot trigger. */
  minGapPct: number;
  /** The move the imbalance belongs to must be at least this many ATRs. */
  minLegAtr: number;
  /** No two reported imbalances closer than this many bars. */
  minSignalGapBars: number;
  maxSignals: number;
}

export const IMBALANCE_DEFAULTS: ImbalanceTuning = {
  minGapAtr: 0.1,
  minGapPct: 0.05,
  minLegAtr: 1,
  minSignalGapBars: 5,
  maxSignals: 3,
};

interface ImbalanceSetup {
  zoneLow: number;
  zoneHigh: number;
  impulseIndex: number;
  legLow: number;
  legHigh: number;
  fib: number;
  direction: 'bullish' | 'bearish';
  /** Index of the move extreme (high for bullish, low for bearish). */
  extremeIndex: number;
  /** Closed bars between the move extreme and the latest closed candle. */
  ageBars: number;
}

/**
 * «Имбаланс 50%» — a standalone scanner for UNFILLED imbalances that sit in
 * the 50% Fibonacci zone of the move they belong to.
 *
 * Conditions, all on closed candles inside the last `lookbackBars` bars:
 * 1. the gap: `low[i+1] > high[i-1]` (bullish) or `high[i+1] < low[i-1]`
 *    (bearish) around the impulse candle `i` — a wide gap between the wicks
 *    of the candle before and the candle after the impulse;
 * 2. the move: the swing extreme before the impulse and the move extreme
 *    after it, at least `minLegAtr` ATRs long;
 * 3. the 50% level `(legLow + legHigh) / 2` lies inside the gap zone;
 * 4. the zone is still UNFILLED — after the gap no candle may even touch it:
 *    for a bullish zone (below price) no later low may reach the zone top,
 *    for a bearish zone (above price) no later high may reach the zone
 *    bottom. Any penetration, even a slight wick into the zone, means the
 *    imbalance is worked out and the signal is not reported;
 * 5. «не позже N свечей»: fewer than `maxSignalAgeBars` closed bars have
 *    passed since the move extreme (the high of a bullish move, the low of
 *    a bearish one). At exactly N bars the signal is hidden.
 */
export function detectImbalance50(
  coin: Coin,
  timeframe: Timeframe,
  candles: Candle[],
  settings: ImbalanceSettings,
  exchange: ExchangeId,
  volume24h: number,
  tuning: Partial<ImbalanceTuning> = {},
): FormationSignal[] {
  const config: ImbalanceTuning = { ...IMBALANCE_DEFAULTS, ...tuning };
  const windowBars = Math.max(6, Math.round(settings.lookbackBars));
  const maxAge = Math.max(1, Math.round(settings.maxSignalAgeBars));
  const closedCount = closedCandleCount(candles, timeframe);
  if (closedCount < 6) return [];

  const last = closedCount - 1;
  const windowStart = Math.max(0, last - windowBars + 1);

  const atr = calculateATR(candles, ATR_PERIOD);
  const lastAtr = [...atr].reverse().find((value) => value !== null) ?? null;
  const lastClose = candles[last].close;
  const atrPrice = lastAtr ?? lastClose * (config.minGapPct / 100);
  const minGap = Math.max((lastClose * config.minGapPct) / 100, atrPrice * config.minGapAtr);
  const minLeg = atrPrice * config.minLegAtr;

  const recentVolume = candles.slice(-20).reduce((sum, candle) => sum + candle.volume, 0) / 20;
  const previousVolume = candles.slice(-60, -20).reduce((sum, candle) => sum + candle.volume, 0) / 40;
  const volumeRatio = previousVolume > 0 ? recentVolume / previousVolume : 1;

  // 1–3, 5: collect the setups inside the search window.
  const setups: ImbalanceSetup[] = [];
  for (let i = windowStart + 1; i <= last - 1; i += 1) {
    const before = candles[i - 1];
    const after = candles[i + 1];

    // Move extremes after the impulse: the high for a bullish move, the low
    // for a bearish one. They also anchor the «не позже N свечей» rule.
    let highIndex = i;
    let lowIndex = i;
    for (let j = i + 1; j <= last; j += 1) {
      if (candles[j].high > candles[highIndex].high) highIndex = j;
      if (candles[j].low < candles[lowIndex].low) lowIndex = j;
    }

    // Bullish imbalance: the gap between the previous high and the next low.
    if (after.low > before.high && after.low - before.high >= minGap) {
      let legLow = Number.POSITIVE_INFINITY;
      for (let j = windowStart; j <= i - 1; j += 1) legLow = Math.min(legLow, candles[j].low);
      const legHigh = candles[highIndex].high;
      if (Number.isFinite(legLow) && legHigh - legLow >= minLeg) {
        const fib = (legLow + legHigh) / 2;
        if (fib >= before.high && fib <= after.low) {
          // Unfilled: nothing after the gap may even touch the zone — for a
          // bullish zone below price that means every later low stays above
          // the zone top (`after.low`).
          let filled = false;
          for (let j = i + 2; j <= last; j += 1) {
            if (candles[j].low <= after.low) { filled = true; break; }
          }
          const ageBars = last - highIndex;
          if (!filled && ageBars < maxAge) {
            setups.push({
              zoneLow: before.high,
              zoneHigh: after.low,
              impulseIndex: i,
              legLow,
              legHigh,
              fib,
              direction: 'bullish',
              extremeIndex: highIndex,
              ageBars,
            });
          }
        }
      }
    }

    // Bearish imbalance: the gap between the previous low and the next high.
    if (after.high < before.low && before.low - after.high >= minGap) {
      let legHigh = Number.NEGATIVE_INFINITY;
      for (let j = windowStart; j <= i - 1; j += 1) legHigh = Math.max(legHigh, candles[j].high);
      const legLow = candles[lowIndex].low;
      if (Number.isFinite(legHigh) && legHigh - legLow >= minLeg) {
        const fib = (legLow + legHigh) / 2;
        if (fib >= after.high && fib <= before.low) {
          // Unfilled: nothing after the gap may even touch the zone — for a
          // bearish zone above price that means every later high stays below
          // the zone bottom (`after.high`); a full break through counted
          // before and let slight wicks slip through.
          let filled = false;
          for (let j = i + 2; j <= last; j += 1) {
            if (candles[j].high >= after.high) { filled = true; break; }
          }
          const ageBars = last - lowIndex;
          if (!filled && ageBars < maxAge) {
            setups.push({
              zoneLow: after.high,
              zoneHigh: before.low,
              impulseIndex: i,
              legLow,
              legHigh,
              fib,
              direction: 'bearish',
              extremeIndex: lowIndex,
              ageBars,
            });
          }
        }
      }
    }
  }
  if (setups.length === 0) return [];

  // Newest impulses first; collapse a cluster of nearby gaps and cap the list.
  setups.sort((a, b) => b.impulseIndex - a.impulseIndex);
  const signals: FormationSignal[] = [];
  let lastImpulse = Number.POSITIVE_INFINITY;

  for (const setup of setups) {
    if (signals.length >= config.maxSignals) break;
    if (lastImpulse - setup.impulseIndex < config.minSignalGapBars) continue;

    const extreme = candles[setup.extremeIndex];
    const gap = setup.zoneHigh - setup.zoneLow;
    const leg = setup.legHigh - setup.legLow;
    const gapScore = clamp01(gap / atrPrice / 0.5);
    const legScore = clamp01(leg / atrPrice / 3);
    const freshScore = clamp01(1 - setup.ageBars / maxAge);

    const score = Math.round(
      clamp01(
        gapScore * 0.3 +
          freshScore * 0.3 +
          legScore * 0.25 +
          clamp01((volumeRatio - 0.9) / 0.8) * 0.15,
      ) * 100,
    );

    signals.push({
      id: `${exchange}-${coin.symbol}-${timeframe}-imbalance_50-${candles[setup.impulseIndex].time}`,
      symbol: coin.symbol,
      exchange,
      timeframe,
      pattern: 'imbalance_50',
      direction: setup.direction,
      candleTime: extreme.time,
      levelTime: candles[setup.impulseIndex].time,
      level: setup.fib,
      open: extreme.open,
      high: extreme.high,
      low: extreme.low,
      close: extreme.close,
      sweepDepthPct: setup.fib > 0 ? (gap / setup.fib) * 100 : 0,
      zoneLow: setup.zoneLow,
      zoneHigh: setup.zoneHigh,
      fibLevel: setup.fib,
      legLow: setup.legLow,
      legHigh: setup.legHigh,
      atr: atrPrice,
      ageBars: setup.ageBars,
      score,
      volume24h,
      detectedAt: Date.now(),
    });

    lastImpulse = setup.impulseIndex;
  }

  return signals;
}
