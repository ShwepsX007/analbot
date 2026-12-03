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
import { getCoin } from '../data/coins';
import { getExchange } from '../data/exchanges';
import { describeError, fetchKlinesCached } from '../data/exchanges/client';
import { detectFormations, detectImbalance50 } from '../lib/candleFormations';
import { detectDivergences } from '../lib/indicators';
import { quickScanCoin, type CoinScanResult, type QuickScanToggles } from '../lib/quickScan';
import { divergenceVisible, formationVisible, imbalanceVisible } from '../lib/signals';
import {
  DEFAULT_FORMATION_SETTINGS,
  DEFAULT_IMBALANCE_SETTINGS,
  DEFAULT_SCAN_SETTINGS,
  TIMEFRAMES,
  type Candle,
  type Coin,
  type DivergenceSignal,
  type FormationSettings,
  type FormationSignal,
  type ImbalanceSettings,
  type ScanSettings,
  type Timeframe,
} from '../types';
import { useMarketData } from './MarketDataContext';

const QUICK_SCAN_KEY = 'analbot-quick-scanners';

function readQuickScanToggles(): QuickScanToggles {
  const fallback: QuickScanToggles = { divergence: true, formation: true, imbalance: true };
  try {
    const raw = window.localStorage.getItem(QUICK_SCAN_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<QuickScanToggles>;
    return {
      divergence: parsed.divergence ?? true,
      formation: parsed.formation ?? true,
      imbalance: parsed.imbalance ?? true,
    };
  } catch {
    return fallback;
  }
}

/** The three independent scanners of the terminal. */
type ScannerKind = 'divergence' | 'formation' | 'imbalance';
type RunningFlags = Record<ScannerKind, boolean>;

const IDLE_FLAGS: RunningFlags = { divergence: false, formation: false, imbalance: false };

interface TerminalContextValue {
  settings: ScanSettings;
  updateSettings: (patch: Partial<ScanSettings>) => void;
  signals: DivergenceSignal[];
  formationSettings: FormationSettings;
  updateFormationSettings: (patch: Partial<FormationSettings>) => void;
  formationSignals: FormationSignal[];
  imbalanceSettings: ImbalanceSettings;
  updateImbalanceSettings: (patch: Partial<ImbalanceSettings>) => void;
  imbalanceSignals: FormationSignal[];
  /** True while at least one scanner runs. */
  isScanning: boolean;
  divergenceRunning: boolean;
  formationRunning: boolean;
  imbalanceRunning: boolean;
  progress: number;
  scanMessage: string;
  scanError: string | null;
  scannedCount: number;
  totalChecks: number;
  pass: number;
  eligibleCoins: Coin[];
  eligibleFormationCoins: Coin[];
  eligibleImbalanceCoins: Coin[];
  hasUnseenSignals: boolean;
  hasUnseenFormations: boolean;
  hasUnseenImbalances: boolean;
  startDivergenceScan: () => void;
  stopDivergenceScan: () => void;
  startFormationScan: () => void;
  stopFormationScan: () => void;
  startImbalanceScan: () => void;
  stopImbalanceScan: () => void;
  startAllScanners: () => void;
  stopAllScanners: () => void;
  clearSignals: () => void;
  clearFormations: () => void;
  clearImbalances: () => void;
  markSignalsSeen: () => void;
  markFormationsSeen: () => void;
  markImbalancesSeen: () => void;
  selectedSignal: DivergenceSignal | null;
  selectedFormation: FormationSignal | null;
  selectedSymbol: string;
  selectedTimeframe: Timeframe;
  selectMarket: (symbol: string, timeframe?: Timeframe) => void;
  openSignal: (signal: DivergenceSignal) => void;
  openFormation: (formation: FormationSignal) => void;
  clearSelectedSignal: () => void;
  /** Automatic whole-history analysis of the open market. */
  coinScan: CoinScanResult | null;
  coinScanRunning: boolean;
  quickScanEnabled: QuickScanToggles;
  updateQuickScanEnabled: (patch: Partial<QuickScanToggles>) => void;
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

/** The sweep scanner runs while at least one sweep pattern is enabled with at least one timeframe. */
function formationScanActive(settings: FormationSettings): boolean {
  return (settings.lowSweep || settings.highSweep) && settings.timeframes.length > 0;
}

/** The imbalance scanner runs while at least one timeframe is selected. */
function imbalanceScanActive(settings: ImbalanceSettings): boolean {
  return settings.timeframes.length > 0;
}

/** Timeframes the running scanners have to cover: the union of the effective ones. */
function scanTimeframes(
  flags: { divActive: boolean; formActive: boolean; imbActive: boolean },
  settings: ScanSettings,
  formation: FormationSettings,
  imbalance: ImbalanceSettings,
): Timeframe[] {
  const active = new Set<Timeframe>();
  if (flags.divActive) for (const timeframe of settings.timeframes) active.add(timeframe);
  if (flags.formActive) for (const timeframe of formation.timeframes) active.add(timeframe);
  if (flags.imbActive) for (const timeframe of imbalance.timeframes) active.add(timeframe);
  return TIMEFRAMES.filter((timeframe) => active.has(timeframe));
}

/**
 * Structural settings that change *what* the pass must cover. When any of
 * them changes mid-pass, the task list is rebuilt immediately instead of
 * waiting for the pass to finish. Sliders and numeric inputs are deliberately
 * excluded: they only affect detection, not the task universe, and dragging
 * them must not restart the pass over and over. The running flags are part of
 * the signature: starting or stopping a scanner rebuilds the universe at once.
 */
function settingsSignature(
  settings: ScanSettings,
  formation: FormationSettings,
  imbalance: ImbalanceSettings,
  running: RunningFlags,
): string {
  return JSON.stringify([
    running,
    settings.timeframes,
    settings.regular,
    settings.hidden,
    formation.timeframes,
    formation.lowSweep,
    formation.highSweep,
    imbalance.timeframes,
  ]);
}

export function TerminalProvider({ children }: { children: ReactNode }) {
  const { exchange, tickers, symbol, timeframe, selectMarket: selectMarketData, universe, candles } = useMarketData();

  const [settings, setSettings] = useState<ScanSettings>(DEFAULT_SCAN_SETTINGS);
  const [formationSettings, setFormationSettings] = useState<FormationSettings>(DEFAULT_FORMATION_SETTINGS);
  const [imbalanceSettings, setImbalanceSettings] = useState<ImbalanceSettings>(DEFAULT_IMBALANCE_SETTINGS);
  const [signals, setSignals] = useState<DivergenceSignal[]>([]);
  const [formationSignals, setFormationSignals] = useState<FormationSignal[]>([]);
  const [imbalanceSignals, setImbalanceSignals] = useState<FormationSignal[]>([]);
  const [running, setRunning] = useState<RunningFlags>(IDLE_FLAGS);
  const [progress, setProgress] = useState(0);
  const [scanMessage, setScanMessage] = useState('Сканер готов к работе');
  const [scanError, setScanError] = useState<string | null>(null);
  const [scannedCount, setScannedCount] = useState(0);
  const [scanTotal, setScanTotal] = useState(0);
  const [pass, setPass] = useState(1);
  const [hasUnseenSignals, setHasUnseenSignals] = useState(false);
  const [hasUnseenFormations, setHasUnseenFormations] = useState(false);
  const [hasUnseenImbalances, setHasUnseenImbalances] = useState(false);
  const [selectedSignal, setSelectedSignal] = useState<DivergenceSignal | null>(null);
  const [selectedFormation, setSelectedFormation] = useState<FormationSignal | null>(null);
  /** Bumped on every loop start/stop; the loop exits when it no longer matches. */
  const loopRef = useRef(0);
  const loopActiveRef = useRef(false);
  const runningRef = useRef<RunningFlags>(IDLE_FLAGS);
  const settingsRef = useRef(settings);
  const formationSettingsRef = useRef(formationSettings);
  const imbalanceSettingsRef = useRef(imbalanceSettings);
  const tickersRef = useRef(tickers);
  const eligibleRef = useRef<Coin[]>([]);
  const eligibleFormationRef = useRef<Coin[]>([]);
  const eligibleImbalanceRef = useRef<Coin[]>([]);

  const isScanning = running.divergence || running.formation || running.imbalance;

  const eligibleCoins = useMemo(
    () => universe.filter((coin) => (tickers[coin.base]?.volume24h ?? 0) >= settings.minVolume),
    [universe, tickers, settings.minVolume],
  );

  const eligibleFormationCoins = useMemo(
    () => universe.filter((coin) => (tickers[coin.base]?.volume24h ?? 0) >= formationSettings.minVolume),
    [universe, tickers, formationSettings.minVolume],
  );

  const eligibleImbalanceCoins = useMemo(
    () => universe.filter((coin) => (tickers[coin.base]?.volume24h ?? 0) >= imbalanceSettings.minVolume),
    [universe, tickers, imbalanceSettings.minVolume],
  );

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    formationSettingsRef.current = formationSettings;
  }, [formationSettings]);

  useEffect(() => {
    imbalanceSettingsRef.current = imbalanceSettings;
  }, [imbalanceSettings]);

  useEffect(() => {
    tickersRef.current = tickers;
  }, [tickers]);

  useEffect(() => {
    eligibleRef.current = eligibleCoins;
  }, [eligibleCoins]);

  useEffect(() => {
    eligibleFormationRef.current = eligibleFormationCoins;
  }, [eligibleFormationCoins]);

  useEffect(() => {
    eligibleImbalanceRef.current = eligibleImbalanceCoins;
  }, [eligibleImbalanceCoins]);

  // Switching the exchange invalidates every signal found on the previous one.
  useEffect(() => {
    loopActiveRef.current = false;
    loopRef.current += 1;
    runningRef.current = IDLE_FLAGS;
    setRunning(IDLE_FLAGS);
    setSignals([]);
    setFormationSignals([]);
    setImbalanceSignals([]);
    setHasUnseenSignals(false);
    setHasUnseenFormations(false);
    setHasUnseenImbalances(false);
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

  const updateImbalanceSettings = useCallback((patch: Partial<ImbalanceSettings>) => {
    setImbalanceSettings((current) => ({ ...current, ...patch }));
  }, []);

  /** Invalidate the running loop and clear the running flags. */
  const finishLoop = useCallback((message: string) => {
    loopActiveRef.current = false;
    loopRef.current += 1;
    runningRef.current = IDLE_FLAGS;
    setRunning(IDLE_FLAGS);
    setScanMessage(message);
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

  const clearImbalances = useCallback(() => {
    setImbalanceSignals([]);
    setHasUnseenImbalances(false);
    setSelectedFormation(null);
    setProgress(0);
    setScannedCount(0);
    setScanError(null);
    setScanMessage('Сканер готов к работе');
  }, []);

  /**
   * Continuous background scan shared by all three scanners. One pass fetches
   * candles for every eligible contract of the union universe and runs only
   * the detectors whose scanner is currently running, then starts the next
   * pass until the last scanner is stopped.
   */
  const beginLoop = useCallback(() => {
    if (loopActiveRef.current) return;
    loopActiveRef.current = true;
    const session = loopRef.current + 1;
    loopRef.current = session;
    const exchangeLabel = getExchange(exchange).label;

    let passNumber = 1;
    setPass(1);
    setProgress(0);
    setScannedCount(0);

    const run = async () => {
      while (loopRef.current === session) {
        const activeSettings = settingsRef.current;
        const activeFormation = formationSettingsRef.current;
        const activeImbalance = imbalanceSettingsRef.current;
        const activeRunning = runningRef.current;
        const divActive = activeRunning.divergence && divergenceScanActive(activeSettings);
        const formActive = activeRunning.formation && formationScanActive(activeFormation);
        const imbActive = activeRunning.imbalance && imbalanceScanActive(activeImbalance);
        if (!divActive && !formActive && !imbActive) {
          finishLoop('Сканер выключен в настройках');
          return;
        }

        const timeframes = scanTimeframes(
          { divActive, formActive, imbActive },
          activeSettings,
          activeFormation,
          activeImbalance,
        );

        const divergenceCoins = new Set(eligibleRef.current.map((coin) => coin.symbol));
        const formationCoins = new Set(eligibleFormationRef.current.map((coin) => coin.symbol));
        const imbalanceCoins = new Set(eligibleImbalanceRef.current.map((coin) => coin.symbol));

        interface ScanTask {
          coin: Coin;
          timeframe: Timeframe;
          runDivergence: boolean;
          runFormation: boolean;
          runImbalance: boolean;
        }
        const coinPool = new Map<string, Coin>();
        for (const coin of [...eligibleRef.current, ...eligibleFormationRef.current, ...eligibleImbalanceRef.current]) {
          if (divergenceCoins.has(coin.symbol) || formationCoins.has(coin.symbol) || imbalanceCoins.has(coin.symbol)) {
            coinPool.set(coin.symbol, coin);
          }
        }
        const tasks: ScanTask[] = [];
        for (const coin of coinPool.values()) {
          for (const timeframe of timeframes) {
            const runDivergence = divActive && divergenceCoins.has(coin.symbol);
            const runFormation = formActive && formationCoins.has(coin.symbol);
            const runImbalance = imbActive && imbalanceCoins.has(coin.symbol);
            if (runDivergence || runFormation || runImbalance) {
              tasks.push({ coin, timeframe, runDivergence, runFormation, runImbalance });
            }
          }
        }

        if (tasks.length === 0) {
          finishLoop('Нет контрактов для сканирования');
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
        const passSignature = settingsSignature(activeSettings, activeFormation, activeImbalance, activeRunning);

        for (const task of tasks) {
          if (loopRef.current !== session) return;

          // Running flags / timeframe / type toggles changed mid-pass: rebuild
          // the task list with the new configuration right away.
          if (
            settingsSignature(
              settingsRef.current,
              formationSettingsRef.current,
              imbalanceSettingsRef.current,
              runningRef.current,
            ) !== passSignature
          ) {
            settingsChanged = true;
            break;
          }

          // Settings can change mid-pass: re-check this task against the live
          // configuration before spending a request on it.
          const liveSettings = settingsRef.current;
          const liveFormation = formationSettingsRef.current;
          const liveImbalance = imbalanceSettingsRef.current;
          const liveRunning = runningRef.current;
          const liveDiv = liveRunning.divergence && divergenceScanActive(liveSettings);
          const liveForm = liveRunning.formation && formationScanActive(liveFormation);
          const liveImb = liveRunning.imbalance && imbalanceScanActive(liveImbalance);
          if (!liveDiv && !liveForm && !liveImb) {
            // Every scanner was switched off — the pass is over by design.
            finishLoop('Сканер выключен в настройках');
            return;
          }
          const liveVolume = tickersRef.current[task.coin.base]?.volume24h ?? 0;
          const runDivergence =
            task.runDivergence &&
            liveDiv &&
            liveSettings.timeframes.includes(task.timeframe) &&
            liveVolume >= liveSettings.minVolume;
          const runFormation =
            task.runFormation &&
            liveForm &&
            liveFormation.timeframes.includes(task.timeframe) &&
            liveVolume >= liveFormation.minVolume;
          const runImbalance =
            task.runImbalance &&
            liveImb &&
            liveImbalance.timeframes.includes(task.timeframe) &&
            liveVolume >= liveImbalance.minVolume;

          if (!runDivergence && !runFormation && !runImbalance) {
            // Disabled mid-pass: skip without a request, keep progress moving.
            completed += 1;
            setScannedCount(completed);
            setProgress(Math.round((completed / tasks.length) * 100));
            continue;
          }

          setScanMessage(`Проход ${passNumber} · ${task.coin.base}/USDT · ${task.timeframe.toUpperCase()} · ${exchangeLabel}`);
          await wait(REQUEST_GAP_MS);
          if (loopRef.current !== session) return;

          let candles = null;
          try {
            candles = await fetchKlinesCached(exchange, task.coin.base, task.timeframe, { ttlMs: 45_000 });
          } catch (error) {
            failed += 1;
            if (failed === tasks.length) setScanError(describeError(error));
          }
          if (loopRef.current !== session) return;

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
            if (runImbalance) {
              const found = detectImbalance50(task.coin, task.timeframe, candles, liveImbalance, exchange, volume24h);
              if (found.length > 0) {
                foundCount += found.length;
                setImbalanceSignals((current) => mergeFormations(current, found));
                setHasUnseenImbalances(true);
              }
            }
          }

          completed += 1;
          setScannedCount(completed);
          setProgress(Math.round((completed / tasks.length) * 100));
        }

        if (loopRef.current !== session) return;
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
  }, [exchange, finishLoop]);

  /** Start (or keep running) one scanner; the shared loop picks it up live. */
  const startScanner = useCallback((kind: ScannerKind) => {
    const kindActive =
      kind === 'divergence'
        ? divergenceScanActive(settingsRef.current)
        : kind === 'formation'
          ? formationScanActive(formationSettingsRef.current)
          : imbalanceScanActive(imbalanceSettingsRef.current);
    if (!kindActive) return;
    if (
      eligibleRef.current.length === 0 &&
      eligibleFormationRef.current.length === 0 &&
      eligibleImbalanceRef.current.length === 0
    ) {
      setScanError('Нет контрактов для сканирования — дождитесь загрузки списка биржи.');
      return;
    }
    const updated = { ...runningRef.current, [kind]: true };
    runningRef.current = updated;
    setRunning(updated);
    setScanError(null);
    beginLoop();
  }, [beginLoop]);

  const startAllScanners = useCallback(() => {
    const divActive = divergenceScanActive(settingsRef.current);
    const formActive = formationScanActive(formationSettingsRef.current);
    const imbActive = imbalanceScanActive(imbalanceSettingsRef.current);
    if (!divActive && !formActive && !imbActive) return;
    if (
      eligibleRef.current.length === 0 &&
      eligibleFormationRef.current.length === 0 &&
      eligibleImbalanceRef.current.length === 0
    ) {
      setScanError('Нет контрактов для сканирования — дождитесь загрузки списка биржи.');
      return;
    }
    const updated: RunningFlags = { divergence: divActive, formation: formActive, imbalance: imbActive };
    runningRef.current = updated;
    setRunning(updated);
    setScanError(null);
    beginLoop();
  }, [beginLoop]);

  /** Stop one scanner; the loop keeps running while another one is active. */
  const stopScanner = useCallback((kind: ScannerKind) => {
    const updated = { ...runningRef.current, [kind]: false };
    runningRef.current = updated;
    setRunning(updated);
    if (!updated.divergence && !updated.formation && !updated.imbalance) {
      loopActiveRef.current = false;
      loopRef.current += 1;
      setScanMessage('Сканирование остановлено');
    }
  }, []);

  const stopAllScanners = useCallback(() => {
    loopActiveRef.current = false;
    loopRef.current += 1;
    runningRef.current = IDLE_FLAGS;
    setRunning(IDLE_FLAGS);
    setScanMessage('Сканирование остановлено');
  }, []);

  const startDivergenceScan = useCallback(() => startScanner('divergence'), [startScanner]);
  const stopDivergenceScan = useCallback(() => stopScanner('divergence'), [stopScanner]);
  const startFormationScan = useCallback(() => startScanner('formation'), [startScanner]);
  const stopFormationScan = useCallback(() => stopScanner('formation'), [stopScanner]);
  const startImbalanceScan = useCallback(() => startScanner('imbalance'), [startScanner]);
  const stopImbalanceScan = useCallback(() => stopScanner('imbalance'), [stopScanner]);

  const markSignalsSeen = useCallback(() => setHasUnseenSignals(false), []);
  const markFormationsSeen = useCallback(() => setHasUnseenFormations(false), []);
  const markImbalancesSeen = useCallback(() => setHasUnseenImbalances(false), []);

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

  /** Opens any formation-shaped signal on the chart — sweeps and imbalances alike. */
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

  /**
   * Coin quick scan: whenever a market is opened in the terminal (or its
   * candles/settings change), every enabled detector runs over the whole
   * loaded history of that coin — «показывать что было». Results live only
   * in the terminal panel and never mix with the scanner lists.
   */
  const [quickScanEnabled, setQuickScanEnabled] = useState<QuickScanToggles>(readQuickScanToggles);
  const [coinScan, setCoinScan] = useState<CoinScanResult | null>(null);
  const [coinScanRunning, setCoinScanRunning] = useState(false);
  const marketCandlesRef = useRef<Candle[] | null>(null);

  useEffect(() => {
    marketCandlesRef.current = candles;
  }, [candles]);

  const updateQuickScanEnabled = useCallback((patch: Partial<QuickScanToggles>) => {
    setQuickScanEnabled((current) => {
      const next = { ...current, ...patch };
      try {
        window.localStorage.setItem(QUICK_SCAN_KEY, JSON.stringify(next));
      } catch {
        // private mode etc. — the toggles simply won't persist
      }
      return next;
    });
  }, []);

  // Rescan when the market, the candle count (new bar), the toggles or the
  // scanner settings change. Intra-bar WebSocket ticks deliberately do not
  // restart the debounce, so a live chart never starves the analysis.
  const candleCount = candles?.length ?? 0;
  useEffect(() => {
    const anyEnabled = quickScanEnabled.divergence || quickScanEnabled.formation || quickScanEnabled.imbalance;
    const data = marketCandlesRef.current;
    if (!anyEnabled || !data || data.length < 20) {
      setCoinScan(null);
      setCoinScanRunning(false);
      return undefined;
    }

    let cancelled = false;
    setCoinScanRunning(true);
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const scanCandles = marketCandlesRef.current;
      if (!scanCandles || scanCandles.length < 20) {
        setCoinScanRunning(false);
        return;
      }
      const scanCoin = getCoin(symbol);
      const volume24h = tickersRef.current[scanCoin.base]?.volume24h ?? 0;
      const result = quickScanCoin(
        scanCoin,
        timeframe,
        scanCandles,
        settingsRef.current,
        formationSettingsRef.current,
        imbalanceSettingsRef.current,
        exchange,
        volume24h,
        quickScanEnabled,
      );
      if (!cancelled) {
        setCoinScan(result);
        setCoinScanRunning(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [symbol, timeframe, candleCount, quickScanEnabled, exchange, settings, formationSettings, imbalanceSettings]);

  /** Same task estimate the scan loop builds, for the "Проверок" counters. */
  const estimatedChecks = useMemo(() => {
    const divActive = divergenceScanActive(settings);
    const formActive = formationScanActive(formationSettings);
    const imbActive = imbalanceScanActive(imbalanceSettings);
    if (!divActive && !formActive && !imbActive) return 0;
    const timeframes = scanTimeframes(
      { divActive, formActive, imbActive },
      settings,
      formationSettings,
      imbalanceSettings,
    ).length;
    const pool = new Map<string, Coin>();
    if (divActive) for (const coin of eligibleCoins) pool.set(coin.symbol, coin);
    if (formActive) for (const coin of eligibleFormationCoins) pool.set(coin.symbol, coin);
    if (imbActive) for (const coin of eligibleImbalanceCoins) pool.set(coin.symbol, coin);
    return pool.size * timeframes;
  }, [settings, formationSettings, imbalanceSettings, eligibleCoins, eligibleFormationCoins, eligibleImbalanceCoins]);

  const totalChecks = isScanning ? scanTotal : estimatedChecks;

  // Idle tick so the freshness window keeps expiring even between passes.
  const [visibilityTick, setVisibilityTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setVisibilityTick((value) => value + 1), VISIBILITY_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  /**
   * The lists every consumer sees: only signals that match the live settings
   * of their own scanner (timeframe, type/pattern toggle, minimum volume,
   * freshness). Turning a timeframe or toggle off hides its signals
   * immediately; turning it back on brings the still-fresh ones back.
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
  const visibleImbalances = useMemo(
    () => imbalanceSignals.filter((signal) => imbalanceVisible(signal, imbalanceSettings)),
    [imbalanceSignals, imbalanceSettings, visibilityTick],
  );

  const value = useMemo(
    () => ({
      settings,
      updateSettings,
      signals: visibleSignals,
      formationSettings,
      updateFormationSettings,
      formationSignals: visibleFormations,
      imbalanceSettings,
      updateImbalanceSettings,
      imbalanceSignals: visibleImbalances,
      isScanning,
      divergenceRunning: running.divergence,
      formationRunning: running.formation,
      imbalanceRunning: running.imbalance,
      progress,
      scanMessage,
      scanError,
      scannedCount,
      totalChecks,
      pass,
      eligibleCoins,
      eligibleFormationCoins,
      eligibleImbalanceCoins,
      hasUnseenSignals,
      hasUnseenFormations,
      hasUnseenImbalances,
      startDivergenceScan,
      stopDivergenceScan,
      startFormationScan,
      stopFormationScan,
      startImbalanceScan,
      stopImbalanceScan,
      startAllScanners,
      stopAllScanners,
      clearSignals,
      clearFormations,
      clearImbalances,
      markSignalsSeen,
      markFormationsSeen,
      markImbalancesSeen,
      selectedSignal,
      selectedFormation,
      selectedSymbol: symbol,
      selectedTimeframe: timeframe,
      selectMarket,
      openSignal,
      openFormation,
      clearSelectedSignal,
      coinScan,
      coinScanRunning,
      quickScanEnabled,
      updateQuickScanEnabled,
    }),
    [
      settings,
      updateSettings,
      visibleSignals,
      formationSettings,
      updateFormationSettings,
      visibleFormations,
      imbalanceSettings,
      updateImbalanceSettings,
      visibleImbalances,
      isScanning,
      running,
      progress,
      scanMessage,
      scanError,
      scannedCount,
      totalChecks,
      pass,
      eligibleCoins,
      eligibleFormationCoins,
      eligibleImbalanceCoins,
      hasUnseenSignals,
      hasUnseenFormations,
      hasUnseenImbalances,
      startDivergenceScan,
      stopDivergenceScan,
      startFormationScan,
      stopFormationScan,
      startImbalanceScan,
      stopImbalanceScan,
      startAllScanners,
      stopAllScanners,
      clearSignals,
      clearFormations,
      clearImbalances,
      markSignalsSeen,
      markFormationsSeen,
      markImbalancesSeen,
      selectedSignal,
      selectedFormation,
      symbol,
      timeframe,
      selectMarket,
      openSignal,
      openFormation,
      clearSelectedSignal,
      coinScan,
      coinScanRunning,
      quickScanEnabled,
      updateQuickScanEnabled,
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