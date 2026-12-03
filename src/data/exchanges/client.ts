import type { Candle, ExchangeId, Ticker, Timeframe } from '../../types';
import { getExchange } from './index';
import type { ExchangeAdapter } from './types';

export const KLINES_LIMIT = 300;

const REQUEST_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 30_000;

export class MarketDataError extends Error {
  readonly url?: string;

  constructor(message: string, url?: string) {
    super(message);
    this.name = 'MarketDataError';
    this.url = url;
  }
}

export function describeError(error: unknown): string {
  if (error instanceof MarketDataError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Неизвестная ошибка';
}

/** Turns "host: reason" entries into one short human-readable reason list. */
function summarizeFailures(failures: string[]): string {
  const reasons = Array.from(
    new Set(
      failures
        .map((item) => item.replace(/^[^:]+:\s*/, '').trim())
        .filter((item) => item.length > 0),
    ),
  );
  if (reasons.length === 0) return 'причина неизвестна';
  if (reasons.length === 1) return reasons[0];
  return `${reasons[0]} (и ещё ${reasons.length - 1})`;
}

async function fetchJson(url: string, options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<unknown> {
  const { signal, timeoutMs = REQUEST_TIMEOUT_MS } = options;
  if (signal?.aborted) throw new MarketDataError('Запрос отменён', url);

  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new MarketDataError(`HTTP ${response.status}`, url);
    return (await response.json()) as unknown;
  } catch (error) {
    if (error instanceof MarketDataError) throw error;
    if (signal?.aborted) throw new MarketDataError('Запрос отменён', url);
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new MarketDataError(`Превышено время ожидания (${Math.round(timeoutMs / 1000)} с)`, url);
    }
    throw new MarketDataError('Сеть недоступна или запрос заблокирован', url);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** GETs a path from the first working REST host of the exchange. */
async function requestJson(adapter: ExchangeAdapter, path: string, signal?: AbortSignal): Promise<unknown> {
  const failures: string[] = [];
  for (const host of adapter.restHosts) {
    if (signal?.aborted) throw new MarketDataError('Запрос отменён');
    try {
      return await fetchJson(`${host}${path}`, { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      const detail = error instanceof MarketDataError ? error.message : 'ошибка';
      failures.push(`${new URL(host).host}: ${detail}`);
    }
  }
  throw new MarketDataError(`${adapter.label}: ${summarizeFailures(failures)}`);
}

/** Tries every configured REST host for the exchange before giving up. */
export async function fetchKlines(
  exchange: ExchangeId,
  base: string,
  timeframe: Timeframe,
  options: { limit?: number; signal?: AbortSignal } = {},
): Promise<Candle[]> {
  const adapter = getExchange(exchange);
  const limit = options.limit ?? KLINES_LIMIT;
  const path = adapter.klinesPath(base, timeframe, limit);
  const failures: string[] = [];

  for (const host of adapter.restHosts) {
    if (options.signal?.aborted) throw new MarketDataError('Запрос отменён');
    try {
      const payload = await fetchJson(`${host}${path}`, { signal: options.signal });
      const candles = adapter.parseKlines(payload);
      if (candles.length === 0) {
        failures.push(`${new URL(host).host}: пустой ответ`);
        continue;
      }
      return candles.slice(-limit);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      const detail = error instanceof MarketDataError ? error.message : 'ошибка';
      failures.push(`${new URL(host).host}: ${detail}`);
    }
  }

  throw new MarketDataError(
    `Не удалось загрузить свечи ${base} · ${timeframe} с ${adapter.label}. ${summarizeFailures(failures)}`,
  );
}

const klineCache = new Map<string, { at: number; candles: Candle[] }>();

export function invalidateKlineCache(): void {
  klineCache.clear();
}

/** Cached variant used by the scanner so one pass does not refetch the same pair twice. */
export async function fetchKlinesCached(
  exchange: ExchangeId,
  base: string,
  timeframe: Timeframe,
  options: { limit?: number; ttlMs?: number; signal?: AbortSignal } = {},
): Promise<Candle[]> {
  const limit = options.limit ?? KLINES_LIMIT;
  const key = `${exchange}:${base}:${timeframe}:${limit}`;
  const cached = klineCache.get(key);
  const ttl = options.ttlMs ?? CACHE_TTL_MS;
  if (cached && Date.now() - cached.at < ttl) return cached.candles;

  const candles = await fetchKlines(exchange, base, timeframe, { limit, signal: options.signal });
  klineCache.set(key, { at: Date.now(), candles });
  if (klineCache.size > 2000) {
    const oldest = Array.from(klineCache.entries()).sort((a, b) => a[1].at - b[1].at).slice(0, 500);
    for (const [oldKey] of oldest) klineCache.delete(oldKey);
  }
  return candles;
}

/** 24h stats for every contract of the exchange (one request per host attempt). */
export async function fetchAllTickers(exchange: ExchangeId, signal?: AbortSignal): Promise<Ticker[]> {
  const adapter = getExchange(exchange);
  const payload = await requestJson(adapter, adapter.tickersPath(), signal);
  const tickers = adapter.parseAllTickers(payload);
  if (tickers.length === 0) throw new MarketDataError(`${adapter.label}: пустой список тикеров`);
  return tickers;
}

/** All tradable USDT perpetual bases of the exchange. */
export async function fetchUniverse(exchange: ExchangeId, signal?: AbortSignal): Promise<string[]> {
  const adapter = getExchange(exchange);
  const payload = await requestJson(adapter, adapter.universePath(), signal);
  const bases = Array.from(new Set(adapter.parseUniverse(payload))).sort();
  if (bases.length === 0) throw new MarketDataError(`${adapter.label}: пустой список контрактов`);
  return bases;
}
