import type { Candle, ExchangeId, Timeframe, Ticker } from '../../types';

/**
 * A single interface every exchange is adapted to.
 * REST paths are relative to one of `restHosts`, WebSocket paths to one of `wsHosts`,
 * so the client can retry the same request on a backup host.
 *
 * All data is taken from the USDT-margined perpetual futures market.
 */
export interface ExchangeAdapter {
  readonly id: ExchangeId;
  readonly label: string;
  readonly short: string;
  readonly color: string;
  readonly restHosts: readonly string[];
  readonly wsHosts: readonly string[];
  /** Exchange-specific contract name, e.g. BTCUSDT for Binance/Bybit and BTC_USDT for Gate. */
  pair(base: string): string;
  klinesPath(base: string, timeframe: Timeframe, limit: number): string;
  /** Must return candles sorted ascending by open time, in milliseconds. */
  parseKlines(payload: unknown): Candle[];
  /** One request returning 24h stats for every contract of the exchange. */
  tickersPath(): string;
  parseAllTickers(payload: unknown): Ticker[];
  /** One request returning the list of tradable contracts. */
  universePath(): string;
  /** Returns coin bases, e.g. ["BTC", "ETH", ...]. */
  parseUniverse(payload: unknown): string[];
  wsPath(base: string, timeframe: Timeframe): string;
  /** Sends the subscription frame once the socket is open (Bybit, Gate). */
  wsSubscribe?(socket: WebSocket, base: string, timeframe: Timeframe): void;
  /** JSON text of the keep-alive frame, sent every 20 seconds. */
  wsPingMessage?(): string;
  parseWsKline(message: unknown): Candle | null;
}
