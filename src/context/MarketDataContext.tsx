import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { COINS, coinFromBase, getCoin } from '../data/coins';
import { getExchange } from '../data/exchanges';
import { describeError, fetchAllTickers, fetchKlines, fetchUniverse, KLINES_LIMIT } from '../data/exchanges/client';
import { KlineStream, type StreamStatus } from '../data/exchanges/stream';
import type { Candle, Coin, ExchangeId, Ticker, Timeframe } from '../types';
import { TIMEFRAMES } from '../types';

export type LoadStatus = 'loading' | 'ready' | 'error';

const TICKER_POLL_MS = 15_000;
const FALLBACK_POLL_MS = 10_000;
/** Data older than this is considered stale, whatever the socket status says. */
const FRESH_AFTER_MS = 12_000;

/** Deep link support: /?exchange=bybit&symbol=ETH&tf=4h */
function readInitialMarket(): { exchange: ExchangeId; symbol: string; timeframe: Timeframe } {
  const params = new URLSearchParams(window.location.search);
  const exchangeParam = params.get('exchange');
  const exchange: ExchangeId =
    exchangeParam === 'bybit' || exchangeParam === 'gate' || exchangeParam === 'binance' ? exchangeParam : 'binance';
  const baseParam = (params.get('symbol') ?? '').toUpperCase().replace('_USDT', '').replace('USDT', '');
  const coin = baseParam ? COINS.find((item) => item.base.toUpperCase() === baseParam) : undefined;
  const symbol = coin ? coin.symbol : baseParam ? `${baseParam}USDT` : 'BTCUSDT';
  const tfParam = params.get('tf');
  const timeframe = TIMEFRAMES.find((item) => item === tfParam) ?? '1h';
  return { exchange, symbol, timeframe };
}

interface MarketDataValue {
  exchange: ExchangeId;
  exchangeLabel: string;
  setExchange: (id: ExchangeId) => void;
  symbol: string;
  timeframe: Timeframe;
  selectMarket: (symbol: string, timeframe?: Timeframe) => void;
  universe: Coin[];
  universeStatus: LoadStatus;
  candles: Candle[] | null;
  candleStatus: LoadStatus;
  candleError: string | null;
  tickers: Record<string, Ticker>;
  tickerStatus: LoadStatus;
  tickerError: string | null;
  streamStatus: StreamStatus;
  lastUpdate: number | null;
  retry: () => void;
  getTicker: (base: string) => Ticker | undefined;
}

const MarketDataContext = createContext<MarketDataValue | null>(null);

/** Applies one WebSocket candle to the loaded series without refetching. */
function mergeCandle(previous: Candle[] | null, candle: Candle): Candle[] {
  if (!previous || previous.length === 0) return [candle];
  const last = previous[previous.length - 1];
  if (candle.time === last.time) return [...previous.slice(0, -1), candle];
  if (candle.time > last.time) return [...previous.slice(-(KLINES_LIMIT - 1)), candle];
  const index = previous.findIndex((item) => item.time === candle.time);
  if (index < 0) return previous;
  const next = previous.slice();
  next[index] = candle;
  return next;
}

