import type { ExchangeId } from '../../types';
import { binanceAdapter } from './binance';
import { bybitAdapter } from './bybit';
import { gateAdapter } from './gate';
import type { ExchangeAdapter } from './types';

export const EXCHANGE_LIST: ExchangeAdapter[] = [binanceAdapter, bybitAdapter, gateAdapter];

export const EXCHANGES: Record<ExchangeId, ExchangeAdapter> = {
  binance: binanceAdapter,
  bybit: bybitAdapter,
  gate: gateAdapter,
};

export function getExchange(id: ExchangeId): ExchangeAdapter {
  return EXCHANGES[id] ?? binanceAdapter;
}

export type { ExchangeAdapter } from './types';
