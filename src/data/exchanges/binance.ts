import type { Timeframe } from '../../types';
import { asArray, asRecord, makeCandle, makeTicker, normalizeCandles } from './shared';
import type { ExchangeAdapter } from './types';

const INTERVALS: Record<Timeframe, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

const pair = (base: string) => `${base}USDT`;

export const binanceAdapter: ExchangeAdapter = {
  id: 'binance',
  label: 'Binance',
  short: 'BINANCE',
  color: '#f3ba2f',
  restHosts: ['https://fapi.binance.com'],
  wsHosts: ['wss://fstream.binance.com'],
  pair,
  klinesPath(base, timeframe, limit) {
    return `/fapi/v1/klines?symbol=${pair(base)}&interval=${INTERVALS[timeframe]}&limit=${limit}`;
  },
  parseKlines(payload) {
    return normalizeCandles(
      asArray(payload).map((row) => {
        const values = asArray(row);
        return makeCandle(values[0], values[1], values[2], values[3], values[4], values[5]);
      }),
    );
  },
  tickersPath() {
    return '/fapi/v1/ticker/24hr';
  },
  parseAllTickers(payload) {
    return asArray(payload).flatMap((row) => {
      const item = asRecord(row);
      const symbol = String(item.symbol ?? '');
      if (!symbol.endsWith('USDT')) return [];
      const base = symbol.slice(0, -4);
      const ticker = makeTicker(
        base,
        item.lastPrice,
        item.priceChangePercent,
        item.highPrice,
        item.lowPrice,
        item.quoteVolume,
        item.volume,
      );
      return ticker ? [ticker] : [];
    });
  },
  universePath() {
    return '/fapi/v1/exchangeInfo';
  },
  parseUniverse(payload) {
    const symbols = asArray(asRecord(payload).symbols);
    return symbols.flatMap((row) => {
      const item = asRecord(row);
      if (item.quoteAsset !== 'USDT' || item.status !== 'TRADING' || item.contractType !== 'PERPETUAL') return [];
      const base = String(item.baseAsset ?? '');
      return base ? [base] : [];
    });
  },
  wsPath(base, timeframe) {
    return `/stream?streams=${pair(base).toLowerCase()}@kline_${INTERVALS[timeframe]}`;
  },
  parseWsKline(message) {
    const payload = asRecord(message);
    const data = asRecord(payload.data);
    if (data.e !== 'kline') return null;
    const k = asRecord(data.k);
    return makeCandle(k.t, k.o, k.h, k.l, k.c, k.v);
  },
};
