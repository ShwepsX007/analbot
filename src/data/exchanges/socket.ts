import type { FeedStatus } from '../../types';

interface SocketOptions {
  urls: string[];
  onMessage: (message: any) => void;
  onOpen?: (socket: WebSocket) => void;
  onStatus?: (status: Exclude<FeedStatus, 'polling'>) => void;
  pingIntervalMs?: number;
  pingMessage?: () => unknown;
}

export function createReconnectingSocket(options: SocketOptions): () => void {
  let socket: WebSocket | null = null;
  let disposed = false;
  let reconnectTimer: number | undefined;
  let pingTimer: number | undefined;
  let attempt = 0;
  let urlIndex = 0;

  const clearTimers = () => {
    if (reconnectTimer !== undefined) window.clearTimeout(reconnectTimer);
    if (pingTimer !== undefined) window.clearInterval(pingTimer);
    reconnectTimer = undefined;
    pingTimer = undefined;
  };

  const connect = () => {
    if (disposed) return;
    options.onStatus?.('connecting');
    try {
      socket = new WebSocket(options.urls[urlIndex]);
    } catch {
      scheduleReconnect();
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      options.onStatus?.('live');
      options.onOpen?.(socket as WebSocket);
      if (options.pingIntervalMs && options.pingMessage) {
        pingTimer = window.setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(options.pingMessage?.()));
          }
        }, options.pingIntervalMs);
      }
    };

    socket.onmessage = (event) => {
      try {
        options.onMessage(JSON.parse(String(event.data)));
      } catch {
        // Ignore malformed or non-JSON heartbeat frames.
      }
    };

    socket.onerror = () => {
      socket?.close();
    };

    socket.onclose = () => {
      if (pingTimer !== undefined) window.clearInterval(pingTimer);
      pingTimer = undefined;
      if (disposed) return;
      options.onStatus?.('error');
      scheduleReconnect();
    };
  };

  const scheduleReconnect = () => {
    if (disposed) return;
    attempt += 1;
    urlIndex = (urlIndex + 1) % options.urls.length;
    const delay = Math.min(15_000, 900 * 2 ** Math.min(attempt, 4));
    reconnectTimer = window.setTimeout(connect, delay);
  };

  connect();

  return () => {
    disposed = true;
    clearTimers();
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.close();
      socket = null;
    }
  };
}