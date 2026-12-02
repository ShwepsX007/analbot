import type { Candle, ExchangeId, MarketTicker, Timeframe } from '../../types';
import { getExchangeAdapter } from './index';

interface CandleCacheEntry {
  at: number;
  candles: Candle[];
}

interface TickerCacheEntry {
  at: number;
  tickers: MarketTicker[];
}

const candleCache = new Map<string, CandleCacheEntry>();
const tickerCache = new Map<ExchangeId, TickerCacheEntry>();
const tickerRequests = new Map<ExchangeId, Promise<MarketTicker[]>>();
const CANDLE_TTL = 20_000;
const TICKER_TTL = 8_000;

function candleKey(exchange: ExchangeId, symbol: string, timeframe: Timeframe, limit: number): string {
  return `${exchange}:${symbol}:${timeframe}:${limit}`;
}

export async function fetchCandles(
  exchange: ExchangeId,
  symbol: string,
  timeframe: Timeframe,
  limit = 300,
  force = false,
): Promise<Candle[]> {
  const key = candleKey(exchange, symbol, timeframe, limit);
  const cached = candleCache.get(key);
  if (!force && cached && Date.now() - cached.at < CANDLE_TTL) {
    return cached.candles.map((candle) => ({ ...candle }));
  }

  const candles = await getExchangeAdapter(exchange).getCandles(symbol, timeframe, limit);
  const minimum = Math.min(30, limit);
  if (candles.length < minimum) throw new Error('Биржа вернула недостаточно исторических данных');
  candleCache.set(key, { at: Date.now(), candles });
  return candles.map((candle) => ({ ...candle }));
}

export function updateCachedCandle(exchange: ExchangeId, symbol: string, timeframe: Timeframe, candle: Candle): void {
  const key = candleKey(exchange, symbol, timeframe, 300);
  const cached = candleCache.get(key);
  if (!cached) return;
  const candles = cached.candles;
  const last = candles[candles.length - 1];
  if (last?.time === candle.time) candles[candles.length - 1] = { ...candle };
  else if (!last || candle.time > last.time) {
    candles.push({ ...candle });
    if (candles.length > 500) candles.shift();
  }
  cached.at = Date.now();
}

export async function fetchTickers(
  exchange: ExchangeId,
  symbols: string[],
  force = false,
): Promise<MarketTicker[]> {
  const cached = tickerCache.get(exchange);
  if (!force && cached && Date.now() - cached.at < TICKER_TTL) {
    const available = new Map(cached.tickers.map((ticker) => [ticker.symbol, ticker]));
    if (symbols.every((symbol) => available.has(symbol))) {
      return symbols.map((symbol) => ({ ...(available.get(symbol) as MarketTicker) }));
    }
  }

  const pending = tickerRequests.get(exchange);
  if (pending) {
    const tickers = await pending;
    const available = new Map(tickers.map((ticker) => [ticker.symbol, ticker]));
    return symbols.flatMap((symbol) => available.has(symbol) ? [{ ...(available.get(symbol) as MarketTicker) }] : []);
  }

  const request = getExchangeAdapter(exchange).getTickers(symbols)
    .then((tickers) => {
      tickerCache.set(exchange, { at: Date.now(), tickers });
      return tickers;
    })
    .finally(() => tickerRequests.delete(exchange));

  tickerRequests.set(exchange, request);
  const tickers = await request;
  const available = new Map(tickers.map((ticker) => [ticker.symbol, ticker]));
  return symbols.flatMap((symbol) => available.has(symbol) ? [{ ...(available.get(symbol) as MarketTicker) }] : []);
}

export function clearMarketDataCache(): void {
  candleCache.clear();
  tickerCache.clear();
}