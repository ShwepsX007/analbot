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
 * The level is the extreme of the `lookbackBars` candles that precede the
 * pattern candle (lowest low / highest high). Only closed candles are
 * inspected, and only those no older than `maxSignalAgeBars` closed bars are
 * reported. Both patterns can trigger on the same candle — a wide bar that
 * sweeps a range from both sides produces two separate signals.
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
  const lookback = Math.max(2, Math.round(settings.lookbackBars));
  const maxAge = Math.max(1, Math.round(settings.maxSignalAgeBars));
  const wantLow = settings.lowSweep;
  const wantHigh = settings.highSweep;
  if (!wantLow && !wantHigh) return [];

  const closedCount = closedCandleCount(candles, timeframe);
  if (closedCount < lookback + 1) return [];

  const atr = calculateATR(candles, ATR_PERIOD);
  const lastAtr = [...atr].reverse().find((value) => value !== null) ?? null;
  const lastClose = candles[candles.length - 1].close;
  const atrPrice = lastAtr ?? lastClose * (config.minSweepPct / 100);
  const minSweep = Math.max((lastClose * config.minSweepPct) / 100, atrPrice * config.minSweepAtr);

  const recentVolume = candles.slice(-20).reduce((sum, candle) => sum + candle.volume, 0) / 20;
  const previousVolume = candles.slice(-60, -20).reduce((sum, candle) => sum + candle.volume, 0) / 40;
  const volumeRatio = previousVolume > 0 ? recentVolume / previousVolume : 1;

  // Walk closed candles from the newest one backwards; the age filter lets
  // us stop as soon as the window is exhausted.
  const candidates: SweepCandidate[] = [];
  for (let i = closedCount - 1; i >= lookback; i -= 1) {
    const ageBars = closedCount - 1 - i;
    if (ageBars > maxAge) break;

    const candle = candles[i];
    let lowLevel = Number.POSITIVE_INFINITY;
    let lowLevelIndex = i;
    let highLevel = Number.NEGATIVE_INFINITY;
    let highLevelIndex = i;
    for (let j = i - lookback; j < i; j += 1) {
      if (candles[j].low < lowLevel) {
        lowLevel = candles[j].low;
        lowLevelIndex = j;
      }
      if (candles[j].high > highLevel) {
        highLevel = candles[j].high;
        highLevelIndex = j;
      }
    }
    if (!Number.isFinite(lowLevel) || !Number.isFinite(highLevel)) continue;

    // Low sweep: the wick pierces the previous low, the whole body (open and
    // close) stays above it — a genuine sweep, not a breakdown candle.
    if (
      wantLow &&
      candle.low < lowLevel &&
      candle.close > lowLevel &&
      candle.open > lowLevel &&
      lowLevel - candle.low >= minSweep
    ) {
      candidates.push({ index: i, level: lowLevel, levelIndex: lowLevelIndex, ageBars, pattern: 'low_sweep' });
    }

    // High sweep: the wick pierces the previous high, the whole body stays
    // below it — buyers failed to hold price above the resistance.
    if (
      wantHigh &&
      candle.high > highLevel &&
      candle.close < highLevel &&
      candle.open < highLevel &&
      candle.high - highLevel >= minSweep
    ) {
      candidates.push({ index: i, level: highLevel, levelIndex: highLevelIndex, ageBars, pattern: 'high_sweep' });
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