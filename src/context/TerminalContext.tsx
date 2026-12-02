import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { COINS, generateCandles } from '../data/market';
import { detectDivergences } from '../lib/indicators';
import {
  DEFAULT_SCAN_SETTINGS,
  type DivergenceSignal,
  type ScanSettings,
  type Timeframe,
} from '../types';

interface TerminalContextValue {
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
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export function TerminalProvider({ children }: { children: ReactNode }) {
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

  const totalChecks = useMemo(
    () => COINS.filter((coin) => coin.volume24h >= settings.minVolume).length * settings.timeframes.length,
    [settings.minVolume, settings.timeframes],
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

    const session = sessionRef.current + 1;
    sessionRef.current = session;
    setIsScanning(true);
    setProgress(0);
    setScannedCount(0);
    setSignals([]);
    setHasUnseenSignals(false);

    const coins = COINS.filter((coin) => coin.volume24h >= settings.minVolume);
    const tasks = coins.flatMap((coin) => settings.timeframes.map((timeframe) => ({ coin, timeframe })));
    let completed = 0;
    let foundCount = 0;

    for (const task of tasks) {
      if (sessionRef.current !== session) return;
      setScanMessage(`${task.coin.base}/USDT · ${task.timeframe.toUpperCase()}`);
      await wait(85 + Math.random() * 100);
      if (sessionRef.current !== session) return;

      const candles = generateCandles(task.coin.symbol, task.timeframe);
      const found = detectDivergences(task.coin, task.timeframe, candles, settings);
      if (found.length > 0) {
        foundCount += found.length;
        setSignals((current) => [...found, ...current].sort((a, b) => b.confidence - a.confidence));
        setHasUnseenSignals(true);
      }

      completed += 1;
      setScannedCount(completed);
      setProgress(tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 100);
    }

    if (sessionRef.current !== session) return;
    setIsScanning(false);
    setScanMessage(
      foundCount > 0
        ? `Готово · найдено сигналов: ${foundCount}`
        : 'Готово · совпадений не найдено',
    );
  }, [settings]);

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

export { wait };