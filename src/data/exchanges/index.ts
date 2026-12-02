import type { ExchangeId } from '../../types';
import { binanceAdapter } from './binance';
import { bybitAdapter } from './bybit';
import { gateAdapter } from './gate';
import type { ExchangeAdapter } from './types';

export const EXCHANGES: { id: ExchangeId; name: string; color: string }[] = [
  { id: 'binance', name: 'Binance', color: '#f3ba2f' },
  { id: 'bybit', name: 'Bybit', color: '#f7a600' },
  { id: 'gate', name: 'Gate', color: '#63a4ff' },
];

const adapters: Record<ExchangeId, ExchangeAdapter> = {
  binance: binanceAdapter,
  bybit: bybitAdapter,
  gate: gateAdapter,
};

export function getExchangeAdapter(exchange: ExchangeId): ExchangeAdapter {
  return adapters[exchange];
}

export function getExchangeMeta(exchange: ExchangeId) {
  return EXCHANGES.find((item) => item.id === exchange) || EXCHANGES[0];
}