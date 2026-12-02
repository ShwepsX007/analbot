export const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;

export type Timeframe = (typeof TIMEFRAMES)[number];
export type DivergenceType = 'bullish' | 'bearish' | 'hidden_bullish' | 'hidden_bearish';
export type DivergenceKind = 'regular' | 'hidden';
export type Direction = 'bullish' | 'bearish';
export type ExchangeId = 'binance' | 'bybit' | 'gate';
export type FeedStatus = 'connecting' | 'live' | 'polling' | 'error';

export interface MarketTicker {
  symbol: string;
  lastPrice: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume24h: number;
  quoteVolume24h: number;
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Coin {
  symbol: string;
  base: string;
  name: string;
  price: number;
  volume24h: number;
  volatility: number;
  color: string;
}

export interface DivergenceSignal {
  id: string;
  exchange: ExchangeId;
  symbol: string;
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
  confidence: number;
  volume24h: number;
  rsiPeriod: number;
  detectedAt: number;
}

export interface ScanSettings {
  timeframes: Timeframe[];
  minVolume: number;
  rsiPeriod: number;
  pivotStrength: number;
  regular: boolean;
  hidden: boolean;
}

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  timeframes: ['15m', '1h', '4h'],
  minVolume: 50_000_000,
  rsiPeriod: 14,
  pivotStrength: 3,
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
  return value.toFixed(5);
}

export function formatVolume(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  return `$${(value / 1_000).toFixed(0)}K`;
}