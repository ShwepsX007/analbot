import { getTimeframeSeconds } from '../data/coins';
import type { Candle, Coin, DivergenceSignal, DivergenceType, ExchangeId, ScanSettings, Timeframe } from '../types';

/** ATR is only used to normalise the price side of a divergence. */
const ATR_PERIOD = 14;

export interface DetectorTuning {
  /** Required price divergence as a fraction of ATR. */
  atrMultiplier: number;
  /** Absolute floor in percent, so a dead-flat market cannot trigger on rounding. */
  minPriceMovePct: number;
  minRsiDelta: number;
  /** The RSI peak may sit one bar away from the price pivot, but not further than this. */
  rsiExtremeTolerance: number;
  maxPivotDistance: number;
  /** The two vertices must be separated by a swing of at least this fraction of ATR. */
  minSwingRetracement: number;
  freshBars: number;
  maxSignals: number;
  /** Momentum context: the first RSI reading must be in this zone. */
  bearishRsiZone: readonly [number, number];
  bullishRsiZone: readonly [number, number];
  /** RSI must not make a new extreme between the two pivots (true "lower/higher high"). */
  requireRsiStructure: boolean;
  /** How far RSI may overshoot the first pivot's reading between the pivots. */
  rsiStructureTolerance: number;
  /** Price must already close beyond the swing between pivots (confirmed divergence). */
  requireBreakConfirmation: boolean;
}

export const DETECTOR_DEFAULTS: DetectorTuning = {
  atrMultiplier: 0.1,
  minPriceMovePct: 0.05,
  minRsiDelta: 3,
  rsiExtremeTolerance: 3,
  maxPivotDistance: 30,
  minSwingRetracement: 0.3,
  freshBars: 30,
  maxSignals: 3,
  bearishRsiZone: [50, 75],
  bullishRsiZone: [25, 50],
  requireRsiStructure: true,
  rsiStructureTolerance: 2,
  requireBreakConfirmation: false,
};

export function calculateRSI(candles: Candle[], period: number): (number | null)[] {
  const result: (number | null)[] = Array(candles.length).fill(null);
  if (candles.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = candles[i].close - candles[i - 1].close;
    gainSum += Math.max(change, 0);
    lossSum += Math.max(-change, 0);
  }

  let averageGain = gainSum / period;
  let averageLoss = lossSum / period;
  result[period] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);

  for (let i = period + 1; i < candles.length; i += 1) {
    const change = candles[i].close - candles[i - 1].close;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[i] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  }

  return result;
}

/** Wilder ATR in price units; used to scale the required price divergence. */
export function calculateATR(candles: Candle[], period = ATR_PERIOD): (number | null)[] {
  const result: (number | null)[] = Array(candles.length).fill(null);
  if (candles.length <= period) return result;

  const trueRanges: number[] = [];
  for (let i = 1; i < candles.length; i += 1) {
    const previousClose = candles[i - 1].close;
    trueRanges.push(
      Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - previousClose),
        Math.abs(candles[i].low - previousClose),
      ),
    );
  }

  let atr = trueRanges.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  result[period] = atr;
  for (let i = period; i < trueRanges.length; i += 1) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result[i + 1] = atr;
  }
  return result;
}

interface Pivot {
  index: number;
  price: number;
  rsi: number;
}

function findPivots(
  candles: Candle[],
  rsi: (number | null)[],
  strength: number,
  type: 'high' | 'low',
): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = strength; i < candles.length - strength; i += 1) {
    const rsiValue = rsi[i];
    if (rsiValue === null) continue;
    const price = type === 'high' ? candles[i].high : candles[i].low;
    let valid = true;
    for (let offset = 1; offset <= strength; offset += 1) {
      const left = type === 'high' ? candles[i - offset].high : candles[i - offset].low;
      const right = type === 'high' ? candles[i + offset].high : candles[i + offset].low;
      if ((type === 'high' && (price <= left || price <= right)) || (type === 'low' && (price >= left || price >= right))) {
        valid = false;
        break;
      }
    }
    if (valid) pivots.push({ index: i, price, rsi: rsiValue });
  }
  return pivots;
}

