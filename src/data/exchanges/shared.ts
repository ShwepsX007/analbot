import type { Candle, Ticker } from '../../types';

export function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function makeCandle(
  time: unknown,
  open: unknown,
  high: unknown,
  low: unknown,
  close: unknown,
  volume: unknown,
): Candle | null {
  const candle: Candle = {
    time: toNumber(time),
    open: toNumber(open),
    high: toNumber(high),
    low: toNumber(low),
    close: toNumber(close),
    volume: toNumber(volume),
  };
  if (!Number.isFinite(candle.time) || candle.time <= 0) return null;
  if (!Number.isFinite(candle.open) || candle.open <= 0) return null;
  if (!Number.isFinite(candle.high) || candle.high <= 0) return null;
  if (!Number.isFinite(candle.low) || candle.low <= 0) return null;
  if (!Number.isFinite(candle.close) || candle.close <= 0) return null;
  if (!Number.isFinite(candle.volume) || candle.volume < 0) return null;
  return candle;
}

/** Sorts ascending by time, drops duplicates and keeps the newest `limit` candles. */
export function normalizeCandles(candles: (Candle | null)[], limit = 300): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const candle of candles) {
    if (candle) byTime.set(candle.time, candle);
  }
  return Array.from(byTime.values())
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

export function makeTicker(
  base: string,
  price: unknown,
  change24h: unknown,
  high24h: unknown,
  low24h: unknown,
  volume24h: unknown,
  baseVolume24h: unknown,
): Ticker | null {
  const ticker: Ticker = {
    base,
    price: toNumber(price),
    change24h: toNumber(change24h),
    high24h: toNumber(high24h),
    low24h: toNumber(low24h),
    volume24h: toNumber(volume24h),
    baseVolume24h: toNumber(baseVolume24h),
  };
  if (!Number.isFinite(ticker.price) || ticker.price <= 0) return null;
  if (!Number.isFinite(ticker.change24h)) ticker.change24h = 0;
  if (!Number.isFinite(ticker.high24h)) ticker.high24h = ticker.price;
  if (!Number.isFinite(ticker.low24h)) ticker.low24h = ticker.price;
  if (!Number.isFinite(ticker.volume24h)) ticker.volume24h = 0;
  if (!Number.isFinite(ticker.baseVolume24h)) ticker.baseVolume24h = 0;
  return ticker;
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
