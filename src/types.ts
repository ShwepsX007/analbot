export const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;

export type Timeframe = (typeof TIMEFRAMES)[number];
export type ExchangeId = 'binance' | 'bybit' | 'gate';
export type DivergenceType = 'bullish' | 'bearish' | 'hidden_bullish' | 'hidden_bearish';
export type DivergenceKind = 'regular' | 'hidden';
export type Direction = 'bullish' | 'bearish';

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Coin {
  /** Canonical identifier used across the app, e.g. BTCUSDT. */
  symbol: string;
  base: string;
  name: string;
  color: string;
}

export interface Ticker {
  /** Canonical coin base, e.g. BTC. */
  base: string;
  price: number;
  /** 24h change in percent, e.g. -1.31. */
  change24h: number;
  high24h: number;
  low24h: number;
  /** Quote volume in USD. */
  volume24h: number;
  /** Base asset volume. */
  baseVolume24h: number;
}

export interface DivergenceSignal {
  id: string;
  symbol: string;
  exchange: ExchangeId;
  timeframe: Timeframe;
  type: DivergenceType;
  kind: DivergenceKind;
  direction: Direction;
  startTime: number;
  endTime: number;
  priceStart: number;
  priceEnd: number;
  rsiStart: number;
  rsiEnd: number;
  /** Honest 0–100 ranking estimate, not a probability. */
  score: number;
  volume24h: number;
  rsiPeriod: number;
  detectedAt: number;
}

export interface ScanSettings {
  timeframes: Timeframe[];
  minVolume: number;
  /** Minimum distance in bars between the two pivots of a divergence. */
  minPivotGap: number;
  rsiPeriod: number;
  pivotStrength: number;
  regular: boolean;
  hidden: boolean;
  /**
   * Freshness filter: only divergences whose second pivot is no older than
   * this many closed bars are reported. Keeps stale setups out of the feed.
   */
  maxSignalAgeBars: number;
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  timeframes: ['15m', '1h', '4h'],
  minVolume: 0,
  minPivotGap: 10,
  rsiPeriod: 14,
  pivotStrength: 5,
  regular: true,
  hidden: false,
  maxSignalAgeBars: 10,
};

/** Candle formation patterns the scanner knows about. */
export type FormationPattern = 'low_sweep' | 'high_sweep' | 'imbalance_50';

/**
 * A candle swept a previous extreme (the wick pierced the level) but closed
 * back inside the range: `low_sweep` — below the previous low, bullish;
 * `high_sweep` — above the previous high, bearish. In both cases the whole
 * body stays on the safe side of the level.
 */
export interface FormationSignal {
  id: string;
  symbol: string;
  exchange: ExchangeId;
  timeframe: Timeframe;
  pattern: FormationPattern;
  direction: Direction;
  /** Open time of the pattern candle that swept the level; for imbalances — the move extreme candle. */
  candleTime: number;
  /** Open time of the candle that printed the swept extreme; for imbalances — the impulse candle. */
  levelTime: number;
  /** The swept level; for imbalances — the 50% Fibonacci level of the move. */
  level: number;
  /** Pattern candle OHLC. */
  open: number;
  high: number;
  low: number;
  close: number;
  /** Wick depth beyond the level, in percent; for imbalances — the gap size in percent. */
  sweepDepthPct: number;
  /** Imbalance only: the gap zone between the wicks of the previous and next candles. */
  zoneLow?: number;
  zoneHigh?: number;
  /** Imbalance only: the 50% Fibonacci level of the move (equals `level`). */
  fibLevel?: number;
  /** Imbalance only: swing low of the move. */
  legLow?: number;
  /** Imbalance only: swing high of the move. */
  legHigh?: number;
  /** ATR at detection, price units — the scale of a "meaningful" wick. */
  atr: number;
  /** Closed bars between the pattern candle and the latest closed candle. */
  ageBars: number;
  /** Honest 0–100 ranking estimate, not a probability. */
  score: number;
  volume24h: number;
  detectedAt: number;
}

export interface FormationSettings {
  timeframes: Timeframe[];
  minVolume: number;
  /** Freshness filter: report only formations no older than N closed bars. */
  maxSignalAgeBars: number;
  /** Sweep of the previous low (bullish). */
  lowSweep: boolean;
  /** Sweep of the previous high (bearish). */
  highSweep: boolean;
}

/** Settings of the standalone «Имбаланс 50%» scanner (its own page). */
export interface ImbalanceSettings {
  timeframes: Timeframe[];
  minVolume: number;
  /**
   * «Не позже N свечей»: an imbalance is reported only while fewer than N
   * closed bars have passed since the move extreme (high/low) that created
   * it. At exactly N bars the signal disappears.
   */
  maxSignalAgeBars: number;
  /** Minimum number of recent closed bars the move/imbalance search window covers. */
  lookbackBars: number;
}

export const DEFAULT_FORMATION_SETTINGS: FormationSettings = {
  timeframes: ['15m', '1h', '4h'],
  minVolume: 0,
  maxSignalAgeBars: 5,
  lowSweep: true,
  highSweep: true,
};

export const DEFAULT_IMBALANCE_SETTINGS: ImbalanceSettings = {
  timeframes: ['15m', '1h', '4h'],
  minVolume: 0,
  maxSignalAgeBars: 5,
  lookbackBars: 40,
};

export function formationPatternLabel(pattern: FormationPattern): string {
  switch (pattern) {
    case 'low_sweep':
      return 'Свек прошлого лоя';
    case 'high_sweep':
      return 'Свек прошлого хая';
    case 'imbalance_50':
      return 'Имбаланс 50%';
  }
}

export function divergenceLabel(type: DivergenceType): string {
  switch (type) {
    case 'bullish':
      return 'Бычья дивергенция';
    case 'bearish':
      return 'Медвежья дивергенция';
    case 'hidden_bullish':
      return 'Скрытая бычья';
    case 'hidden_bearish':
      return 'Скрытая медвежья';
  }
}

export function formatPrice(value: number): string {
  if (value >= 1000) return value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (value >= 10) return value.toFixed(2);
  if (value >= 1) return value.toFixed(3);
  if (value >= 0.01) return value.toFixed(5);
  return value.toPrecision(4);
}

export function formatVolume(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(0)}K`;
  return `$${value.toFixed(0)}`;
}
