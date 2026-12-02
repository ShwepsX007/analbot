import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { COINS } from '../data/market';
import { fetchCandles, fetchTickers } from '../data/exchanges/marketData';
import { detectDivergences } from '../lib/indicators';
import {
  DEFAULT_SCAN_SETTINGS,
  type DivergenceSignal,
  type ExchangeId,
  type MarketTicker,
  type ScanSettings,
  type Timeframe,
} from '../types';

type MarketStatus = 'loading' | 'online' | 'error';

interface TerminalContextValue {
  exchange: ExchangeId;
  setExchange: (exchange: ExchangeId) => void;
  tickers: Record<string, MarketTicker>;
  marketStatus: MarketStatus;
  marketError: string | null;
  refreshTickers: (force?: boolean) => void;
  settings: ScanSettings;
  updateSettings: (patch: Partial<ScanSettings>) => void;
  signals: DivergenceSignal[];
  isScanning: boolean;
  progress: number;
  scanMessage: string;
  scannedCount: number;
  totalChecks: number;
  hasUnseenSignals: boolean;
  startScan: () => void;
  stopScan: () => void;
  clearSignals: () => void;
  markSignalsSeen: () => void;
  selectedSignal: DivergenceSignal | null;
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  selectMarket: (symbol: string, timeframe?: Timeframe) => void;
  openSignal: (signal: DivergenceSignal) => void;
  clearSelectedSignal: () => void;
}

const TerminalContext = createContext<TerminalContextValue | null>(null);
const MARKET_SYMBOLS = COINS.map((coin) => coin.symbol);

