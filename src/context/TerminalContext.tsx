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
import { getExchange } from '../data/exchanges';
import { describeError, fetchKlinesCached } from '../data/exchanges/client';
import { detectDivergences } from '../lib/indicators';
import {
  DEFAULT_SCAN_SETTINGS,
  type Coin,
  type DivergenceSignal,
  type ScanSettings,
  type Timeframe,
} from '../types';
import { useMarketData } from './MarketDataContext';

interface TerminalContextValue {
  settings: ScanSettings;
  updateSettings: (patch: Partial<ScanSettings>) => void;
  signals: DivergenceSignal[];
  isScanning: boolean;
  progress: number;
  scanMessage: string;
  scanError: string | null;
  scannedCount: number;
  totalChecks: number;
  pass: number;
  eligibleCoins: Coin[];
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
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
/** Small pause between REST calls so a long background pass stays polite. */
const REQUEST_GAP_MS = 70;
/** Pause between full passes over the whole exchange. */
const PASS_PAUSE_MS = 4000;
const MAX_SIGNALS = 300;

function mergeSignals(current: DivergenceSignal[], found: DivergenceSignal[]): DivergenceSignal[] {
  const byId = new Map(current.map((signal) => [signal.id, signal]));
  for (const signal of found) {
    const existing = byId.get(signal.id);
    if (!existing || signal.score > existing.score) byId.set(signal.id, signal);
  }
  return Array.from(byId.values())
    .sort((a, b) => b.score - a.score || b.endTime - a.endTime)
    .slice(0, MAX_SIGNALS);
}

export function TerminalProvider({ children }: { children: ReactNode }) {
  const { exchange, tickers, symbol, timeframe, selectMarket: selectMarketData, universe } = useMarketData();

  const [settings, setSettings] = useState<ScanSettings>(DEFAULT_SCAN_SETTINGS);
  const [signals, setSignals] = useState<DivergenceSignal[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scanMessage, setScanMessage] = useState('Сканер готов к работе');
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedCount, setScannedCount] = useState(0);
  const [scanTotal, setScanTotal] = useState(0);
  const [pass, setPass] = useState(1);
  const [hasUnseenSignals, setHasUnseenSignals] = useState(false);
  const [selectedSignal, setSelectedSignal] = useState<DivergenceSignal | null>(null);
  const sessionRef = useRef(0);
  const settingsRef = useRef(settings);
  const tickersRef = useRef(tickers);
  const eligibleRef = useRef<Coin[]>([]);

