import type { Candle, Timeframe } from '../../types';
import type { ExchangeAdapter } from './types';

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'closed';

const PING_INTERVAL_MS = 20_000;
const WATCHDOG_INTERVAL_MS = 15_000;
const STALE_AFTER_MS = 45_000;
const MAX_RECONNECT_DELAY_MS = 15_000;

interface StreamHandlers {
  onCandle: (candle: Candle) => void;
  onStatus: (status: StreamStatus) => void;
}

/**
 * One kline WebSocket for the selected exchange, coin and timeframe.
 * Reconnects with exponential backoff, rotates through backup hosts,
 * keeps the connection alive and restarts it when it goes silent.
 */
export class KlineStream {
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private attempt = 0;
  private hostIndex = 0;
  private lastMessageAt = 0;
  private stopped = true;

  constructor(
    private readonly adapter: ExchangeAdapter,
    private readonly base: string,
    private readonly timeframe: Timeframe,
    private readonly handlers: StreamHandlers,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close();
      } catch {
        // ignore teardown errors
      }
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopPing();
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private connect(): void {
    if (this.stopped) return;

    const host = this.adapter.wsHosts[this.hostIndex % this.adapter.wsHosts.length];
    const url = `${host}${this.adapter.wsPath(this.base, this.timeframe)}`;
    this.handlers.onStatus(this.attempt === 0 ? 'connecting' : 'reconnecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      if (this.stopped) return;
      this.attempt = 0;
      this.lastMessageAt = Date.now();
      this.handlers.onStatus('live');
      try {
        this.adapter.wsSubscribe?.(socket, this.base, this.timeframe);
      } catch {
        // some exchanges need no subscription frame
      }
      this.startPing(socket);
      this.startWatchdog();
    };

    socket.onmessage = (event: MessageEvent) => {
      this.lastMessageAt = Date.now();
      let payload: unknown;
      try {
        payload = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const candle = this.adapter.parseWsKline(payload);
      if (candle) this.handlers.onCandle(candle);
    };

    socket.onerror = () => {
      // onclose always follows, reconnection is handled there
    };

    socket.onclose = () => {
      if (this.stopped) return;
      this.socket = null;
      this.stopPing();
      this.stopWatchdog();
      this.hostIndex += 1;
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    this.attempt += 1;
    const delay = Math.min(MAX_RECONNECT_DELAY_MS, 1000 * 2 ** Math.min(this.attempt, 4));
    this.handlers.onStatus('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPing(socket: WebSocket): void {
    this.stopPing();
    const message = this.adapter.wsPingMessage?.();
    if (!message) return;
    this.pingTimer = window.setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(message);
        } catch {
          // reconnect is handled by onclose
        }
      }
    }, PING_INTERVAL_MS);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startWatchdog(): void {
    this.stopWatchdog();
    this.watchdogTimer = window.setInterval(() => {
      if (Date.now() - this.lastMessageAt < STALE_AFTER_MS) return;
      const socket = this.socket;
      if (!socket) return;
      // Silent socket: drop it and let onclose trigger a reconnect.
      try {
        socket.close();
      } catch {
        // ignore
      }
    }, WATCHDOG_INTERVAL_MS);
  }

  private stopWatchdog(): void {
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }
}
