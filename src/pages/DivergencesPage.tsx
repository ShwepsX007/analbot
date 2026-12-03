import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock3,
  Crosshair,
  Database,
  Gauge,
  History,
  ListFilter,
  Play,
  Radar,
  RotateCcw,
  ScanSearch,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
  TrendingDown,
  TrendingUp,
  Waves,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import DataErrorPanel from '../components/DataErrorPanel';
import ExchangeBadge from '../components/ExchangeBadge';
import ExchangeSwitcher from '../components/ExchangeSwitcher';
import SignalBadge, { CoinIcon, ScoreMeter } from '../components/SignalBadge';
import { useMarketData } from '../context/MarketDataContext';
import { useTerminal } from '../context/TerminalContext';
import { getCoin } from '../data/coins';
import { ageInBars, barsAgoLabel, isFreshSignal } from '../lib/signals';
import {
  DEFAULT_SCAN_SETTINGS,
  TIMEFRAMES,
  divergenceLabel,
  formatPrice,
  formatVolume,
  type DivergenceSignal,
  type Timeframe,
} from '../types';

function timeAgo(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'только что';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} мин назад`;
  return `${Math.floor(minutes / 60)} ч назад`;
}

function SignalResultCard({ signal, onOpen }: { signal: DivergenceSignal; onOpen: () => void }) {
  const coin = getCoin(signal.symbol);
  const bullish = signal.direction === 'bullish';
  return (
    <article className={`signal-result-card ${signal.direction}`} onClick={onOpen}>
      <div className="signal-result-top">
        <div className="signal-result-coin">
          <CoinIcon base={coin.base} color={coin.color} size={34} />
          <div><b>{coin.base}<small>/USDT</small></b><span>{coin.name}</span></div>
        </div>
        <div className="signal-result-meta">
          <ExchangeBadge id={signal.exchange} />
          <span className="tf-badge">{signal.timeframe.toUpperCase()}</span>
          <small>{timeAgo(signal.detectedAt)}</small>
        </div>
      </div>
      <div className="signal-result-type">
        <SignalBadge signal={signal} />
        <span className={`direction-caption ${signal.direction}`}>{bullish ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{barsAgoLabel(ageInBars(signal.endTime, signal.timeframe))}</span>
      </div>
      <div className="divergence-mini-chart">
        <div className="mini-chart-labels"><span>Цена</span><span>RSI</span></div>
        <svg viewBox="0 0 260 88" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={`fade-${signal.id}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor={bullish ? '#27d9ae' : '#fb7185'} stopOpacity="0.15" />
              <stop offset="1" stopColor={bullish ? '#27d9ae' : '#fb7185'} stopOpacity="0.8" />
            </linearGradient>
          </defs>
          <path className="mini-grid" d="M0 22H260 M0 66H260" />
          <path
            d={bullish ? 'M4 20 C35 23, 45 38, 74 40 S112 28, 135 38 S170 68, 254 62' : 'M4 65 C35 60, 48 48, 76 46 S113 58, 135 43 S180 19, 254 23'}
            className="mini-price-line"
          />
          <path
            d={bullish ? 'M4 66 C42 61, 50 50, 78 52 S117 54, 139 48 S182 38, 254 30' : 'M4 27 C40 31, 52 39, 78 36 S115 26, 139 36 S181 48, 254 56'}
            className={`mini-rsi-line ${signal.direction}`}
          />
          {[74, 254].map((x, index) => (
            <circle key={x} cx={x} cy={(bullish ? [40, 62] : [46, 23])[index]} r="3.5" className={`mini-point ${signal.direction}`} />
          ))}
        </svg>
        <div className="mini-chart-values">
          <span>{formatPrice(signal.priceStart)} → <b>{formatPrice(signal.priceEnd)}</b></span>
          <span>RSI {signal.rsiStart.toFixed(1)} → <b>{signal.rsiEnd.toFixed(1)}</b></span>
        </div>
      </div>
      <div className="signal-result-footer">
        <div><span>Оценка сигнала</span><ScoreMeter value={signal.score} /></div>
        <button className="open-chart-button" onClick={(event) => { event.stopPropagation(); onOpen(); }}><Crosshair size={14} />На график</button>
      </div>
    </article>
  );
}

