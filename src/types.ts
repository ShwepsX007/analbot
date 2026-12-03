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
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  timeframes: ['15m', '1h', '4h'],
  minVolume: 0,
  minPivotGap: 10,
  rsiPeriod: 14,
  pivotStrength: 5,
  regular: true,
  hidden: false,
};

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
