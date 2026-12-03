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
import { detectFormations } from '../lib/candleFormations';
import { detectDivergences } from '../lib/indicators';
import { divergenceVisible, formationVisible } from '../lib/signals';
import {
  DEFAULT_FORMATION_SETTINGS,
  DEFAULT_SCAN_SETTINGS,
  TIMEFRAMES,
  type Coin,
  type DivergenceSignal,
  type FormationSettings,
  type FormationSignal,
  type ScanSettings,
  type Timeframe,
} from '../types';
import { useMarketData } from './MarketDataContext';

interface TerminalContextValue {
  settings: ScanSettings;
  updateSettings: (patch: Partial<ScanSettings>) => void;
  signals: DivergenceSignal[];
  formationSettings: FormationSettings;
  updateFormationSettings: (patch: Partial<FormationSettings>) => void;
  formationSignals: FormationSignal[];
  isScanning: boolean;
  progress: number;
  scanMessage: string;
  scanError: string | null;
  scannedCount: number;
  totalChecks: number;
  pass: number;
  eligibleCoins: Coin[];
  eligibleFormationCoins: Coin[];
  hasUnseenSignals: boolean;
  hasUnseenFormations: boolean;
  startScan: () => void;
  stopScan: () => void;
  clearSignals: () => void;
  clearFormations: () => void;
  markSignalsSeen: () => void;
  markFormationsSeen: () => void;
  selectedSignal: DivergenceSignal | null;
  selectedFormation: FormationSignal | null;
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  selectMarket: (symbol: string, timeframe?: Timeframe) => void;
  openSignal: (signal: DivergenceSignal) => void;
  openFormation: (formation: FormationSignal) => void;
  clearSelectedSignal: () => void;
}

const TerminalContext = createContext<TerminalContextValue | null>(null);
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
/** Small pause between REST calls so a long background pass stays polite. */
const REQUEST_GAP_MS = 70;
/** Pause between full passes over the whole exchange. */
const PASS_PAUSE_MS = 4000;
const MAX_SIGNALS = 300;
/** Idle refresh tick: stale signals disappear from the lists without a rescan. */
const VISIBILITY_TICK_MS = 15_000;

interface Scored {
  id: string;
  score: number;
}

function mergeScored<T extends Scored>(
  current: T[],
  found: T[],
  comparator: (a: T, b: T) => number,
): T[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of found) {
    const existing = byId.get(item.id);
    if (!existing || item.score > existing.score) byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(comparator).slice(0, MAX_SIGNALS);
}

function mergeSignals(current: DivergenceSignal[], found: DivergenceSignal[]): DivergenceSignal[] {
  return mergeScored(current, found, (a, b) => b.score - a.score || b.endTime - a.endTime);
}

function mergeFormations(current: FormationSignal[], found: FormationSignal[]): FormationSignal[] {
  return mergeScored(current, found, (a, b) => b.score - a.score || b.candleTime - a.candleTime);
}

/** True while at least one divergence type is enabled with at least one timeframe. */
function divergenceScanActive(settings: ScanSettings): boolean {
  return (settings.regular || settings.hidden) && settings.timeframes.length > 0;
}

/** The formation scanner runs while at least one pattern is enabled with at least one timeframe. */
function formationScanActive(settings: FormationSettings): boolean {
  return (settings.lowSweep || settings.highSweep || settings.imbalance50) && settings.timeframes.length > 0;
}

/**
 * Structural settings that change *what* the pass must cover. When any of
 * them changes mid-pass, the task list is rebuilt immediately instead of
 * waiting for the pass to finish. Sliders and numeric inputs are deliberately
 * excluded: they only affect detection, not the task universe, and dragging
 * them must not restart the pass over and over.
 */
function settingsSignature(settings: ScanSettings, formation: FormationSettings): string {
  return JSON.stringify([
    settings.timeframes,
    settings.regular,
    settings.hidden,
    formation.timeframes,
    formation.lowSweep,
    formation.highSweep,
    formation.imbalance50,
  ]);
}

