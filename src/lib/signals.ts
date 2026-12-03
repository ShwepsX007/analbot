import { getTimeframeSeconds } from '../data/coins';
import type { Timeframe } from '../types';

/**
 * How many closed bars have passed since the candle at `timestamp` (the
 * divergence's second pivot, or the formation's sweep candle). The candle
 * that is still forming does not count.
 */
export function ageInBars(timestamp: number, timeframe: Timeframe, now: number = Date.now()): number {
  const stepMs = getTimeframeSeconds(timeframe) * 1000;
  return Math.max(0, Math.floor((now - timestamp) / stepMs) - 1);
}

/** True while the signal is no older than the freshness setting. */
export function isFreshSignal(
  timestamp: number,
  timeframe: Timeframe,
  maxAgeBars: number,
  now: number = Date.now(),
): boolean {
  return ageInBars(timestamp, timeframe, now) <= maxAgeBars;
}

/** Human label for an age in bars, pluralised the Russian way. */
export function barsAgoLabel(bars: number): string {
  const mod10 = bars % 10;
  const mod100 = bars % 100;
  if (mod10 === 1 && mod100 !== 11) return `${bars} свеча назад`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${bars} свечи назад`;
  return `${bars} свечей назад`;
}