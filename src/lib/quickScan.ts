import { detectDivergences } from './indicators';
import { detectFormations, detectImbalance50 } from './candleFormations';
import type {
  Candle,
  Coin,
  DivergenceSignal,
  ExchangeId,
  FormationSettings,
  FormationSignal,
  ImbalanceSettings,
  ScanSettings,
  Timeframe,
} from '../types';

/**
 * Freshness is switched off for the coin analysis: the terminal must show
 * everything the detectors found in the loaded history, not only fresh ones.
 */
const UNLIMITED_AGE = 100_000;

export interface QuickScanToggles {
  divergence: boolean;
  formation: boolean;
  imbalance: boolean;
}

export interface CoinScanResult {
  symbol: string;
  timeframe: Timeframe;
  divergences: DivergenceSignal[];
  formations: FormationSignal[];
  imbalances: FormationSignal[];
  scannedAt: number;
}

/**
 * One-shot analysis of a single coin: runs every detector of the project over
 * the loaded candle history of the selected market, ignoring the freshness
 * windows and the scanner timeframe lists — «показывать что было». The type
 * toggles (regular/hidden, low/high sweep) and the detector thresholds are
 * still honoured, so the panel matches the scanners' configuration.
 */
export function quickScanCoin(
  coin: Coin,
  timeframe: Timeframe,
  candles: Candle[],
  settings: ScanSettings,
  formationSettings: FormationSettings,
  imbalanceSettings: ImbalanceSettings,
  exchange: ExchangeId,
  volume24h: number,
  toggles: QuickScanToggles,
): CoinScanResult {
  const scanSettings: ScanSettings = {
    ...settings,
    timeframes: [timeframe],
    minVolume: 0,
    maxSignalAgeBars: UNLIMITED_AGE,
  };
  const scanFormation: FormationSettings = {
    ...formationSettings,
    timeframes: [timeframe],
    minVolume: 0,
    maxSignalAgeBars: UNLIMITED_AGE,
  };
  // The imbalance window stretches over the whole loaded history so even old
  // imbalances are reported («все формации, что есть в проекте»).
  const scanImbalance: ImbalanceSettings = {
    ...imbalanceSettings,
    timeframes: [timeframe],
    minVolume: 0,
    maxSignalAgeBars: UNLIMITED_AGE,
    lookbackBars: Math.max(imbalanceSettings.lookbackBars, candles.length),
  };

  const divergences = toggles.divergence
    ? detectDivergences(coin, timeframe, candles, scanSettings, exchange, volume24h, { maxSignals: 12 })
    : [];
  const formations = toggles.formation
    ? detectFormations(coin, timeframe, candles, scanFormation, exchange, volume24h, { maxSignals: 8 })
    : [];
  const imbalances = toggles.imbalance
    ? detectImbalance50(coin, timeframe, candles, scanImbalance, exchange, volume24h, { maxSignals: 8 })
    : [];

  return {
    symbol: coin.symbol,
    timeframe,
    divergences,
    formations,
    imbalances,
    scannedAt: Date.now(),
  };
}