export function MarketDataProvider({ children }: { children: ReactNode }) {
  const [initialMarket] = useState(readInitialMarket);
  const [exchange, setExchangeState] = useState<ExchangeId>(initialMarket.exchange);
  const [symbol, setSymbol] = useState(initialMarket.symbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(initialMarket.timeframe);

  const [universe, setUniverse] = useState<Coin[]>(COINS);
  const [universeStatus, setUniverseStatus] = useState<LoadStatus>('loading');

  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [candleStatus, setCandleStatus] = useState<LoadStatus>('loading');
  const [candleError, setCandleError] = useState<string | null>(null);

  const [tickers, setTickers] = useState<Record<string, Ticker>>({});
  const [tickerStatus, setTickerStatus] = useState<LoadStatus>('loading');
  const [tickerError, setTickerError] = useState<string | null>(null);

  const [streamStatus, setStreamStatus] = useState<StreamStatus>('connecting');
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const lastUpdateRef = useRef<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const base = getCoin(symbol).base;

  // Keep the address bar in sync so a selected market can be shared as a link.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.set('exchange', exchange);
    params.set('symbol', base);
    params.set('tf', timeframe);
    const next = `${window.location.pathname}?${params.toString()}`;
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(null, '', next);
    }
  }, [exchange, base, timeframe]);

  const setExchange = useCallback(
    (next: ExchangeId) => {
      if (next === exchange) return;
      setExchangeState(next);
      setCandles(null);
      setCandleStatus('loading');
      setCandleError(null);
      setTickers({});
      setTickerStatus('loading');
      setTickerError(null);
      setUniverseStatus('loading');
      setStreamStatus('connecting');
    },
    [exchange],
  );

  const selectMarket = useCallback((nextSymbol: string, nextTimeframe?: Timeframe) => {
    setSymbol(nextSymbol);
    if (nextTimeframe) setTimeframe(nextTimeframe);
  }, []);

  const retry = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  // Full contract universe of the exchange (USDT perpetuals).
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setUniverseStatus('loading');

    fetchUniverse(exchange, controller.signal)
      .then((bases) => {
        if (cancelled) return;
        const coins = bases.map(coinFromBase);
        setUniverse(coins);
        setUniverseStatus('ready');
      })
      .catch(() => {
        if (cancelled) return;
        // Fallback to the well-known list so the terminal stays usable.
        setUniverse(COINS);
        setUniverseStatus('error');
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [exchange, reloadKey]);

  // Keep the selection inside the loaded universe.
  useEffect(() => {
    if (universeStatus !== 'ready' || universe.length === 0) return;
    if (universe.some((coin) => coin.symbol === symbol)) return;
    const preferred = universe.find((coin) => coin.base === 'BTC') ?? universe[0];
    setSymbol(preferred.symbol);
  }, [universe, universeStatus, symbol]);

  // 300 historical candles over REST.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    setCandleStatus('loading');
    setCandleError(null);
    setCandles(null);
    setStreamStatus('connecting');

    fetchKlines(exchange, base, timeframe, { limit: KLINES_LIMIT, signal: controller.signal })
      .then((list) => {
        if (cancelled) return;
        setCandles(list);
        setCandleStatus('ready');
        setLastUpdate(Date.now());
      })
      .catch((error: unknown) => {
        if (cancelled || controller.signal.aborted) return;
        setCandleStatus('error');
        setCandleError(describeError(error));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [exchange, base, timeframe, reloadKey]);

  // Live candle stream for the selected market.
  useEffect(() => {
    if (candleStatus === 'error') return undefined;

    const stream = new KlineStream(getExchange(exchange), base, timeframe, {
      onCandle: (candle) => {
        setCandles((previous) => mergeCandle(previous, candle));
        setLastUpdate(Date.now());
        setTickers((previous) => {
          const current = previous[base];
          if (!current) return previous;
          return { ...previous, [base]: { ...current, price: candle.close } };
        });
      },
      onStatus: (status) => setStreamStatus(status),
    });

    stream.start();
    return () => stream.stop();
  }, [exchange, base, timeframe, reloadKey, candleStatus]);

  // 24h tickers for the whole exchange: one batch request plus a poll.
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const load = async (first: boolean) => {
      if (first) setTickerStatus('loading');
      try {
        const list = await fetchAllTickers(exchange, controller.signal);
        if (cancelled) return;
        const next: Record<string, Ticker> = {};
        for (const ticker of list) next[ticker.base] = ticker;
        setTickers(next);
        setTickerStatus('ready');
        setTickerError(null);
      } catch (error) {
        if (cancelled || controller.signal.aborted) return;
        setTickerStatus('error');
        setTickerError(describeError(error));
      }
    };

    void load(true);
    const timer = window.setInterval(() => void load(false), TICKER_POLL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [exchange, reloadKey]);

  useEffect(() => {
    lastUpdateRef.current = lastUpdate;
  }, [lastUpdate]);

  // Back-up polling: the chart must stay fresh even when the socket is open
  // but silent. Re-poll whenever no candle arrived over the stream recently.
  useEffect(() => {
    if (candleStatus === 'error') return undefined;

    const controller = new AbortController();
    const timer = window.setInterval(() => {
      const fresh = lastUpdateRef.current !== null && Date.now() - lastUpdateRef.current < FRESH_AFTER_MS;
      if (fresh) return;
      fetchKlines(exchange, base, timeframe, { limit: KLINES_LIMIT, signal: controller.signal })
        .then((list) => {
          if (controller.signal.aborted) return;
          setCandles(list);
          setLastUpdate(Date.now());
        })
        .catch(() => {
          // keep the last good series; REST error state is handled by the initial load
        });
    }, FALLBACK_POLL_MS);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [exchange, base, timeframe, reloadKey, candleStatus]);

  const getTicker = useCallback((coinBase: string) => tickers[coinBase], [tickers]);

  const value = useMemo<MarketDataValue>(
    () => ({
      exchange,
      exchangeLabel: getExchange(exchange).label,
      setExchange,
      symbol,
      timeframe,
      selectMarket,
      universe,
      universeStatus,
      candles,
      candleStatus,
      candleError,
      tickers,
      tickerStatus,
      tickerError,
      streamStatus,
      lastUpdate,
      retry,
      getTicker,
    }),
    [
      exchange,
      setExchange,
      symbol,
      timeframe,
      selectMarket,
      universe,
      universeStatus,
      candles,
      candleStatus,
      candleError,
      tickers,
      tickerStatus,
      tickerError,
      streamStatus,
      lastUpdate,
      retry,
      getTicker,
    ],
  );

  return <MarketDataContext.Provider value={value}>{children}</MarketDataContext.Provider>;
}

export function useMarketData(): MarketDataValue {
  const context = useContext(MarketDataContext);
  if (!context) throw new Error('useMarketData must be used inside MarketDataProvider');
  return context;
}
