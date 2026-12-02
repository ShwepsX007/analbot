import type { Candle, FeedStatus, MarketTicker, Timeframe } from '../../types';
import { fetchFromHosts, toNumber } from './http';
import { createReconnectingSocket } from './socket';
import type { ExchangeAdapter } from './types';

const REST_HOSTS = ['https://api.bybit.com', 'https://api.bytick.com'];
const WS_URLS = ['wss://stream.bybit.com/v5/public/spot', 'wss://stream.bytick.com/v5/public/spot'];
const INTERVALS: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
};

interface BybitResponse<T> {
  retCode: number;
  retMsg: string;
  result: T;
}

export const bybitAdapter: ExchangeAdapter = {
  id: 'bybit',
  name: 'Bybit',

  async getCandles(symbol: string, timeframe: Timeframe, limit = 300): Promise<Candle[]> {
    const path = `/v5/market/kline?category=spot&symbol=${symbol}&interval=${INTERVALS[timeframe]}&limit=${Math.min(limit, 1000)}`;
    const response = await fetchFromHosts<BybitResponse<{ list: string[][] }>>(REST_HOSTS, path);
    if (response.retCode !== 0 || !Array.isArray(response.result?.list)) {
      throw new Error(response.retMsg || 'Bybit вернул некорректный ответ');
    }
    return response.result.list.map((row) => ({
      time: Math.floor(toNumber(row[0]) / 1000),
      open: toNumber(row[1]),
      high: toNumber(row[2]),
      low: toNumber(row[3]),
      close: toNumber(row[4]),
      volume: toNumber(row[5]),
    })).filter((candle) => candle.time > 0).sort((a, b) => a.time - b.time);
  },

  async getTickers(symbols: string[]): Promise<MarketTicker[]> {
    const wanted = new Set(symbols);
    const response = await fetchFromHosts<BybitResponse<{ list: any[] }>>(REST_HOSTS, '/v5/market/tickers?category=spot');
    if (response.retCode !== 0 || !Array.isArray(response.result?.list)) {
      throw new Error(response.retMsg || 'Bybit вернул некорректный список тикеров');
    }
    return response.result.list.filter((row) => wanted.has(row.symbol)).map((row) => ({
      symbol: row.symbol,
      lastPrice: toNumber(row.lastPrice),
      change24h: toNumber(row.price24hPcnt) * 100,
      high24h: toNumber(row.highPrice24h),
      low24h: toNumber(row.lowPrice24h),
      volume24h: toNumber(row.volume24h),
      quoteVolume24h: toNumber(row.turnover24h),
    }));
  },

  subscribeCandles(
    symbol: string,
    timeframe: Timeframe,
    onCandle: (candle: Candle, closed: boolean) => void,
    onStatus?: (status: Exclude<FeedStatus, 'polling'>) => void,
  ): () => void {
    const topic = `kline.${INTERVALS[timeframe]}.${symbol}`;
    return createReconnectingSocket({
      urls: WS_URLS,
      onStatus,
      pingIntervalMs: 20_000,
      pingMessage: () => ({ op: 'ping' }),
      onOpen: (socket) => {
        socket.send(JSON.stringify({ op: 'subscribe', args: [topic] }));
      },
      onMessage: (message) => {
        if (message?.topic !== topic || !Array.isArray(message.data) || !message.data[0]) return;
        const row = message.data[0];
        onCandle({
          time: Math.floor(toNumber(row.start) / 1000),
          open: toNumber(row.open),
          high: toNumber(row.high),
          low: toNumber(row.low),
          close: toNumber(row.close),
          volume: toNumber(row.volume),
        }, Boolean(row.confirm));
      },
    });
  },
};