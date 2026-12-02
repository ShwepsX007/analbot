import type { Candle, FeedStatus, MarketTicker, Timeframe } from '../../types';
import { fetchFromHosts, toNumber, uniqueSymbols } from './http';
import { createReconnectingSocket } from './socket';
import type { ExchangeAdapter } from './types';

const REST_HOSTS = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
  'https://api1.binance.com',
  'https://api2.binance.com',
];

const WS_URLS = [
  'wss://data-stream.binance.vision/ws',
  'wss://stream.binance.com:9443/ws',
  'wss://stream.binance.com:443/ws',
];

function parseCandle(row: unknown[]): Candle {
  return {
    time: Math.floor(toNumber(row[0]) / 1000),
    open: toNumber(row[1]),
    high: toNumber(row[2]),
    low: toNumber(row[3]),
    close: toNumber(row[4]),
    volume: toNumber(row[5]),
  };
}

export const binanceAdapter: ExchangeAdapter = {
  id: 'binance',
  name: 'Binance',

  async getCandles(symbol: string, timeframe: Timeframe, limit = 300): Promise<Candle[]> {
    const path = `/api/v3/klines?symbol=${symbol}&interval=${timeframe}&limit=${Math.min(limit, 1000)}`;
    const rows = await fetchFromHosts<unknown[][]>(REST_HOSTS, path);
    if (!Array.isArray(rows)) throw new Error('Binance вернул некорректный ответ');
    return rows.map(parseCandle).filter((candle) => candle.time > 0).sort((a, b) => a.time - b.time);
  },

  async getTickers(symbols: string[]): Promise<MarketTicker[]> {
    const requested = uniqueSymbols(symbols);
    if (requested.length === 0) return [];
    let rows: any[];
    try {
      const query = encodeURIComponent(JSON.stringify(requested));
      rows = await fetchFromHosts<any[]>(REST_HOSTS, `/api/v3/ticker/24hr?symbols=${query}`);
    } catch {
      rows = await fetchFromHosts<any[]>(REST_HOSTS, '/api/v3/ticker/24hr');
    }
    if (!Array.isArray(rows)) throw new Error('Binance вернул некорректный список тикеров');
    const wanted = new Set(requested);
    return rows.filter((row) => wanted.has(row.symbol)).map((row) => ({
      symbol: row.symbol,
      lastPrice: toNumber(row.lastPrice),
      change24h: toNumber(row.priceChangePercent),
      high24h: toNumber(row.highPrice),
      low24h: toNumber(row.lowPrice),
      volume24h: toNumber(row.volume),
      quoteVolume24h: toNumber(row.quoteVolume),
    }));
  },

  subscribeCandles(
    symbol: string,
    timeframe: Timeframe,
    onCandle: (candle: Candle, closed: boolean) => void,
    onStatus?: (status: Exclude<FeedStatus, 'polling'>) => void,
  ): () => void {
    const stream = `${symbol.toLowerCase()}@kline_${timeframe}`;
    return createReconnectingSocket({
      urls: WS_URLS.map((base) => `${base}/${stream}`),
      onStatus,
      onMessage: (message) => {
        const kline = message?.k;
        if (!kline || message?.e !== 'kline') return;
        onCandle({
          time: Math.floor(toNumber(kline.t) / 1000),
          open: toNumber(kline.o),
          high: toNumber(kline.h),
          low: toNumber(kline.l),
          close: toNumber(kline.c),
          volume: toNumber(kline.v),
        }, Boolean(kline.x));
      },
    });
  },
};