import type {
  Candle,
  Coin,
  ExchangeId,
  FormationPattern,
  FormationSettings,
  FormationSignal,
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
  if (!wantLow && !wantHigh && !settings.imbalance50) return [];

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

  // The imbalance scanner shares the same candle fetch but has its own rules.
  if (settings.imbalance50) {
    signals.push(...detectImbalance50(coin, timeframe, candles, settings, exchange, volume24h));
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
}

/**
 * «Имбаланс 50%»: an unfilled imbalance — a wide gap left by an impulse
 * candle between the wick of the previous and the wick of the next candle
 * (a three-candle fair-value gap) — that sits in the 50% Fibonacci
 * retracement zone of the move it belongs to.
 *
 * Conditions, all on closed candles inside the last `imbalanceLookback` bars:
 * 1. the gap: `low[i+1] > high[i-1]` (bullish) or `high[i+1] < low[i-1]`
 *    (bearish), at least `minGapAtr` ATRs tall;
 * 2. the move: the swing low/high before the impulse and the swing
 *    high/low after it, at least `minLegAtr` ATRs long;
 * 3. the 50% level of the move, `(legLow + legHigh) / 2`, lies inside the
 *    gap zone;
 * 4. price has left the zone and closed back inside it — the current price
 *    is returning to the imbalance right at the 50% confluence.
 */
export function detectImbalance50(
  coin: Coin,
  timeframe: Timeframe,
  candles: Candle[],
  settings: FormationSettings,
  exchange: ExchangeId,
  volume24h: number,
  tuning: Partial<ImbalanceTuning> = {},
): FormationSignal[] {
  const config: ImbalanceTuning = { ...IMBALANCE_DEFAULTS, ...tuning };
  if (!settings.imbalance50) return [];

  const window = Math.max(6, Math.round(settings.imbalanceLookback));
  const maxAge = Math.max(1, Math.round(settings.maxSignalAgeBars));
  const closedCount = closedCandleCount(candles, timeframe);
  if (closedCount < 6) return [];

  const last = closedCount - 1;
  const windowStart = Math.max(0, last - window + 1);

  const atr = calculateATR(candles, ATR_PERIOD);
  const lastAtr = [...atr].reverse().find((value) => value !== null) ?? null;
  const lastClose = candles[last].close;
  const atrPrice = lastAtr ?? lastClose * (config.minGapPct / 100);
  const minGap = Math.max((lastClose * config.minGapPct) / 100, atrPrice * config.minGapAtr);
  const minLeg = atrPrice * config.minLegAtr;

  const recentVolume = candles.slice(-20).reduce((sum, candle) => sum + candle.volume, 0) / 20;
  const previousVolume = candles.slice(-60, -20).reduce((sum, candle) => sum + candle.volume, 0) / 40;
  const volumeRatio = previousVolume > 0 ? recentVolume / previousVolume : 1;

  // 1–3: collect the valid setups inside the search window.
  const setups: ImbalanceSetup[] = [];
  for (let i = windowStart + 1; i <= last - 1; i += 1) {
    const before = candles[i - 1];
    const after = candles[i + 1];

    let legLow = Number.POSITIVE_INFINITY;
    let legHigh = Number.NEGATIVE_INFINITY;
    for (let j = windowStart; j <= i - 1; j += 1) legLow = Math.min(legLow, candles[j].low);
    for (let j = i + 1; j <= last; j += 1) legHigh = Math.max(legHigh, candles[j].high);
    if (!Number.isFinite(legLow) || !Number.isFinite(legHigh)) continue;

    // Bullish imbalance: the gap between the previous high and the next low.
    if (after.low > before.high && after.low - before.high >= minGap) {
      const fib = (legLow + legHigh) / 2;
      if (legHigh - legLow >= minLeg && fib >= before.high && fib <= after.low) {
        setups.push({
          zoneLow: before.high,
          zoneHigh: after.low,
          impulseIndex: i,
          legLow,
          legHigh,
          fib,
          direction: 'bullish',
        });
      }
    }

    // Bearish imbalance: the gap between the previous low and the next high.
    if (after.high < before.low && before.low - after.high >= minGap) {
      // Mirror leg: the swing high before the impulse, the swing low after it.
      let bearLegHigh = Number.NEGATIVE_INFINITY;
      let bearLegLow = Number.POSITIVE_INFINITY;
      for (let j = windowStart; j <= i - 1; j += 1) bearLegHigh = Math.max(bearLegHigh, candles[j].high);
      for (let j = i + 1; j <= last; j += 1) bearLegLow = Math.min(bearLegLow, candles[j].low);
      if (!Number.isFinite(bearLegHigh) || !Number.isFinite(bearLegLow)) continue;
      const fib = (bearLegLow + bearLegHigh) / 2;
      if (bearLegHigh - bearLegLow >= minLeg && fib >= after.high && fib <= before.low) {
        setups.push({
          zoneLow: after.high,
          zoneHigh: before.low,
          impulseIndex: i,
          legLow: bearLegLow,
          legHigh: bearLegHigh,
          fib,
          direction: 'bearish',
        });
      }
    }
  }
  if (setups.length === 0) return [];

  // 4: the signal candle — the newest closed bar whose close returned inside
  // the zone after price had left it. Scan from the newest bar backwards.
  const signals: FormationSignal[] = [];
  let lastAcceptedIndex = Number.POSITIVE_INFINITY;

  for (let k = last; k >= windowStart; k -= 1) {
    const ageBars = last - k;
    if (ageBars > maxAge) break;
    if (lastAcceptedIndex - k < config.minSignalGapBars) continue;
    if (signals.length >= config.maxSignals) break;

    const close = candles[k].close;
    // Among the setups matching this bar, prefer the most recent impulse.
    let best: ImbalanceSetup | null = null;
    for (const setup of setups) {
      if (close < setup.zoneLow || close > setup.zoneHigh) continue;
      if (k <= setup.impulseIndex + 1) continue;

      // Price must have left the zone before returning to it.
      let left = false;
      if (setup.direction === 'bullish') {
        for (let j = setup.impulseIndex + 1; j <= k - 1; j += 1) {
          if (candles[j].high > setup.zoneHigh) { left = true; break; }
        }
      } else {
        for (let j = setup.impulseIndex + 1; j <= k - 1; j += 1) {
          if (candles[j].low < setup.zoneLow) { left = true; break; }
        }
      }
      if (!left) continue;
      if (!best || setup.impulseIndex > best.impulseIndex) best = setup;
    }
    if (!best) continue;

    const candle = candles[k];
    const gap = best.zoneHigh - best.zoneLow;
    const leg = best.legHigh - best.legLow;
    const confluence = clamp01(1 - Math.abs(close - best.fib) / (leg / 2 || 1));
    const gapScore = clamp01(gap / atrPrice / 0.5);

    const score = Math.round(
      clamp01(
        confluence * 0.35 +
          gapScore * 0.3 +
          clamp01(1 - ageBars / maxAge) * 0.2 +
          clamp01((volumeRatio - 0.9) / 0.8) * 0.15,
      ) * 100,
    );

    signals.push({
      id: `${exchange}-${coin.symbol}-${timeframe}-imbalance_50-${candle.time}`,
      symbol: coin.symbol,
      exchange,
      timeframe,
      pattern: 'imbalance_50',
      direction: best.direction,
      candleTime: candle.time,
      levelTime: candles[best.impulseIndex].time,
      level: best.fib,
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close,
      sweepDepthPct: best.fib > 0 ? (gap / best.fib) * 100 : 0,
      zoneLow: best.zoneLow,
      zoneHigh: best.zoneHigh,
      fibLevel: best.fib,
      legLow: best.legLow,
      legHigh: best.legHigh,
      atr: atrPrice,
      ageBars,
      score,
      volume24h,
      detectedAt: Date.now(),
    });

    lastAcceptedIndex = k;
  }

  return signals;
}