export function TerminalProvider({ children }: { children: ReactNode }) {
  const [exchange, setExchangeState] = useState<ExchangeId>('binance');
  const [tickers, setTickers] = useState<Record<string, MarketTicker>>({});
  const [marketStatus, setMarketStatus] = useState<MarketStatus>('loading');
  const [marketError, setMarketError] = useState<string | null>(null);
  const [settings, setSettings] = useState<ScanSettings>(DEFAULT_SCAN_SETTINGS);
  const [signals, setSignals] = useState<DivergenceSignal[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scanMessage, setScanMessage] = useState('Сканер готов к работе');
  const [scannedCount, setScannedCount] = useState(0);
  const [hasUnseenSignals, setHasUnseenSignals] = useState(false);
  const [selectedSignal, setSelectedSignal] = useState<DivergenceSignal | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [selectedTimeframe, setSelectedTimeframe] = useState<Timeframe>('1h');
  const sessionRef = useRef(0);
  const tickerRequestRef = useRef(0);
  const tickersRef = useRef<Record<string, MarketTicker>>({});

  const refreshTickers = useCallback((force = false) => {
    const request = tickerRequestRef.current + 1;
    tickerRequestRef.current = request;
    if (Object.keys(tickersRef.current).length === 0) setMarketStatus('loading');

    fetchTickers(exchange, MARKET_SYMBOLS, force)
      .then((items) => {
        if (tickerRequestRef.current !== request) return;
        const next = Object.fromEntries(items.map((ticker) => [ticker.symbol, ticker]));
        tickersRef.current = next;
        setTickers(next);
        setMarketStatus('online');
        setMarketError(null);
      })
      .catch((error) => {
        if (tickerRequestRef.current !== request) return;
        setMarketStatus(Object.keys(tickersRef.current).length > 0 ? 'online' : 'error');
        setMarketError(error instanceof Error ? error.message : 'Не удалось получить рыночные данные');
      });
  }, [exchange]);

  useEffect(() => {
    refreshTickers(true);
    const timer = window.setInterval(() => refreshTickers(false), 15_000);
    return () => {
      tickerRequestRef.current += 1;
      window.clearInterval(timer);
    };
  }, [refreshTickers]);

  const setExchange = useCallback((nextExchange: ExchangeId) => {
    if (nextExchange === exchange) return;
    sessionRef.current += 1;
    tickerRequestRef.current += 1;
    tickersRef.current = {};
    setTickers({});
    setMarketStatus('loading');
    setMarketError(null);
    setSignals([]);
    setIsScanning(false);
    setProgress(0);
    setScannedCount(0);
    setScanMessage('Сканер готов к работе');
    setHasUnseenSignals(false);
    setSelectedSignal(null);
    setExchangeState(nextExchange);
  }, [exchange]);

  const totalChecks = useMemo(
    () => COINS.filter((coin) => (tickers[coin.symbol]?.quoteVolume24h ?? -1) >= settings.minVolume).length * settings.timeframes.length,
    [settings.minVolume, settings.timeframes, tickers],
  );

  const updateSettings = useCallback((patch: Partial<ScanSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const stopScan = useCallback(() => {
    sessionRef.current += 1;
    setIsScanning(false);
    setScanMessage('Сканирование остановлено');
  }, []);

  const startScan = useCallback(async () => {
    if (settings.timeframes.length === 0 || (!settings.regular && !settings.hidden)) return;

    const scanExchange = exchange;
    const session = sessionRef.current + 1;
    sessionRef.current = session;
    setIsScanning(true);
    setProgress(0);
    setScannedCount(0);
    setSignals([]);
    setHasUnseenSignals(false);
    setScanMessage('Загрузка объёмов торгов…');

    try {
      const tickerList = await fetchTickers(scanExchange, MARKET_SYMBOLS, true);
      if (sessionRef.current !== session) return;
      const tickerMap = new Map(tickerList.map((ticker) => [ticker.symbol, ticker]));
      const coins = COINS.filter((coin) => (tickerMap.get(coin.symbol)?.quoteVolume24h ?? 0) >= settings.minVolume);

      if (coins.length === 0) {
        setIsScanning(false);
        setScanMessage('Нет монет с заданным объёмом торгов');
        return;
      }

      const tasks = coins.flatMap((coin) => settings.timeframes.map((timeframe) => ({ coin, timeframe })));
      let cursor = 0;
      let completed = 0;
      let foundCount = 0;
      let failed = 0;

      const worker = async () => {
        while (true) {
          const index = cursor;
          cursor += 1;
          if (index >= tasks.length || sessionRef.current !== session) return;
          const task = tasks[index];
          setScanMessage(`${task.coin.base}/USDT · ${task.timeframe.toUpperCase()}`);

          try {
            const candles = await fetchCandles(scanExchange, task.coin.symbol, task.timeframe, 300);
            if (sessionRef.current !== session) return;
            const ticker = tickerMap.get(task.coin.symbol);
            const found = detectDivergences(
              scanExchange,
              task.coin,
              ticker?.quoteVolume24h ?? 0,
              task.timeframe,
              candles,
              settings,
            );
            if (found.length > 0) {
              foundCount += found.length;
              setSignals((current) => [...found, ...current].sort((a, b) => b.confidence - a.confidence));
              setHasUnseenSignals(true);
            }
          } catch {
            failed += 1;
          }

          completed += 1;
          setScannedCount(completed);
          setProgress(Math.round((completed / tasks.length) * 100));
        }
      };

      await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, () => worker()));
      if (sessionRef.current !== session) return;
      setIsScanning(false);
      setScanMessage(
        `Готово · сигналов: ${foundCount}${failed > 0 ? ` · ошибок: ${failed}` : ''}`,
      );
    } catch (error) {
      if (sessionRef.current !== session) return;
      setIsScanning(false);
      setScanMessage(`Ошибка данных: ${error instanceof Error ? error.message : 'биржа недоступна'}`);
    }
  }, [exchange, settings]);

  const clearSignals = useCallback(() => {
    setSignals([]);
    setHasUnseenSignals(false);
    setProgress(0);
    setScannedCount(0);
    setScanMessage('Сканер готов к работе');
  }, []);

  const markSignalsSeen = useCallback(() => setHasUnseenSignals(false), []);

  const selectMarket = useCallback((symbol: string, timeframe?: Timeframe) => {
    setSelectedSymbol(symbol);
    if (timeframe) setSelectedTimeframe(timeframe);
    setSelectedSignal(null);
  }, []);

  const openSignal = useCallback((signal: DivergenceSignal) => {
    setSelectedSignal(signal);
    setSelectedSymbol(signal.symbol);
    setSelectedTimeframe(signal.timeframe);
    setHasUnseenSignals(false);
  }, []);

  const clearSelectedSignal = useCallback(() => setSelectedSignal(null), []);

  const value = useMemo(
    () => ({
      exchange,
      setExchange,
      tickers,
      marketStatus,
      marketError,
      refreshTickers,
      settings,
      updateSettings,
      signals,
      isScanning,
      progress,
      scanMessage,
      scannedCount,
      totalChecks,
      hasUnseenSignals,
      startScan,
      stopScan,
      clearSignals,
      markSignalsSeen,
      selectedSignal,
      selectedSymbol,
      selectedTimeframe,
      selectMarket,
      openSignal,
      clearSelectedSignal,
    }),
    [
      exchange,
      setExchange,
      tickers,
      marketStatus,
      marketError,
      refreshTickers,
      settings,
      updateSettings,
      signals,
      isScanning,
      progress,
      scanMessage,
      scannedCount,
      totalChecks,
      hasUnseenSignals,
      startScan,
      stopScan,
      clearSignals,
      markSignalsSeen,
      selectedSignal,
      selectedSymbol,
      selectedTimeframe,
      selectMarket,
      openSignal,
      clearSelectedSignal,
    ],
  );

  return <TerminalContext.Provider value={value}>{children}</TerminalContext.Provider>;
}

export function useTerminal(): TerminalContextValue {
  const context = useContext(TerminalContext);
  if (!context) throw new Error('useTerminal must be used inside TerminalProvider');
  return context;
}
