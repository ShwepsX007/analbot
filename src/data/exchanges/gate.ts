import type { Candle, FeedStatus, MarketTicker, Timeframe } from '../../types';
import { fetchFromHosts, toNumber } from './http';
import { createReconnectingSocket } from './socket';
import type { ExchangeAdapter } from './types';

const REST_HOSTS = ['https://api.gateio.ws/api/v4', 'https://api.gate.io/api/v4'];
const WS_URLS = ['wss://api.gateio.ws/ws/v4/'];

function toPair(symbol: string): string {
  return symbol.endsWith('USDT') ? `${symbol.slice(0, -4)}_USDT` : symbol;
}

function fromPair(pair: string): string {
  return pair.replace('_', '');
}

export const gateAdapter: ExchangeAdapter = {
  id: 'gate',
  name: 'Gate',

  async getCandles(symbol: string, timeframe: Timeframe, limit = 300): Promise<Candle[]> {
    const path = `/spot/candlesticks?currency_pair=${toPair(symbol)}&interval=${timeframe}&limit=${Math.min(limit, 1000)}`;
    const rows = await fetchFromHosts<unknown[][]>(REST_HOSTS, path);
    if (!Array.isArray(rows)) throw new Error('Gate вернул некорректный ответ');
    return rows.map((row) => ({
      time: Math.floor(toNumber(row[0])),
      open: toNumber(row[5]),
      high: toNumber(row[3]),
      low: toNumber(row[4]),
      close: toNumber(row[2]),
      volume: toNumber(row[6]),
    })).filter((candle) => candle.time > 0).sort((a, b) => a.time - b.time);
  },

  async getTickers(symbols: string[]): Promise<MarketTicker[]> {
    const wantedPairs = new Set(symbols.map(toPair));
    const rows = await fetchFromHosts<any[]>(REST_HOSTS, '/spot/tickers');
    if (!Array.isArray(rows)) throw new Error('Gate вернул некорректный список тикеров');
    return rows.filter((row) => wantedPairs.has(row.currency_pair)).map((row) => ({
      symbol: fromPair(row.currency_pair),
      lastPrice: toNumber(row.last),
      change24h: toNumber(row.change_percentage),
      high24h: toNumber(row.high_24h),
      low24h: toNumber(row.low_24h),
      volume24h: toNumber(row.base_volume),
      quoteVolume24h: toNumber(row.quote_volume),
    }));
  },

  subscribeCandles(
    symbol: string,
    timeframe: Timeframe,
    onCandle: (candle: Candle, closed: boolean) => void,
    onStatus?: (status: Exclude<FeedStatus, 'polling'>) => void,
  ): () => void {
    const pair = toPair(symbol);
    return createReconnectingSocket({
      urls: WS_URLS,
      onStatus,
      pingIntervalMs: 20_000,
      pingMessage: () => ({ time: Math.floor(Date.now() / 1000), channel: 'spot.ping' }),
      onOpen: (socket) => {
        socket.send(JSON.stringify({
          time: Math.floor(Date.now() / 1000),
          channel: 'spot.candlesticks',
          event: 'subscribe',
          payload: [timeframe, pair],
        }));
      },
      onMessage: (message) => {
        if (message?.channel !== 'spot.candlesticks' || message?.event !== 'update') return;
        const result = Array.isArray(message.result) ? message.result[0] : message.result;
        if (!result) return;
        onCandle({
          time: Math.floor(toNumber(result.t)),
          open: toNumber(result.o),
          high: toNumber(result.h),
          low: toNumber(result.l),
          close: toNumber(result.c),
          volume: toNumber(result.a ?? result.v),
        }, Boolean(result.w));
      },
    });
  },
};