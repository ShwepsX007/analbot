import type {
  Candle,
  Coin,
  ExchangeId,
  FormationSettings,
  FormationSignal,
  Timeframe,
} from '../types';
import { calculateATR, closedCandleCount } from './indicators';

const ATR_PERIOD = 14;

export interface FormationTuning {
  /** Required wick depth below the level as a fraction of ATR. */
  minSweepAtr: number;
  /** Absolute floor of the wick depth in percent, so ticks cannot trigger. */
  minSweepPct: number;
  /** No two reported sweeps closer than this many bars (same episode). */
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
}

/**
 * "Свек прошлого лоя" (low sweep / spring):
 * the candle trades below the previous low — its wick pierces the level —
 * but closes back above it with the whole body inside the range. Sellers
 * failed to hold price under the support, which is read as a bullish
 * rejection of lower prices.
 *
 * The previous low is the lowest low of the `lookbackBars` candles that
 * precede the pattern candle. Only closed candles are inspected, and only
 * those no older than `maxSignalAgeBars` closed bars are reported.
 */
export function detectLowSweepFormations(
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
    let level = Number.POSITIVE_INFINITY;
    let levelIndex = i;
    for (let j = i - lookback; j < i; j += 1) {
      if (candles[j].low < level) {
        level = candles[j].low;
        levelIndex = j;
      }
    }
    if (!Number.isFinite(level)) continue;

    // The wick has to pierce the level, and the whole body (open and close)
    // has to stay above it — a genuine sweep, not a breakdown candle.
    if (candle.low >= level) continue;
    if (candle.close <= level || candle.open <= level) continue;

    const sweepDepth = level - candle.low;
    if (sweepDepth < minSweep) continue;

    candidates.push({ index: i, level, levelIndex, ageBars });
  }

  const signals: FormationSignal[] = [];
  let lastAcceptedIndex = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    // Candidates come newest first: collapse consecutive sweeps of one episode.
    if (lastAcceptedIndex - candidate.index < config.minSignalGapBars) continue;

    const candle = candles[candidate.index];
    const sweepDepth = candidate.level - candle.low;
    const range = candle.high - candle.low;
    const rejection = range > 0 ? (candle.close - candle.low) / range : 0;

    const score = Math.round(
      clamp01(
        clamp01(sweepDepth / atrPrice / 1.5) * 0.35 +
          rejection * 0.3 +
          clamp01(1 - candidate.ageBars / maxAge) * 0.2 +
          clamp01((volumeRatio - 0.9) / 0.8) * 0.15,
      ) * 100,
    );

    signals.push({
      id: `${exchange}-${coin.symbol}-${timeframe}-low_sweep-${candle.time}`,
      symbol: coin.symbol,
      exchange,
      timeframe,
      pattern: 'low_sweep',
      direction: 'bullish',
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

    lastAcceptedIndex = candidate.index;
    if (signals.length >= config.maxSignals) break;
  }

  return signals;
}