/** The RSI reading at the price extreme must be the RSI peak/trough within one bar. */
function rsiNearExtreme(rsi: (number | null)[], index: number, type: 'high' | 'low', tolerance: number): boolean {
  const value = rsi[index];
  if (value === null) return false;
  for (const offset of [-1, 1]) {
    const neighbour = rsi[index + offset];
    if (neighbour === null || neighbour === undefined) continue;
    if (type === 'high' && neighbour - value > tolerance) return false;
    if (type === 'low' && value - neighbour > tolerance) return false;
  }
  return true;
}

function inZone(value: number, zone: readonly [number, number]): boolean {
  return value >= zone[0] && value <= zone[1];
}

/**
 * True "lower high" / "higher low" in RSI terms: between the two pivots RSI
 * must not exceed the first high (bearish) or undercut the first low (bullish).
 */
function rsiStructureHolds(
  rsi: (number | null)[],
  first: Pivot,
  second: Pivot,
  type: 'high' | 'low',
  tolerance: number,
): boolean {
  for (let i = first.index + 1; i < second.index; i += 1) {
    const value = rsi[i];
    if (value === null) continue;
    if (type === 'high' && value > first.rsi + tolerance) return false;
    if (type === 'low' && value < first.rsi - tolerance) return false;
  }
  return true;
}