  const eligibleCoins = useMemo(
    () => universe.filter((coin) => (tickers[coin.base]?.volume24h ?? 0) >= settings.minVolume),
    [universe, tickers, settings.minVolume],
  );

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    tickersRef.current = tickers;
  }, [tickers]);

  useEffect(() => {
    eligibleRef.current = eligibleCoins;
  }, [eligibleCoins]);

  // Switching the exchange invalidates every signal found on the previous one.
  useEffect(() => {
    sessionRef.current += 1;
    setIsScanning(false);
    setSignals([]);
    setHasUnseenSignals(false);
    setSelectedSignal(null);
    setProgress(0);
    setScannedCount(0);
    setPass(1);
    setScanError(null);
    setScanMessage('Сканер готов к работе');
  }, [exchange]);

  const updateSettings = useCallback((patch: Partial<ScanSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const stopScan = useCallback(() => {
    sessionRef.current += 1;
    setIsScanning(false);
    setScanMessage('Сканирование остановлено');
  }, []);

  const clearSignals = useCallback(() => {
    setSignals([]);
    setHasUnseenSignals(false);
    setSelectedSignal(null);
    setProgress(0);
    setScannedCount(0);
    setScanError(null);
    setScanMessage('Сканер готов к работе');
  }, []);

  /**
   * Continuous background scan: walks every eligible contract of the exchange,
   * then starts the next pass until the user presses "Остановить".
   */
  const startScan = useCallback(() => {
    if (settings.timeframes.length === 0 || (!settings.regular && !settings.hidden)) return;
    if (eligibleCoins.length === 0) {
      setScanError('Нет контрактов для сканирования — дождитесь загрузки списка биржи.');
      return;
    }

    const session = sessionRef.current + 1;
    sessionRef.current = session;
    setIsScanning(true);
    setScanError(null);
    setProgress(0);
    setScannedCount(0);
    setHasUnseenSignals(false);

    let passNumber = 1;
    setPass(1);

    const run = async () => {
      while (sessionRef.current === session) {
        const currentSettings = settingsRef.current;
        const coins = eligibleRef.current;
        const tasks = coins.flatMap((coin) =>
          currentSettings.timeframes.map((scanTimeframe) => ({ coin, timeframe: scanTimeframe })),
        );
        if (tasks.length === 0) {
          setIsScanning(false);
          setScanMessage('Нет контрактов для сканирования');
          return;
        }

        setPass(passNumber);
        setScanTotal(tasks.length);
        setScannedCount(0);
        setProgress(0);

        let completed = 0;
        let foundCount = 0;
        let failed = 0;
        const exchangeLabel = getExchange(exchange).label;

        for (const task of tasks) {
          if (sessionRef.current !== session) return;
          setScanMessage(`Проход ${passNumber} · ${task.coin.base}/USDT · ${task.timeframe.toUpperCase()} · ${exchangeLabel}`);
          await wait(REQUEST_GAP_MS);
          if (sessionRef.current !== session) return;

          let candles = null;
          try {
            candles = await fetchKlinesCached(exchange, task.coin.base, task.timeframe, { ttlMs: 45_000 });
          } catch (error) {
            failed += 1;
            if (failed === tasks.length) setScanError(describeError(error));
          }
          if (sessionRef.current !== session) return;

          if (candles) {
            const volume24h = tickersRef.current[task.coin.base]?.volume24h ?? 0;
            const found = detectDivergences(task.coin, task.timeframe, candles, currentSettings, exchange, volume24h);
            if (found.length > 0) {
              foundCount += found.length;
              setSignals((current) => mergeSignals(current, found));
              setHasUnseenSignals(true);
            }
          }

          completed += 1;
          setScannedCount(completed);
          setProgress(Math.round((completed / tasks.length) * 100));
        }

        if (sessionRef.current !== session) return;
        setScanMessage(
          failed === tasks.length
            ? `Проход ${passNumber} · данные биржи недоступны`
            : `Проход ${passNumber} завершён · сигналов: ${foundCount}`,
        );
        passNumber += 1;
        await wait(PASS_PAUSE_MS);
      }
    };

    void run();
  }, [settings, eligibleCoins.length, exchange]);

  const markSignalsSeen = useCallback(() => setHasUnseenSignals(false), []);

  const selectMarket = useCallback(
    (nextSymbol: string, nextTimeframe?: Timeframe) => {
      selectMarketData(nextSymbol, nextTimeframe);
      setSelectedSignal(null);
    },
    [selectMarketData],
  );

  const openSignal = useCallback(
    (signal: DivergenceSignal) => {
      selectMarketData(signal.symbol, signal.timeframe);
      setSelectedSignal(signal);
      setHasUnseenSignals(false);
    },
    [selectMarketData],
  );

  const clearSelectedSignal = useCallback(() => setSelectedSignal(null), []);

  const totalChecks = isScanning ? scanTotal : eligibleCoins.length * settings.timeframes.length;

  const value = useMemo(
    () => ({
      settings,
      updateSettings,
      signals,
      isScanning,
      progress,
      scanMessage,
      scanError,
      scannedCount,
      totalChecks,
      pass,
      eligibleCoins,
      hasUnseenSignals,
      startScan,
      stopScan,
      clearSignals,
      markSignalsSeen,
      selectedSignal,
      selectedSymbol: symbol,
      selectedTimeframe: timeframe,
      selectMarket,
      openSignal,
      clearSelectedSignal,
    }),
    [
      settings,
      updateSettings,
      signals,
      isScanning,
      progress,
      scanMessage,
      scanError,
      scannedCount,
      totalChecks,
      pass,
      eligibleCoins,
      hasUnseenSignals,
      startScan,
      stopScan,
      clearSignals,
      markSignalsSeen,
      selectedSignal,
      symbol,
      timeframe,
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

export { wait };
