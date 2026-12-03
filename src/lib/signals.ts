import { getTimeframeSeconds } from '../data/coins';
import type { DivergenceSignal, FormationSettings, FormationSignal, ImbalanceSettings, ScanSettings, Timeframe } from '../types';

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

/**
 * True while a divergence still matches the live scanner settings: its
 * timeframe is selected, its type (regular/hidden) is enabled, the coin is
 * above the minimum volume and the signal is fresh enough. Applied to the
 * accumulated list, so toggling a setting instantly hides (and shows back)
 * the signals it governs — everywhere, not only on one page.
 */
export function divergenceVisible(signal: DivergenceSignal, settings: ScanSettings, now: number = Date.now()): boolean {
  if (!settings.timeframes.includes(signal.timeframe)) return false;
  if (signal.kind === 'regular' ? !settings.regular : !settings.hidden) return false;
  if (signal.volume24h < settings.minVolume) return false;
  return isFreshSignal(signal.endTime, signal.timeframe, settings.maxSignalAgeBars, now);
}

/** Same as `divergenceVisible`, for candle formations (sweeps). */
export function formationVisible(formation: FormationSignal, settings: FormationSettings, now: number = Date.now()): boolean {
  if (!settings.timeframes.includes(formation.timeframe)) return false;
  if (formation.pattern === 'low_sweep' ? !settings.lowSweep : !settings.highSweep) return false;
  if (formation.volume24h < settings.minVolume) return false;
  return isFreshSignal(formation.candleTime, formation.timeframe, settings.maxSignalAgeBars, now);
}

/**
 * Visibility of «Имбаланс 50%» signals under the imbalance scanner settings.
 * The freshness rule is strict: the signal hides once N or more closed bars
 * have passed since the move extreme (its candle), so the check is
 * `ageInBars < maxSignalAgeBars` rather than the usual `<=`.
 */
export function imbalanceVisible(signal: FormationSignal, settings: ImbalanceSettings, now: number = Date.now()): boolean {
  if (!settings.timeframes.includes(signal.timeframe)) return false;
  if (signal.volume24h < settings.minVolume) return false;
  return ageInBars(signal.candleTime, signal.timeframe, now) < settings.maxSignalAgeBars;
}