/** Bearish: a close after the second pivot broke the swing low; bullish: the swing high. */
function breakConfirmed(
  candles: Candle[],
  closedCount: number,
  first: Pivot,
  second: Pivot,
  type: 'high' | 'low',
): boolean {
  if (type === 'high') {
    let swingLow = Number.POSITIVE_INFINITY;
    for (let i = first.index; i <= second.index; i += 1) swingLow = Math.min(swingLow, candles[i].low);
    for (let i = second.index + 1; i < closedCount; i += 1) {
      if (candles[i].close < swingLow) return true;
    }
    return false;
  }

  let swingHigh = Number.NEGATIVE_INFINITY;
  for (let i = first.index; i <= second.index; i += 1) swingHigh = Math.max(swingHigh, candles[i].high);
  for (let i = second.index + 1; i < closedCount; i += 1) {
    if (candles[i].close > swingHigh) return true;
  }
  return false;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export interface ScoreInput {
  /** Depth of the swing between the two vertices, in ATR units: clear peaks score higher. */
  swingDepthAtr: number;
  /** Signed RSI change between pivots. */
  rsiDelta: number;
  volumeRatio: number;
  distance: number;
  barsSinceSecond: number;
  freshBars?: number;
}

/**
 * Honest 0–100 estimate of how clean the pattern is: visible vertices,
 * strong RSI divergence, close pivots, freshness and volume expansion.
 * It ranks setups; it is not a probability that the setup will work out.
 */
export function scoreSignal(input: ScoreInput): number {
  const fresh = input.freshBars ?? DETECTOR_DEFAULTS.freshBars;
  const clarityScore = clamp01(input.swingDepthAtr);
  const rsiScore = clamp01(Math.abs(input.rsiDelta) / 10);
  const proximityScore = clamp01(1 - Math.abs(input.distance - 10) / 25);
  const freshnessScore = clamp01(1 - input.barsSinceSecond / fresh);
  const volumeScore = clamp01((input.volumeRatio - 0.9) / 0.8);
  const total =
    clarityScore * 0.30 +
    rsiScore * 0.30 +
    proximityScore * 0.15 +
    freshnessScore * 0.15 +
    volumeScore * 0.10;
  return Math.round(clamp01(total) * 100);
}

function buildSignal(
  coin: Coin,
  exchange: ExchangeId,
  timeframe: Timeframe,
  type: DivergenceType,
  first: Pivot,
  second: Pivot,
  candles: Candle[],
  rsiPeriod: number,
  volume24h: number,
  score: number,
): DivergenceSignal {
  const kind = type.startsWith('hidden') ? 'hidden' : 'regular';
  const direction = type.includes('bullish') ? 'bullish' : 'bearish';

  return {
    id: `${exchange}-${coin.symbol}-${timeframe}-${type}-${candles[second.index].time}`,
    symbol: coin.symbol,
    exchange,
    timeframe,
    type,
    kind,
    direction,
    startTime: candles[first.index].time,
    endTime: candles[second.index].time,
    priceStart: first.price,
    priceEnd: second.price,
    rsiStart: first.rsi,
    rsiEnd: second.rsi,
    score,
    volume24h,
    rsiPeriod,
    detectedAt: Date.now(),
  };
}

/** Count of candles whose interval has fully elapsed; the forming candle is excluded. */
export function closedCandleCount(candles: Candle[], timeframe: Timeframe): number {
  const stepMs = getTimeframeSeconds(timeframe) * 1000;
  const now = Date.now();
  let count = 0;
  for (const candle of candles) {
    if (candle.time + stepMs <= now) count += 1;
  }
  return count;
}

/** Depth of the swing that separates the two vertices (price units). */
function swingDepth(candles: Candle[], first: Pivot, second: Pivot, type: 'high' | 'low'): number {
  if (type === 'high') {
    let valley = Number.POSITIVE_INFINITY;
    for (let i = first.index + 1; i < second.index; i += 1) valley = Math.min(valley, candles[i].low);
    return Number.isFinite(valley) ? first.price - valley : 0;
  }

  let peak = Number.NEGATIVE_INFINITY;
  for (let i = first.index + 1; i < second.index; i += 1) peak = Math.max(peak, candles[i].high);
  return Number.isFinite(peak) ? peak - first.price : 0;
}

export function detectDivergences(
  coin: Coin,
  timeframe: Timeframe,
  candles: Candle[],
  settings: ScanSettings,
  exchange: ExchangeId,
  volume24h: number,
  tuning: Partial<DetectorTuning> = {},
): DivergenceSignal[] {
  const config: DetectorTuning = { ...DETECTOR_DEFAULTS, ...tuning };
  if (candles.length < settings.rsiPeriod + ATR_PERIOD + settings.pivotStrength * 2) return [];

  const rsi = calculateRSI(candles, settings.rsiPeriod);
  const atr = calculateATR(candles, ATR_PERIOD);
  const lastAtr = [...atr].reverse().find((value) => value !== null) ?? null;
  const lastClose = candles[candles.length - 1].close;
  const atrPct = lastAtr !== null && lastClose > 0 ? (lastAtr / lastClose) * 100 : config.minPriceMovePct;
  const atrPrice = lastAtr ?? lastClose * (config.minPriceMovePct / 100);
  const minPriceMovePct = Math.max(config.minPriceMovePct, atrPct * config.atrMultiplier);

  const recentVolume = candles.slice(-20).reduce((sum, candle) => sum + candle.volume, 0) / 20;
  const previousVolume = candles.slice(-60, -20).reduce((sum, candle) => sum + candle.volume, 0) / 40;
  const volumeRatio = previousVolume > 0 ? recentVolume / previousVolume : 1;

  const strength = settings.pivotStrength;
  const closedCount = closedCandleCount(candles, timeframe);
  /** The right side of a pivot must be built from closed candles only. */
  const confirmedBefore = closedCount - 1 - strength;
  /**
   * Freshness: a divergence older than this many closed bars is no longer
   * reported, so the feed never fills up with stale signals. The user setting
   * wins; DETECTOR_DEFAULTS.freshBars is only a fallback.
   */
  const maxAgeBars = settings.maxSignalAgeBars > 0 ? settings.maxSignalAgeBars : config.freshBars;

  const candidates: { signal: DivergenceSignal; firstIndex: number; pivotType: 'high' | 'low' }[] = [];

  const inspect = (type: 'high' | 'low') => {
    const pivots = findPivots(candles, rsi, strength, type).filter(
      (pivot) => pivot.index <= confirmedBefore,
    );

    // Only neighbouring extremes of the same type are compared: no other swing
    // of that type lies between them, so these are the two visible vertices a
    // trader would actually connect - no trendline "piercing".
    for (let b = 1; b < pivots.length; b += 1) {
      const first = pivots[b - 1];
      const second = pivots[b];
      const distance = second.index - first.index;
      const minGap = Math.max(strength + 1, Math.round(settings.minPivotGap || 0));

      if (distance < minGap) continue;
      if (distance > config.maxPivotDistance) continue;
      if (second.index < candles.length - 1 - maxAgeBars) continue;
      if (!rsiNearExtreme(rsi, first.index, type, config.rsiExtremeTolerance)) continue;
      if (!rsiNearExtreme(rsi, second.index, type, config.rsiExtremeTolerance)) continue;

      const depth = swingDepth(candles, first, second, type);
      if (depth < atrPrice * config.minSwingRetracement) continue;

      const priceMovePct = ((second.price - first.price) / first.price) * 100;
      const rsiDelta = second.rsi - first.rsi;
      let found: DivergenceType | null = null;

      if (type === 'high') {
        if (
          settings.regular &&
          priceMovePct > minPriceMovePct &&
          rsiDelta < -config.minRsiDelta &&
          inZone(first.rsi, config.bearishRsiZone)
        ) {
          found = 'bearish';
        }
        if (settings.hidden && priceMovePct < -minPriceMovePct && rsiDelta > config.minRsiDelta) {
          found = 'hidden_bearish';
        }
      } else {
        if (
          settings.regular &&
          priceMovePct < -minPriceMovePct &&
          rsiDelta > config.minRsiDelta &&
          inZone(first.rsi, config.bullishRsiZone)
        ) {
          found = 'bullish';
        }
        if (settings.hidden && priceMovePct > minPriceMovePct && rsiDelta < -config.minRsiDelta) {
          found = 'hidden_bullish';
        }
      }

      if (!found) continue;

      if (config.requireRsiStructure && !rsiStructureHolds(rsi, first, second, type, config.rsiStructureTolerance)) {
        continue;
      }
      if (config.requireBreakConfirmation && !breakConfirmed(candles, closedCount, first, second, type)) {
        continue;
      }

      const score = scoreSignal({
        swingDepthAtr: atrPrice > 0 ? depth / atrPrice : 0,
        rsiDelta,
        volumeRatio,
        distance,
        barsSinceSecond: candles.length - 1 - second.index,
        freshBars: maxAgeBars,
      });
      candidates.push({
        signal: buildSignal(coin, exchange, timeframe, found, first, second, candles, settings.rsiPeriod, volume24h, score),
        firstIndex: first.index,
        pivotType: type,
      });
    }
  };

  inspect('high');
  inspect('low');

  // One setup per swing origin (strongest one), then the best three overall.
  const bestBySwing = new Map<string, { signal: DivergenceSignal; firstIndex: number; pivotType: 'high' | 'low' }>();
  for (const candidate of candidates) {
    const key = `${candidate.pivotType}-${candidate.firstIndex}`;
    const current = bestBySwing.get(key);
    if (!current || candidate.signal.score > current.signal.score) bestBySwing.set(key, candidate);
  }

  return Array.from(bestBySwing.values())
    .map((candidate) => candidate.signal)
    .sort((a, b) => b.score - a.score || b.endTime - a.endTime)
    .slice(0, config.maxSignals);
}

export function calculateSMA(candles: Candle[], period: number): { time: number; value: number }[] {
  const result: { time: number; value: number }[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) result.push({ time: candles[i].time, value: sum / period });
  }
  return result;
}

export function getLatestRSI(candles: Candle[], period: number): number {
  const rsi = calculateRSI(candles, period);
  for (let i = rsi.length - 1; i >= 0; i -= 1) {
    if (rsi[i] !== null) return rsi[i] as number;
  }
  return 50;
}
