import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CandlestickChart,
  Check,
  ChevronDown,
  Clock3,
  Crosshair,
  Database,
  Gauge,
  ListFilter,
  Play,
  Radar,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import DataErrorPanel from '../components/DataErrorPanel';
import ExchangeBadge from '../components/ExchangeBadge';
import ExchangeSwitcher from '../components/ExchangeSwitcher';
import { CoinIcon, ScoreMeter } from '../components/SignalBadge';
import { useMarketData } from '../context/MarketDataContext';
import { useTerminal } from '../context/TerminalContext';
import { getCoin } from '../data/coins';
import { ageInBars, barsAgoLabel } from '../lib/signals';
import {
  DEFAULT_FORMATION_SETTINGS,
  TIMEFRAMES,
  formatPrice,
  formationPatternLabel,
  type FormationSignal,
  type Timeframe,
} from '../types';

function timeAgo(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'только что';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} мин назад`;
  return `${Math.floor(minutes / 60)} ч назад`;
}

/** Schematic of the imbalance: the gap zone, the 50% level inside it and the close returning. */
function ImbalanceMiniChart({ formation }: { formation: FormationSignal }) {
  const bullish = formation.direction === 'bullish';
  const side = bullish ? 'bull' : 'bear';
  const zoneLow = formation.zoneLow ?? formation.level;
  const zoneHigh = formation.zoneHigh ?? formation.level;
  const legLow = formation.legLow ?? Math.min(zoneLow, formation.low);
  const legHigh = formation.legHigh ?? Math.max(zoneHigh, formation.high);
  const top = Math.max(legHigh, formation.high);
  const bottom = Math.min(legLow, formation.low);
  const pad = (top - bottom) * 0.08 || top * 0.001 || 1;
  const max = top + pad;
  const min = bottom - pad;
  const y = (price: number) => 8 + ((max - price) / (max - min)) * 72;

  const zoneTopY = y(zoneHigh);
  const zoneBottomY = y(zoneLow);
  const fibY = y(formation.fibLevel ?? formation.level);
  const candleX = 168;

  return (
    <div className="formation-mini-chart">
      <div className="mini-chart-labels">
        <span>Зона имбаланса</span>
        <span>Цена вернулась к 50%</span>
      </div>
      <svg viewBox="0 0 260 88" preserveAspectRatio="none" aria-hidden="true">
        {/* The move extremes and the gap zone between the wicks. */}
        <line x1="4" x2="256" y1={y(legHigh)} y2={y(legHigh)} className="leg-bound-line" />
        <line x1="4" x2="256" y1={y(legLow)} y2={y(legLow)} className="leg-bound-line" />
        <rect x="4" y={zoneTopY} width="252" height={Math.max(2, zoneBottomY - zoneTopY)} className={`imbalance-zone ${side}`} />
        <line x1="4" x2="256" y1={zoneTopY} y2={zoneTopY} className={`sweep-level-line ${side}`} />
        <line x1="4" x2="256" y1={zoneBottomY} y2={zoneBottomY} className={`sweep-level-line ${side}`} />
        {/* The 50% Fibonacci level of the move. */}
        <line x1="4" x2={candleX} y1={fibY} y2={fibY} className={`fib-50-line ${side}`} />
        <line x1={candleX} x2={candleX} y1={y(formation.high)} y2={y(formation.low)} className="sweep-wick" />
        <rect
          x={candleX - 11}
          y={y(Math.max(formation.open, formation.close))}
          width={22}
          height={Math.max(2, y(Math.min(formation.open, formation.close)) - y(Math.max(formation.open, formation.close)))}
          rx={1.5}
          className={`sweep-body ${formation.close >= formation.open ? 'up' : 'down'}`}
        />
      </svg>
      <div className="mini-chart-values">
        <span>Fib 50% <b>{formatPrice(formation.fibLevel ?? formation.level)}</b></span>
        <span>Зона <b className={bullish ? 'text-green' : 'text-red'}>{formatPrice(zoneLow)}–{formatPrice(zoneHigh)}</b></span>
        <span>Закрытие <b>{formatPrice(formation.close)}</b></span>
      </div>
    </div>
  );
}

/** Schematic of the sweep: the level, the piercing wick and the body back inside. */
function FormationMiniChart({ formation }: { formation: FormationSignal }) {
  const bullish = formation.direction === 'bullish';
  const lowSweep = formation.pattern === 'low_sweep';
  const side = bullish ? 'bull' : 'bear';
  const top = Math.max(formation.high, formation.level);
  const bottom = Math.min(formation.low, formation.level);
  const pad = (top - bottom) * 0.12 || top * 0.001 || 1;
  const max = top + pad;
  const min = bottom - pad;
  const y = (price: number) => 8 + ((max - price) / (max - min)) * 72;

  const levelY = y(formation.level);
  const bodyTop = y(Math.max(formation.open, formation.close));
  const bodyBottom = y(Math.min(formation.open, formation.close));
  const bodyHeight = Math.max(2, bodyBottom - bodyTop);
  const candleX = 168;

  return (
    <div className="formation-mini-chart">
      <div className="mini-chart-labels">
        <span>{lowSweep ? 'Предыдущий лоу' : 'Предыдущий хай'}</span>
        <span>Сигнальная свеча</span>
      </div>
      <svg viewBox="0 0 260 88" preserveAspectRatio="none" aria-hidden="true">
        {/* The swept level: the previous low or the previous high. */}
        <line x1="4" x2="256" y1={levelY} y2={levelY} className={`sweep-level-line ${side}`} />
        <circle cx="64" cy={levelY} r="3" className={`sweep-level-point ${side}`} />
        <line x1="64" x2={candleX} y1={levelY} y2={levelY} className={`sweep-level-dash ${side}`} />
        {/* Pattern candle: wick piercing the level, body back inside the range. */}
        <line x1={candleX} x2={candleX} y1={y(formation.high)} y2={y(formation.low)} className="sweep-wick" />
        {lowSweep ? (
          <line x1={candleX} x2={candleX} y1={levelY} y2={y(formation.low)} className={`sweep-wick-beyond ${side}`} />
        ) : (
          <line x1={candleX} x2={candleX} y1={y(formation.high)} y2={levelY} className={`sweep-wick-beyond ${side}`} />
        )}
        <rect
          x={candleX - 11}
          y={bodyTop}
          width={22}
          height={bodyHeight}
          rx={1.5}
          className={`sweep-body ${formation.close >= formation.open ? 'up' : 'down'}`}
        />
      </svg>
      <div className="mini-chart-values">
        <span>{lowSweep ? 'Лоу' : 'Хай'} <b>{formatPrice(formation.level)}</b></span>
        <span>Прокол <b className={bullish ? 'text-red' : 'text-green'}>{bullish ? '−' : '+'}{formation.sweepDepthPct.toFixed(2)}%</b></span>
        <span>Закрытие <b className={bullish ? 'text-green' : 'text-red'}>{formatPrice(formation.close)}</b></span>
      </div>
    </div>
  );
}

function FormationResultCard({ formation, onOpen }: { formation: FormationSignal; onOpen: () => void }) {
  const coin = getCoin(formation.symbol);
  const bullish = formation.direction === 'bullish';
  return (
    <article className={`signal-result-card ${formation.direction}`} onClick={onOpen}>
      <div className="signal-result-top">
        <div className="signal-result-coin">
          <CoinIcon base={coin.base} color={coin.color} size={34} />
          <div><b>{coin.base}<small>/USDT</small></b><span>{coin.name}</span></div>
        </div>
        <div className="signal-result-meta">
          <ExchangeBadge id={formation.exchange} />
          <span className="tf-badge">{formation.timeframe.toUpperCase()}</span>
          <small>{timeAgo(formation.detectedAt)}</small>
        </div>
      </div>
      <div className="signal-result-type">
        <span className={`signal-badge ${formation.direction}`}>
          {bullish ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
          {formationPatternLabel(formation.pattern)}
        </span>
        <span className="age-chip">{barsAgoLabel(ageInBars(formation.candleTime, formation.timeframe))}</span>
      </div>
      {formation.pattern === 'imbalance_50'
        ? <ImbalanceMiniChart formation={formation} />
        : <FormationMiniChart formation={formation} />}
      <div className="signal-result-footer">
        <div><span>Оценка сигнала</span><ScoreMeter value={formation.score} /></div>
        <button className="open-chart-button" onClick={(event) => { event.stopPropagation(); onOpen(); }}><Crosshair size={14} />На график</button>
      </div>
    </article>
  );
}

export default function FormationsPage() {
  const navigate = useNavigate();
  const {
    formationSettings,
    updateFormationSettings,
    formationSignals,
    isScanning,
    progress,
    scanMessage,
    scanError,
    scannedCount,
    totalChecks,
    pass,
    eligibleFormationCoins,
    startScan,
    stopScan,
    clearFormations,
    openFormation,
  } = useTerminal();
  const { exchangeLabel, tickerStatus, tickerError, retry } = useMarketData();
  const [query, setQuery] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(true);

  const eligibleCount = eligibleFormationCoins.length;

  // `formationSignals` from the context already respect the live settings:
  // selected timeframes, enabled patterns, minimum volume and freshness.
  const filteredFormations = useMemo(
    () => formationSignals.filter((formation) => {
      const needle = query.toLowerCase();
      if (!needle) return true;
      const coin = getCoin(formation.symbol);
      return formation.symbol.toLowerCase().includes(needle) || coin.name.toLowerCase().includes(needle);
    }),
    [formationSignals, query],
  );

  const bullishCount = formationSignals.filter((formation) => formation.direction === 'bullish').length;
  const bearishCount = formationSignals.length - bullishCount;

  const canStart =
    (formationSettings.lowSweep || formationSettings.highSweep || formationSettings.imbalance50) &&
    formationSettings.timeframes.length > 0 &&
    eligibleCount > 0 &&
    tickerStatus !== 'error';

  const toggleTimeframe = (timeframe: Timeframe) => {
    const next = formationSettings.timeframes.includes(timeframe)
      ? formationSettings.timeframes.filter((item) => item !== timeframe)
      : [...formationSettings.timeframes, timeframe].sort((a, b) => TIMEFRAMES.indexOf(a) - TIMEFRAMES.indexOf(b));
    updateFormationSettings({ timeframes: next });
  };

  const openOnChart = (formation: FormationSignal) => {
    openFormation(formation);
    navigate('/');
    window.setTimeout(() => window.scrollTo({ top: 0, behavior: 'smooth' }), 0);
  };

  return (
    <main className="page divergences-page formations-page">
      <section className="page-intro">
        <div>
          <div className="eyebrow"><CandlestickChart size={14} />CANDLE SWEEP SCANNER</div>
          <h1>Свечные <span>формации</span></h1>
          <p>Ложный пробой уровня: фитиль колет предыдущий лоу или хай, но свеча закрывается обратно в диапазон — тело остаётся по свою сторону.</p>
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
            <button className="icon-button subtle" onClick={() => updateFormationSettings(DEFAULT_FORMATION_SETTINGS)} aria-label="Сбросить настройки"><RotateCcw size={15} /></button>
          </div>

          <div className="settings-section">
            <div className="setting-label"><span><Clock3 size={14} />Таймфреймы</span><small>Мультивыбор</small></div>
            <div className="timeframe-chips">
              {TIMEFRAMES.map((timeframe) => (
                <button
                  key={timeframe}
                  className={formationSettings.timeframes.includes(timeframe) ? 'selected' : ''}
                  onClick={() => toggleTimeframe(timeframe)}
                >
                  {formationSettings.timeframes.includes(timeframe) && <Check size={12} />}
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
                  className={formationSettings.minVolume === preset.value ? 'selected' : ''}
                  onClick={() => updateFormationSettings({ minVolume: preset.value })}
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
                value={formationSettings.minVolume}
                onChange={(event) => updateFormationSettings({ minVolume: Math.max(0, Number(event.target.value) || 0) })}
              />
              <small>USD / сутки</small>
            </label>
          </div>

          <div className="settings-section divergence-types-section">
            <div className="setting-label"><span><CandlestickChart size={14} />Свечные формации</span></div>
            <button className={`type-toggle ${formationSettings.lowSweep ? 'enabled' : ''}`} onClick={() => updateFormationSettings({ lowSweep: !formationSettings.lowSweep })}>
              <span className="toggle-check">{formationSettings.lowSweep && <Check size={13} />}</span>
              <span><b>Свек прошлого лоя</b><small>Фитиль проколол лоу, тело закрылось выше</small></span>
              <span className="type-preview sweep-low"><i /><i /></span>
            </button>
            <button className={`type-toggle ${formationSettings.highSweep ? 'enabled' : ''}`} onClick={() => updateFormationSettings({ highSweep: !formationSettings.highSweep })}>
              <span className="toggle-check">{formationSettings.highSweep && <Check size={13} />}</span>
              <span><b>Свек прошлого хая</b><small>Фитиль проколол хай, тело закрылось ниже</small></span>
              <span className="type-preview sweep-high"><i /><i /></span>
            </button>
            <button className={`type-toggle ${formationSettings.imbalance50 ? 'enabled' : ''}`} onClick={() => updateFormationSettings({ imbalance50: !formationSettings.imbalance50 })}>
              <span className="toggle-check">{formationSettings.imbalance50 && <Check size={13} />}</span>
              <span><b>Имбаланс 50%</b><small>Незакрытый разрыв между фитилями вокруг импульса; цена вернулась к 50% движения</small></span>
              <span className="type-preview imbalance"><i /><i /><i /></span>
            </button>
          </div>

          <div className="advanced-settings">
            <button className="advanced-heading" onClick={() => setAdvancedOpen((value) => !value)}>
              <span><Settings2 size={14} />Расширенные параметры</span><ChevronDown size={15} className={advancedOpen ? 'rotated' : ''} />
            </button>
            {advancedOpen && (
              <div className="advanced-content">
                <label className="select-setting">
                  <span><b>Свежесть сигнала</b><small>Не старше N закрытых свечей</small></span>
                  <select
                    value={formationSettings.maxSignalAgeBars}
                    onChange={(event) => updateFormationSettings({ maxSignalAgeBars: Number(event.target.value) })}
                  >
                    {[1, 2, 3, 5, 10, 20, 30, 50].map((age) => (
                      <option key={age} value={age}>{age}</option>
                    ))}
                  </select>
                </label>
                <label className="select-setting">
                  <span><b>Окно поиска имбаланса</b><small>Минимальное количество свечей для поиска движения</small></span>
                  <select
                    value={formationSettings.imbalanceLookback}
                    onChange={(event) => updateFormationSettings({ imbalanceLookback: Number(event.target.value) })}
                  >
                    {[20, 40, 60, 100, 200].map((bars) => (
                      <option key={bars} value={bars}>{bars}</option>
                    ))}
                  </select>
                </label>
                <p className="setting-hint">
                  Уровень свипа — всегда лоу или хай свечи, непосредственно предыдущей перед сигнальной. Имбаланс ищется в последних N свечах: разрыв между фитилями свечи до и после импульса должен лежать внутри 50% коррекции движения.
                </p>
              </div>
            )}
          </div>

          <div className="scan-summary">
            <div><span>Контрактов в поиске</span><b>{eligibleCount}</b></div>
            <i />
            <div><span>Проверок</span><b>{totalChecks}</b></div>
            <i />
            <div><span>Свежесть</span><b>{formationSettings.maxSignalAgeBars} свеч.</b></div>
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
                  : 'Выберите хотя бы один таймфрейм и тип формации.'}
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
            <div className="scan-stat-card panel"><span className="stat-icon purple"><Target size={18} /></span><div><span>Найдено сигналов</span><strong>{formationSignals.length}</strong></div><small>{isScanning ? 'поиск продолжается' : 'не старше ' + formationSettings.maxSignalAgeBars + ' свечей'}</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon green"><TrendingUp size={18} /></span><div><span>Бычьи</span><strong className="text-green">{bullishCount}</strong></div><small>свипы лоу · отказ продавцов</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon red"><TrendingDown size={18} /></span><div><span>Медвежьи</span><strong className="text-red">{bearishCount}</strong></div><small>свипы хая · отказ покупателей</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon blue"><Gauge size={18} /></span><div><span>Проверено</span><strong>{scannedCount}<small>/{totalChecks}</small></strong></div><small>монета × таймфрейм</small></div>
          </div>

          <div className="panel results-panel">
            <div className="results-toolbar">
              <div className="results-title"><span className="panel-icon green"><Sparkles size={17} /></span><div><h2>Результаты сканирования</h2><p>Нажмите на монету, чтобы увидеть уровень и свип на графике</p></div></div>
              <div className="results-filters">
                <label className="search-field"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск монеты" /></label>
                {formationSignals.length > 0 && <button className="icon-button subtle" onClick={clearFormations} aria-label="Очистить результаты"><RotateCcw size={15} /></button>}
              </div>
            </div>

            {filteredFormations.length > 0 ? (
              <div className="signal-results-grid">
                {filteredFormations.map((formation) => <FormationResultCard key={formation.id} formation={formation} onOpen={() => openOnChart(formation)} />)}
              </div>
            ) : isScanning && formationSignals.length === 0 ? (
              <div className="scanner-empty scanning-empty">
                <div className="scanner-radar"><span /><span /><Radar size={34} /></div>
                <h3>Ищем свипы уровней</h3>
                <p>Проверяем {eligibleCount} контрактов на {formationSettings.timeframes.length} таймфреймах. Проходы идут один за другим, пока сканер включён.</p>
                <div className="scanning-asset"><i className="scanning-pulse" />{scanMessage}</div>
              </div>
            ) : formationSignals.length > 0 ? (
              <div className="scanner-empty">
                <div className="empty-icon"><ListFilter size={24} /></div>
                <h3>Ничего не найдено</h3>
                <p>Измените поисковый запрос или дождитесь новых свечей.</p>
              </div>
            ) : (
              <div className="scanner-empty ready-empty">
                <div className="scanner-radar idle"><span /><span /><Radar size={34} /></div>
                <div className="ready-badge"><Sparkles size={13} />Алгоритм свипов готов</div>
                <h3>Запустите первый поиск</h3>
                <p>Бот найдёт свечи, фитиль которых проколол предыдущий экстремум, а тело закрылось обратно в диапазон — и покажет только свежие сетапы.</p>
                <div className="how-it-works">
                  <div><b>01</b><span>Поиск уровня</span></div><i /><div><b>02</b><span>Пробой фитилем</span></div><i /><div><b>03</b><span>Возврат тела в диапазон</span></div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}