export default function DivergencesPage() {
  const navigate = useNavigate();
  const {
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
    startScan,
    stopScan,
    clearSignals,
    openSignal,
  } = useTerminal();
  const { exchangeLabel, tickerStatus, tickerError, retry } = useMarketData();
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<'all' | 'bullish' | 'bearish'>('all');
  const [advancedOpen, setAdvancedOpen] = useState(true);

  const eligibleCount = eligibleCoins.length;
  // Stale divergences disappear from the results: only setups no older than
  // the freshness setting stay visible.
  const freshSignals = useMemo(
    () => signals.filter((signal) => isFreshSignal(signal.endTime, signal.timeframe, settings.maxSignalAgeBars)),
    [signals, settings.maxSignalAgeBars],
  );
  const filteredSignals = useMemo(
    () => freshSignals.filter((signal) => {
      const matchesQuery = signal.symbol.toLowerCase().includes(query.toLowerCase()) || getCoin(signal.symbol).name.toLowerCase().includes(query.toLowerCase());
      const matchesDirection = direction === 'all' || signal.direction === direction;
      return matchesQuery && matchesDirection;
    }),
    [freshSignals, query, direction],
  );

  const bullishCount = freshSignals.filter((signal) => signal.direction === 'bullish').length;
  const bearishCount = freshSignals.length - bullishCount;
  const canStart = settings.timeframes.length > 0 && (settings.regular || settings.hidden) && eligibleCount > 0 && tickerStatus !== 'error';

  const toggleTimeframe = (timeframe: Timeframe) => {
    const next = settings.timeframes.includes(timeframe)
      ? settings.timeframes.filter((item) => item !== timeframe)
      : [...settings.timeframes, timeframe].sort((a, b) => TIMEFRAMES.indexOf(a) - TIMEFRAMES.indexOf(b));
    updateSettings({ timeframes: next });
  };

  const openSignalOnChart = (signal: DivergenceSignal) => {
    openSignal(signal);
    navigate('/');
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  return (
    <main className="page divergences-page">
      <section className="page-intro">
        <div>
          <div className="eyebrow"><Waves size={14} />RSI DIVERGENCE SCANNER</div>
          <h1>Дивергенции <span>RSI</span></h1>
          <p>Поиск расхождений между движением цены и моментумом по всем монетам рынка.</p>
        </div>
        <div className="intro-actions">
          <ExchangeSwitcher />
          <div className="intro-status">
            <span className={`status-dot ${tickerStatus === 'error' ? 'offline' : ''}`} />
            <div>
              <b>Сканер {isScanning ? 'работает' : 'готов'}</b>
              <small>{isScanning ? scanMessage : `${exchangeLabel} · ${eligibleCount} контрактов · фьючерсы USDT`}</small>
            </div>
          </div>
        </div>
      </section>

      {tickerStatus === 'error' && (
        <DataErrorPanel
          title={`Нет данных с ${exchangeLabel}`}
          message={tickerError ?? 'Биржа не отвечает: объёмы и монеты для сканирования недоступны.'}
          onRetry={retry}
        />
      )}

      <div className="scanner-layout">
        <aside className="panel scanner-settings">
          <div className="settings-heading">
            <div><span className="panel-icon purple"><SlidersHorizontal size={17} /></span><div><h2>Параметры поиска</h2><p>Настройте область сканирования</p></div></div>
            <button className="icon-button subtle" onClick={() => updateSettings(DEFAULT_SCAN_SETTINGS)} aria-label="Сбросить настройки"><RotateCcw size={15} /></button>
          </div>

          <div className="settings-section">
            <div className="setting-label"><span><Clock3 size={14} />Таймфреймы</span><small>Мультивыбор</small></div>
            <div className="timeframe-chips">
              {TIMEFRAMES.map((timeframe) => (
                <button
                  key={timeframe}
                  className={settings.timeframes.includes(timeframe) ? 'selected' : ''}
                  onClick={() => toggleTimeframe(timeframe)}
                >
                  {settings.timeframes.includes(timeframe) && <Check size={12} />}
                  {timeframe.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-section">
            <div className="setting-label"><span><Database size={14} />Минимальный объём 24h</span><small>{eligibleCount} монет</small></div>
            <div className="volume-presets">
              {[
                { label: 'Все', value: 0 },
                { label: '$10M', value: 10_000_000 },
                { label: '$50M', value: 50_000_000 },
                { label: '$100M', value: 100_000_000 },
                { label: '$500M', value: 500_000_000 },
              ].map((preset) => (
                <button
                  key={preset.value}
                  className={settings.minVolume === preset.value ? 'selected' : ''}
                  onClick={() => updateSettings({ minVolume: preset.value })}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <label className="volume-input">
              <span>$</span>
              <input
                type="number"
                min={0}
                step={1000000}
                value={settings.minVolume}
                onChange={(event) => updateSettings({ minVolume: Math.max(0, Number(event.target.value) || 0) })}
              />
              <small>USD / сутки</small>
            </label>
          </div>

          <div className="settings-section divergence-types-section">
            <div className="setting-label"><span><Waves size={14} />Тип дивергенции</span></div>
            <button className={`type-toggle ${settings.regular ? 'enabled' : ''}`} onClick={() => updateSettings({ regular: !settings.regular })}>
              <span className="toggle-check">{settings.regular && <Check size={13} />}</span>
              <span><b>Обычная</b><small>Поиск возможного разворота</small></span>
              <span className="type-preview regular"><i /><i /></span>
            </button>
            <button className={`type-toggle ${settings.hidden ? 'enabled' : ''}`} onClick={() => updateSettings({ hidden: !settings.hidden })}>
              <span className="toggle-check">{settings.hidden && <Check size={13} />}</span>
              <span><b>Скрытая</b><small>Поиск продолжения тренда</small></span>
              <span className="type-preview hidden"><i /><i /></span>
            </button>
          </div>

          <div className="settings-section">
            <div className="setting-label"><span><History size={14} />Свежесть сигнала</span><small>защита от опоздавших</small></div>
            <label className="select-setting">
              <span><b>Не старше N свечей</b><small>Только дивергенции не позже N свечей назад</small></span>
              <select value={settings.maxSignalAgeBars} onChange={(event) => updateSettings({ maxSignalAgeBars: Number(event.target.value) })}>
                {[3, 5, 8, 10, 15, 20, 30, 50, 100].map((age) => (
                  <option key={age} value={age}>{age}</option>
                ))}
              </select>
            </label>
            <p className="setting-hint">
              Второй пивот подтверждается {settings.pivotStrength} закрытыми свечами, поэтому сигналы моложе {settings.pivotStrength + 1} свечей появиться не могут.
            </p>
          </div>

          <div className="advanced-settings">
            <button className="advanced-heading" onClick={() => setAdvancedOpen((value) => !value)}>
              <span><Settings2 size={14} />Расширенные параметры</span><ChevronDown size={15} className={advancedOpen ? 'rotated' : ''} />
            </button>
            {advancedOpen && (
              <div className="advanced-content">
                <label className="range-setting">
                  <span><b>Период RSI</b><small>Стандартное значение — 14</small></span>
                  <output>{settings.rsiPeriod}</output>
                  <input type="range" min={5} max={30} value={settings.rsiPeriod} onChange={(event) => updateSettings({ rsiPeriod: Number(event.target.value) })} />
                </label>
                <label className="select-setting">
                  <span><b>Мин. свечей между пиками</b><small>Не меньше N баров между вершинами</small></span>
                  <select value={settings.minPivotGap} onChange={(event) => updateSettings({ minPivotGap: Number(event.target.value) })}>
                    {[4, 6, 8, 10, 12, 15, 20, 30].map((gap) => (
                      <option key={gap} value={gap}>{gap}</option>
                    ))}
                  </select>
                </label>
                <label className="select-setting">
                  <span><b>Чувствительность пивотов</b><small>Баров слева и справа</small></span>
                  <select value={settings.pivotStrength} onChange={(event) => updateSettings({ pivotStrength: Number(event.target.value) })}>
                    <option value={2}>Высокая · 2</option>
                    <option value={3}>Средняя · 3</option>
                    <option value={4}>Низкая · 4</option>
                    <option value={5}>Минимальная · 5</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          <div className="scan-summary">
            <div><span>Контрактов в поиске</span><b>{eligibleCount}</b></div>
            <i />
            <div><span>Проверок</span><b>{totalChecks}</b></div>
            <i />
            <div><span>RSI</span><b>{settings.rsiPeriod}</b></div>
          </div>

          <button
            className={`scan-button ${isScanning ? 'scanning' : ''}`}
            onClick={isScanning ? stopScan : startScan}
            disabled={!isScanning && !canStart}
          >
            {isScanning ? <><Square size={15} fill="currentColor" />Остановить поиск</> : <><Play size={16} fill="currentColor" />Пуск поиска<Zap size={15} /></>}
          </button>
          {!canStart && (
            <p className="settings-warning">
              {tickerStatus === 'error'
                ? 'Нет связи с биржей — объёмы недоступны. Нажмите «Повторить запрос» выше.'
                : eligibleCount === 0
                  ? 'Нет монет с выбранным минимальным объёмом — снизьте порог.'
                  : 'Выберите хотя бы один таймфрейм и тип дивергенции.'}
            </p>
          )}
          {scanError && !isScanning && <p className="settings-warning error">{scanError}</p>}

          {(isScanning || progress > 0) && (
            <div className="scan-progress-block">
              <div className="scan-progress-label"><span><i className={isScanning ? 'scanning-pulse' : 'done-dot'} />{scanMessage}</span><b>{progress}%</b></div>
              <div className="scan-progress-track"><i style={{ width: `${progress}%` }} /></div>
              <small>Проход {pass} · проверено {scannedCount} из {totalChecks}{isScanning ? ' · фоновый режим' : ''}</small>
            </div>
          )}
        </aside>

        <section className="scanner-results">
          <div className="scanner-stats">
            <div className="scan-stat-card panel"><span className="stat-icon purple"><Target size={18} /></span><div><span>Найдено сигналов</span><strong>{freshSignals.length}</strong></div><small>{isScanning ? 'поиск продолжается' : 'не старше ' + settings.maxSignalAgeBars + ' свечей'}</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon green"><TrendingUp size={18} /></span><div><span>Бычьи</span><strong className="text-green">{bullishCount}</strong></div><small>ослабление продавцов</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon red"><TrendingDown size={18} /></span><div><span>Медвежьи</span><strong className="text-red">{bearishCount}</strong></div><small>ослабление покупателей</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon blue"><Gauge size={18} /></span><div><span>Проверено</span><strong>{scannedCount}<small>/{totalChecks}</small></strong></div><small>монета × таймфрейм</small></div>
          </div>

          <div className="panel results-panel">
            <div className="results-toolbar">
              <div className="results-title"><span className="panel-icon green"><Sparkles size={17} /></span><div><h2>Результаты сканирования</h2><p>Нажмите на монету, чтобы открыть сигнал на графике</p></div></div>
              <div className="results-filters">
                <label className="search-field"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск монеты" /></label>
                <div className="direction-filter">
                  <button className={direction === 'all' ? 'active' : ''} onClick={() => setDirection('all')}>Все</button>
                  <button className={direction === 'bullish' ? 'active bullish' : ''} onClick={() => setDirection('bullish')}>Бычьи</button>
                  <button className={direction === 'bearish' ? 'active bearish' : ''} onClick={() => setDirection('bearish')}>Медвежьи</button>
                </div>
                {signals.length > 0 && <button className="icon-button subtle" onClick={clearSignals} aria-label="Очистить результаты"><RotateCcw size={15} /></button>}
              </div>
            </div>

            {filteredSignals.length > 0 ? (
              <div className="signal-results-grid">
                {filteredSignals.map((signal) => <SignalResultCard key={signal.id} signal={signal} onOpen={() => openSignalOnChart(signal)} />)}
              </div>
            ) : isScanning && signals.length === 0 ? (
              <div className="scanner-empty scanning-empty">
                <div className="scanner-radar"><span /><span /><Radar size={34} /></div>
                <h3>Ищем расхождения на рынке</h3>
                <p>Проверяем {eligibleCount} контрактов на {settings.timeframes.length} таймфреймах. Проходы идут один за другим, пока сканер включён.</p>
                <div className="scanning-asset"><i className="scanning-pulse" />{scanMessage}</div>
              </div>
            ) : freshSignals.length === 0 && signals.length > 0 ? (
              <div className="scanner-empty">
                <div className="empty-icon"><History size={24} /></div>
                <h3>Все сигналы устарели</h3>
                <p>Каждая найденная дивергенция старше {settings.maxSignalAgeBars} свечей. Увеличьте «Свежесть сигнала», чтобы увидеть их снова.</p>
              </div>
            ) : signals.length > 0 ? (
              <div className="scanner-empty">
                <div className="empty-icon"><ListFilter size={24} /></div>
                <h3>Ничего не найдено</h3>
                <p>Измените поисковый запрос или фильтр направления.</p>
              </div>
            ) : (
              <div className="scanner-empty ready-empty">
                <div className="scanner-radar idle"><span /><span /><Radar size={34} /></div>
                <div className="ready-badge"><Sparkles size={13} />Алгоритм RSI готов</div>
                <h3>Запустите первый поиск</h3>
                <p>Бот проверит выбранные монеты, найдёт локальные экстремумы цены и RSI и покажет подтверждённые расхождения.</p>
                <div className="how-it-works">
                  <div><b>01</b><span>Расчёт RSI</span></div><i /><div><b>02</b><span>Поиск пивотов</span></div><i /><div><b>03</b><span>Сравнение экстремумов</span></div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

