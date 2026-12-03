import type { Timeframe } from '../../types';
import { asArray, asRecord, makeCandle, makeTicker, normalizeCandles, toNumber } from './shared';
import type { ExchangeAdapter } from './types';

const INTERVALS: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
};

const pair = (base: string) => `${base}USDT`;

export const bybitAdapter: ExchangeAdapter = {
  id: 'bybit',
  label: 'Bybit',
  short: 'BYBIT',
  color: '#f7a600',
  restHosts: ['https://api.bybit.com', 'https://api.bytick.com'],
  wsHosts: ['wss://stream.bybit.com'],
  pair,
  klinesPath(base, timeframe, limit) {
    return `/v5/market/kline?category=linear&symbol=${pair(base)}&interval=${INTERVALS[timeframe]}&limit=${limit}`;
  },
  parseKlines(payload) {
    const result = asRecord(asRecord(payload).result);
    const rows = asArray(result.list);
    return normalizeCandles(
      rows.map((row) => {
        const values = asArray(row);
        // [startTime, open, high, low, close, volume, turnover]
        return makeCandle(values[0], values[1], values[2], values[3], values[4], values[5]);
      }),
    );
  },
  tickersPath() {
    return '/v5/market/tickers?category=linear&limit=1000';
  },
  parseAllTickers(payload) {
    const result = asRecord(asRecord(payload).result);
    return asArray(result.list).flatMap((row) => {
      const item = asRecord(row);
      const symbol = String(item.symbol ?? '');
      if (!symbol.endsWith('USDT')) return [];
      const base = symbol.slice(0, -4);
      const ticker = makeTicker(
        base,
        item.lastPrice,
        toNumber(item.price24hPcnt) * 100,
        item.highPrice24h,
        item.lowPrice24h,
        item.turnover24h,
        item.volume24h,
      );
      return ticker ? [ticker] : [];
    });
  },
  universePath() {
    return '/v5/market/instruments-info?category=linear&limit=1000';
  },
  parseUniverse(payload) {
    const result = asRecord(asRecord(payload).result);
    return asArray(result.list).flatMap((row) => {
      const item = asRecord(row);
      if (item.quoteCoin !== 'USDT' || item.status !== 'Trading') return [];
      const base = String(item.baseCoin ?? '');
      return base ? [base] : [];
    });
  },
  wsPath() {
    return '/v5/public/linear';
  },
  wsSubscribe(socket, base, timeframe) {
    socket.send(JSON.stringify({ op: 'subscribe', args: [`kline.${INTERVALS[timeframe]}.${pair(base)}`] }));
  },
  wsPingMessage() {
    return JSON.stringify({ op: 'ping' });
  },
  parseWsKline(message) {
    const payload = asRecord(message);
    if (!String(payload.topic ?? '').startsWith('kline.')) return null;
    const item = asRecord(asArray(payload.data)[0]);
    return makeCandle(item.start, item.open, item.high, item.low, item.close, item.volume);
  },
};