/** Timeframes the running scanner has to cover: the union of both scanners. */
function activeTimeframes(settings: ScanSettings, formation: FormationSettings): Timeframe[] {
  const active = new Set<Timeframe>();
  if (divergenceScanActive(settings)) {
    for (const timeframe of settings.timeframes) active.add(timeframe);
  }
  if (formationScanActive(formation)) {
    for (const timeframe of formation.timeframes) active.add(timeframe);
  }
  return TIMEFRAMES.filter((timeframe) => active.has(timeframe));
}

export function TerminalProvider({ children }: { children: ReactNode }) {
  const { exchange, tickers, symbol, timeframe, selectMarket: selectMarketData, universe } = useMarketData();

  const [settings, setSettings] = useState<ScanSettings>(DEFAULT_SCAN_SETTINGS);
  const [formationSettings, setFormationSettings] = useState<FormationSettings>(DEFAULT_FORMATION_SETTINGS);
  const [signals, setSignals] = useState<DivergenceSignal[]>([]);
  const [formationSignals, setFormationSignals] = useState<FormationSignal[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [scanMessage, setScanMessage] = useState('Сканер готов к работе');
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedCount, setScannedCount] = useState(0);
  const [scanTotal, setScanTotal] = useState(0);
  const [pass, setPass] = useState(1);
  const [hasUnseenSignals, setHasUnseenSignals] = useState(false);
  const [hasUnseenFormations, setHasUnseenFormations] = useState(false);
  const [selectedSignal, setSelectedSignal] = useState<DivergenceSignal | null>(null);
  const [selectedFormation, setSelectedFormation] = useState<FormationSignal | null>(null);
  const sessionRef = useRef(0);
  const settingsRef = useRef(settings);
  const formationSettingsRef = useRef(formationSettings);
  const tickersRef = useRef(tickers);
  const eligibleRef = useRef<Coin[]>([]);
  const eligibleFormationRef = useRef<Coin[]>([]);

  const eligibleCoins = useMemo(
    () => universe.filter((coin) => (tickers[coin.base]?.volume24h ?? 0) >= settings.minVolume),
    [universe, tickers, settings.minVolume],
  );

  const eligibleFormationCoins = useMemo(
    () => universe.filter((coin) => (tickers[coin.base]?.volume24h ?? 0) >= formationSettings.minVolume),
    [universe, tickers, formationSettings.minVolume],
  );

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    formationSettingsRef.current = formationSettings;
  }, [formationSettings]);

  useEffect(() => {
    tickersRef.current = tickers;
  }, [tickers]);

  useEffect(() => {
    eligibleRef.current = eligibleCoins;
  }, [eligibleCoins]);

  useEffect(() => {
    eligibleFormationRef.current = eligibleFormationCoins;
  }, [eligibleFormationCoins]);

  // Switching the exchange invalidates every signal found on the previous one.
  useEffect(() => {
    sessionRef.current += 1;
    setIsScanning(false);
    setSignals([]);
    setFormationSignals([]);
    setHasUnseenSignals(false);
    setHasUnseenFormations(false);
    setSelectedSignal(null);
    setSelectedFormation(null);
    setProgress(0);
    setScannedCount(0);
    setPass(1);
    setScanError(null);
    setScanMessage('Сканер готов к работе');
  }, [exchange]);

  const updateSettings = useCallback((patch: Partial<ScanSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const updateFormationSettings = useCallback((patch: Partial<FormationSettings>) => {
    setFormationSettings((current) => ({ ...current, ...patch }));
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

  const clearFormations = useCallback(() => {
    setFormationSignals([]);
    setHasUnseenFormations(false);
    setSelectedFormation(null);
    setProgress(0);
    setScannedCount(0);
    setScanError(null);
    setScanMessage('Сканер готов к работе');
  }, []);

  /**
   * Continuous background scan: one pass fetches candles for every eligible
   * contract of the exchange and runs both detectors on the same data
   * (divergences and candle formations), then starts the next pass until the
   * user presses "Остановить".
   */
  const startScan = useCallback(() => {
    const currentSettings = settingsRef.current;
    const currentFormation = formationSettingsRef.current;
    const divergenceActive = divergenceScanActive(currentSettings);
    const formationActive = formationScanActive(currentFormation);
    if (!divergenceActive && !formationActive) return;
    if (eligibleRef.current.length === 0 && eligibleFormationRef.current.length === 0) {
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
    setHasUnseenFormations(false);

    let passNumber = 1;
    setPass(1);

    const run = async () => {
      while (sessionRef.current === session) {
        const activeSettings = settingsRef.current;
        const activeFormation = formationSettingsRef.current;
        const divActive = divergenceScanActive(activeSettings);
        const formActive = formationScanActive(activeFormation);
        const timeframes = activeTimeframes(activeSettings, activeFormation);

        const divergenceCoins = new Set(eligibleRef.current.map((coin) => coin.symbol));
        const formationCoins = new Set(eligibleFormationRef.current.map((coin) => coin.symbol));
        const coinPool = Array.from(
          new Map([...eligibleRef.current, ...eligibleFormationRef.current].map((coin) => [coin.symbol, coin])).values(),
        );

        interface ScanTask {
          coin: Coin;
          timeframe: Timeframe;
          runDivergence: boolean;
          runFormation: boolean;
        }
        const tasks: ScanTask[] = [];
        for (const coin of coinPool) {
          for (const timeframe of timeframes) {
            const runDivergence = divActive && divergenceCoins.has(coin.symbol);
            const runFormation = formActive && formationCoins.has(coin.symbol);
            if (runDivergence || runFormation) tasks.push({ coin, timeframe, runDivergence, runFormation });
          }
        }

        if (tasks.length === 0) {
          setIsScanning(false);
          setScanMessage(
            divActive || formActive
              ? 'Нет контрактов для сканирования'
              : 'Сканер выключен в настройках',
          );
          return;
        }

        setPass(passNumber);
        setScanTotal(tasks.length);
        setScannedCount(0);
        setProgress(0);

        let completed = 0;
        let foundCount = 0;
        let failed = 0;
        let settingsChanged = false;
        const passSignature = settingsSignature(activeSettings, activeFormation);
        const exchangeLabel = getExchange(exchange).label;

        for (const task of tasks) {
          if (sessionRef.current !== session) return;

          // Timeframes/type toggles changed mid-pass: rebuild the task list
          // with the new configuration right away, without a pass pause.
          if (settingsSignature(settingsRef.current, formationSettingsRef.current) !== passSignature) {
            settingsChanged = true;
            break;
          }

          // Settings can change mid-pass: re-check this task against the live
          // configuration before spending a request on it.
          const liveSettings = settingsRef.current;
          const liveFormation = formationSettingsRef.current;
          if (!divergenceScanActive(liveSettings) && !formationScanActive(liveFormation)) {
            // Both scanners were switched off — the pass is over by design.
            setIsScanning(false);
            setScanMessage('Сканер выключен в настройках');
            return;
          }
          const liveVolume = tickersRef.current[task.coin.base]?.volume24h ?? 0;
          const runDivergence =
            task.runDivergence &&
            divergenceScanActive(liveSettings) &&
            liveSettings.timeframes.includes(task.timeframe) &&
            liveVolume >= liveSettings.minVolume;
          const runFormation =
            task.runFormation &&
            formationScanActive(liveFormation) &&
            liveFormation.timeframes.includes(task.timeframe) &&
            liveVolume >= liveFormation.minVolume;

          if (!runDivergence && !runFormation) {
            // Disabled mid-pass: skip without a request, keep progress moving.
            completed += 1;
            setScannedCount(completed);
            setProgress(Math.round((completed / tasks.length) * 100));
            continue;
          }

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
            if (runDivergence) {
              const found = detectDivergences(task.coin, task.timeframe, candles, liveSettings, exchange, volume24h);
              if (found.length > 0) {
                foundCount += found.length;
                setSignals((current) => mergeSignals(current, found));
                setHasUnseenSignals(true);
              }
            }
            if (runFormation) {
              const found = detectFormations(task.coin, task.timeframe, candles, liveFormation, exchange, volume24h);
              if (found.length > 0) {
                foundCount += found.length;
                setFormationSignals((current) => mergeFormations(current, found));
                setHasUnseenFormations(true);
              }
            }
          }

          completed += 1;
          setScannedCount(completed);
          setProgress(Math.round((completed / tasks.length) * 100));
        }

        if (sessionRef.current !== session) return;
        if (settingsChanged) {
          // Jump straight to the next pass built from the new settings.
          continue;
        }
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
  }, [exchange]);

  const markSignalsSeen = useCallback(() => setHasUnseenSignals(false), []);
  const markFormationsSeen = useCallback(() => setHasUnseenFormations(false), []);

  const selectMarket = useCallback(
    (nextSymbol: string, nextTimeframe?: Timeframe) => {
      selectMarketData(nextSymbol, nextTimeframe);
      setSelectedSignal(null);
      setSelectedFormation(null);
    },
    [selectMarketData],
  );

  const openSignal = useCallback(
    (signal: DivergenceSignal) => {
      selectMarketData(signal.symbol, signal.timeframe);
      setSelectedSignal(signal);
      setSelectedFormation(null);
      setHasUnseenSignals(false);
    },
    [selectMarketData],
  );

  const openFormation = useCallback(
    (formation: FormationSignal) => {
      selectMarketData(formation.symbol, formation.timeframe);
      setSelectedFormation(formation);
      setSelectedSignal(null);
      setHasUnseenFormations(false);
    },
    [selectMarketData],
  );

  const clearSelectedSignal = useCallback(() => {
    setSelectedSignal(null);
    setSelectedFormation(null);
  }, []);

  /** Same task estimate the scan loop builds, for the "Проверок" counters. */
  const estimatedChecks = useMemo(() => {
    const divActive = divergenceScanActive(settings);
    const formActive = formationScanActive(formationSettings);
    if (!divActive && !formActive) return 0;
    const timeframes = activeTimeframes(settings, formationSettings).length;
    const pool = new Map<string, Coin>();
    if (divActive) for (const coin of eligibleCoins) pool.set(coin.symbol, coin);
    if (formActive) for (const coin of eligibleFormationCoins) pool.set(coin.symbol, coin);
    return pool.size * timeframes;
  }, [settings, formationSettings, eligibleCoins, eligibleFormationCoins]);

  const totalChecks = isScanning ? scanTotal : estimatedChecks;

  // Idle tick so the freshness window keeps expiring even between passes.
  const [visibilityTick, setVisibilityTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setVisibilityTick((value) => value + 1), VISIBILITY_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  /**
   * The lists every consumer sees: only signals that match the live scanner
   * settings (timeframe, type/pattern toggle, minimum volume, freshness).
   * Turning a timeframe or toggle off hides its signals immediately; turning
   * it back on brings the still-fresh ones back without a rescan.
   */
  const visibleSignals = useMemo(
    () => signals.filter((signal) => divergenceVisible(signal, settings)),
    // visibilityTick re-evaluates Date.now() inside the filter on the idle timer.
    [signals, settings, visibilityTick],
  );
  const visibleFormations = useMemo(
    () => formationSignals.filter((formation) => formationVisible(formation, formationSettings)),
    [formationSignals, formationSettings, visibilityTick],
  );

  const value = useMemo(
    () => ({
      settings,
      updateSettings,
      signals: visibleSignals,
      formationSettings,
      updateFormationSettings,
      formationSignals: visibleFormations,
      isScanning,
      progress,
      scanMessage,
      scanError,
      scannedCount,
      totalChecks,
      pass,
      eligibleCoins,
      eligibleFormationCoins,
      hasUnseenSignals,
      hasUnseenFormations,
      startScan,
      stopScan,
      clearSignals,
      clearFormations,
      markSignalsSeen,
      markFormationsSeen,
      selectedSignal,
      selectedFormation,
      selectedSymbol: symbol,
      selectedTimeframe: timeframe,
      selectMarket,
      openSignal,
      openFormation,
      clearSelectedSignal,
    }),
    [
      settings,
      updateSettings,
      visibleSignals,
      formationSettings,
      updateFormationSettings,
      visibleFormations,
      isScanning,
      progress,
      scanMessage,
      scanError,
      scannedCount,
      totalChecks,
      pass,
      eligibleCoins,
      eligibleFormationCoins,
      hasUnseenSignals,
      hasUnseenFormations,
      startScan,
      stopScan,
      clearSignals,
      clearFormations,
      markSignalsSeen,
      markFormationsSeen,
      selectedSignal,
      selectedFormation,
      symbol,
      timeframe,
      selectMarket,
      openSignal,
      openFormation,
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
