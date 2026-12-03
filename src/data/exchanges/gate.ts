import type { Timeframe } from '../../types';
import { asArray, asRecord, makeCandle, makeTicker, normalizeCandles, toNumber } from './shared';
import type { ExchangeAdapter } from './types';

const INTERVALS: Record<Timeframe, string> = {
  '1m': '1m',
  '5m': '5m',
  '15m': '15m',
  '1h': '1h',
  '4h': '4h',
  '1d': '1d',
};

/** USDT-margined perpetual contracts use BTC_USDT style names. */
const pair = (base: string) => `${base}_USDT`;

export const gateAdapter: ExchangeAdapter = {
  id: 'gate',
  label: 'Gate',
  short: 'GATE',
  color: '#2354e6',
  restHosts: ['https://api.gateio.ws'],
  wsHosts: ['wss://fx-ws.gateio.ws'],
  pair,
  klinesPath(base, timeframe, limit) {
    return `/api/v4/futures/usdt/candlesticks?contract=${pair(base)}&interval=${INTERVALS[timeframe]}&limit=${limit}`;
  },
  parseKlines(payload) {
    // Futures candles are objects: {t, v, c, h, l, o, sum}; t is in seconds.
    return normalizeCandles(
      asArray(payload).map((row) => {
        const item = asRecord(row);
        return makeCandle(toNumber(item.t) * 1000, item.o, item.h, item.l, item.c, item.v);
      }),
    );
  },
  tickersPath() {
    return '/api/v4/futures/usdt/tickers';
  },
  parseAllTickers(payload) {
    return asArray(payload).flatMap((row) => {
      const item = asRecord(row);
      const contract = String(item.contract ?? '');
      if (!contract.endsWith('_USDT')) return [];
      const base = contract.slice(0, -5);
      const ticker = makeTicker(
        base,
        item.last,
        item.change_percentage,
        item.high_24h,
        item.low_24h,
        item.volume_24h_quote ?? item.volume_24h_settle,
        item.volume_24h_base,
      );
      return ticker ? [ticker] : [];
    });
  },
  universePath() {
    return '/api/v4/futures/usdt/contracts';
  },
  parseUniverse(payload) {
    return asArray(payload).flatMap((row) => {
      const item = asRecord(row);
      const name = String(item.name ?? '');
      if (!name.endsWith('_USDT')) return [];
      if (item.in_delisting === true) return [];
      return [name.slice(0, -5)];
    });
  },
  wsPath() {
    return '/v4/ws/usdt';
  },
  wsSubscribe(socket, base, timeframe) {
    socket.send(
      JSON.stringify({
        time: Math.floor(Date.now() / 1000),
        channel: 'futures.candlesticks',
        event: 'subscribe',
        payload: [INTERVALS[timeframe], pair(base)],
      }),
    );
  },
  wsPingMessage() {
    return JSON.stringify({ time: Math.floor(Date.now() / 1000), channel: 'futures.ping', event: 'ping' });
  },
  parseWsKline(message) {
    const payload = asRecord(message);
    if (payload.channel !== 'futures.candlesticks') return null;
    const item = asRecord(payload.result);
    if (!item.t) return null;
    return makeCandle(toNumber(item.t) * 1000, item.o, item.h, item.l, item.c, item.v);
  },
};
