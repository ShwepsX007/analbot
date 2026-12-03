import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Clock3,
  Crosshair,
  Database,
  Gauge,
  Layers,
  ListFilter,
  Play,
  Radar,
  RotateCcw,
  Search,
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
  DEFAULT_IMBALANCE_SETTINGS,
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

/** Schematic of the imbalance: the gap zone, the 50% level inside it and the move extreme. */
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
        <span>{bullish ? 'Экстремум движения' : 'Не отработана'}</span>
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
        <span>{bullish ? 'Максимум' : 'Минимум'} <b>{formatPrice(bullish ? formation.legHigh ?? formation.high : formation.legLow ?? formation.low)}</b></span>
      </div>
    </div>
  );
}

function ImbalanceResultCard({ formation, onOpen }: { formation: FormationSignal; onOpen: () => void }) {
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
      <ImbalanceMiniChart formation={formation} />
      <div className="signal-result-footer">
        <div><span>Оценка сигнала</span><ScoreMeter value={formation.score} /></div>
        <button className="open-chart-button" onClick={(event) => { event.stopPropagation(); onOpen(); }}><Crosshair size={14} />На график</button>
      </div>
    </article>
  );
}

export default function ImbalancePage() {
  const navigate = useNavigate();
  const {
    imbalanceSettings,
    updateImbalanceSettings,
    imbalanceSignals,
    imbalanceRunning,
    progress,
    scanMessage,
    scanError,
    scannedCount,
    totalChecks,
    pass,
    eligibleImbalanceCoins,
    startImbalanceScan,
    stopImbalanceScan,
    clearImbalances,
    openFormation,
  } = useTerminal();
  const { exchangeLabel, tickerStatus, tickerError, retry } = useMarketData();
  const [query, setQuery] = useState('');

  const eligibleCount = eligibleImbalanceCoins.length;

  // `imbalanceSignals` from the context already respect the live settings:
  // selected timeframes, minimum volume and the «не позже N свечей» window.
  const filteredImbalances = useMemo(
    () => imbalanceSignals.filter((signal) => {
      const needle = query.toLowerCase();
      if (!needle) return true;
      const coin = getCoin(signal.symbol);
      return signal.symbol.toLowerCase().includes(needle) || coin.name.toLowerCase().includes(needle);
    }),
    [imbalanceSignals, query],
  );

  const bullishCount = imbalanceSignals.filter((signal) => signal.direction === 'bullish').length;
  const bearishCount = imbalanceSignals.length - bullishCount;

  const canStart =
    imbalanceSettings.timeframes.length > 0 &&
    eligibleCount > 0 &&
    tickerStatus !== 'error';

  const toggleTimeframe = (timeframe: Timeframe) => {
    const next = imbalanceSettings.timeframes.includes(timeframe)
      ? imbalanceSettings.timeframes.filter((item) => item !== timeframe)
      : [...imbalanceSettings.timeframes, timeframe].sort((a, b) => TIMEFRAMES.indexOf(a) - TIMEFRAMES.indexOf(b));
    updateImbalanceSettings({ timeframes: next });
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
          <div className="eyebrow"><Layers size={14} />IMBALANCE 50% SCANNER</div>
          <h1>Имбаланс <span>50%</span></h1>
          <p>Незакрытый разрыв между фитилями свечей до и после импульса. Сигнал живёт, только пока цена не заходила в зону имбаланса, и исчезает через N свечей после экстремума движения.</p>
        </div>
        <div className="intro-actions">
          <ExchangeSwitcher />
          <div className="intro-status">
            <span className={`status-dot ${tickerStatus === 'error' ? 'offline' : ''}`} />
            <div>
              <b>Сканер {imbalanceRunning ? 'работает' : 'готов'}</b>
              <small>{imbalanceRunning ? scanMessage : `${exchangeLabel} · ${eligibleCount} контрактов · фьючерсы USDT`}</small>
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
            <button className="icon-button subtle" onClick={() => updateImbalanceSettings(DEFAULT_IMBALANCE_SETTINGS)} aria-label="Сбросить настройки"><RotateCcw size={15} /></button>
          </div>

          <div className="settings-section">
            <div className="setting-label"><span><Clock3 size={14} />Таймфреймы</span><small>Мультивыбор</small></div>
            <div className="timeframe-chips">
              {TIMEFRAMES.map((timeframe) => (
                <button
                  key={timeframe}
                  className={imbalanceSettings.timeframes.includes(timeframe) ? 'selected' : ''}
                  onClick={() => toggleTimeframe(timeframe)}
                >
                  {imbalanceSettings.timeframes.includes(timeframe) && <Check size={12} />}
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
                  className={imbalanceSettings.minVolume === preset.value ? 'selected' : ''}
                  onClick={() => updateImbalanceSettings({ minVolume: preset.value })}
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
                value={imbalanceSettings.minVolume}
                onChange={(event) => updateImbalanceSettings({ minVolume: Math.max(0, Number(event.target.value) || 0) })}
              />
              <small>USD / сутки</small>
            </label>
          </div>

          <div className="settings-section">
            <div className="setting-label"><span><Target size={14} />Условия имбаланса</span></div>
            <label className="select-setting">
              <span><b>Не позже N свечей</b><small>От экстремума движения (хая/лоу)</small></span>
              <select
                value={imbalanceSettings.maxSignalAgeBars}
                onChange={(event) => updateImbalanceSettings({ maxSignalAgeBars: Number(event.target.value) })}
              >
                {[1, 2, 3, 5, 10, 20, 30, 50].map((age) => (
                  <option key={age} value={age}>{age}</option>
                ))}
              </select>
            </label>
            <label className="select-setting">
              <span><b>Окно поиска движения</b><small>Минимальное количество свечей</small></span>
              <select
                value={imbalanceSettings.lookbackBars}
                onChange={(event) => updateImbalanceSettings({ lookbackBars: Number(event.target.value) })}
              >
                {[20, 40, 60, 100, 200].map((bars) => (
                  <option key={bars} value={bars}>{bars}</option>
                ))}
              </select>
            </label>
            <p className="setting-hint">
              Сигнал показывается, только если зона имбаланса ещё не отработана — цена ни разу не заходила в разрыв. При «не позже 5 свечей» имбаланс, с которого прошло уже 5 свечей после максимума или минимума движения, не отображается. Движение ищется в последних N свечах окна.
            </p>
          </div>

          <div className="scan-summary">
            <div><span>Контрактов в поиске</span><b>{eligibleCount}</b></div>
            <i />
            <div><span>Проверок</span><b>{totalChecks}</b></div>
            <i />
            <div><span>Окно</span><b>{imbalanceSettings.lookbackBars} свеч.</b></div>
          </div>

          <button
            className={`scan-button ${imbalanceRunning ? 'scanning' : ''}`}
            onClick={imbalanceRunning ? stopImbalanceScan : startImbalanceScan}
            disabled={!imbalanceRunning && !canStart}
          >
            {imbalanceRunning ? <><Square size={15} fill="currentColor" />Остановить поиск</> : <><Play size={16} fill="currentColor" />Пуск поиска<Zap size={15} /></>}
          </button>
          {!canStart && (
            <p className="settings-warning">
              {tickerStatus === 'error'
                ? 'Нет связи с биржей — объёмы недоступны. Нажмите «Повторить запрос» выше.'
                : eligibleCount === 0
                  ? 'Нет монет с выбранным минимальным объёмом — снизьте порог.'
                  : 'Выберите хотя бы один таймфрейм.'}
            </p>
          )}
          {scanError && !imbalanceRunning && <p className="settings-warning error">{scanError}</p>}

          {(imbalanceRunning || progress > 0) && (
            <div className="scan-progress-block">
              <div className="scan-progress-label"><span><i className={imbalanceRunning ? 'scanning-pulse' : 'done-dot'} />{scanMessage}</span><b>{progress}%</b></div>
              <div className="scan-progress-track"><i style={{ width: `${progress}%` }} /></div>
              <small>Проход {pass} · проверено {scannedCount} из {totalChecks}{imbalanceRunning ? ' · фоновый режим' : ''}</small>
            </div>
          )}
        </aside>

        <section className="scanner-results">
          <div className="scanner-stats">
            <div className="scan-stat-card panel"><span className="stat-icon purple"><Target size={18} /></span><div><span>Найдено сигналов</span><strong>{imbalanceSignals.length}</strong></div><small>{imbalanceRunning ? 'поиск продолжается' : 'зона не отработана'}</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon green"><TrendingUp size={18} /></span><div><span>Бычьи</span><strong className="text-green">{bullishCount}</strong></div><small>имбаланс под ценой · поддержка</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon red"><TrendingDown size={18} /></span><div><span>Медвежьи</span><strong className="text-red">{bearishCount}</strong></div><small>имбаланс над ценой · сопротивление</small></div>
            <div className="scan-stat-card panel"><span className="stat-icon blue"><Gauge size={18} /></span><div><span>Проверено</span><strong>{scannedCount}<small>/{totalChecks}</small></strong></div><small>монета × таймфрейм</small></div>
          </div>

          <div className="panel results-panel">
            <div className="results-toolbar">
              <div className="results-title"><span className="panel-icon green"><Sparkles size={17} /></span><div><h2>Результаты сканирования</h2><p>Нажмите на монету, чтобы увидеть зону имбаланса и 50% уровня на графике</p></div></div>
              <div className="results-filters">
                <label className="search-field"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Поиск монеты" /></label>
                {imbalanceSignals.length > 0 && <button className="icon-button subtle" onClick={clearImbalances} aria-label="Очистить результаты"><RotateCcw size={15} /></button>}
              </div>
            </div>

            {filteredImbalances.length > 0 ? (
              <div className="signal-results-grid">
                {filteredImbalances.map((signal) => <ImbalanceResultCard key={signal.id} formation={signal} onOpen={() => openOnChart(signal)} />)}
              </div>
            ) : imbalanceRunning && imbalanceSignals.length === 0 ? (
              <div className="scanner-empty scanning-empty">
                <div className="scanner-radar"><span /><span /><Radar size={34} /></div>
                <h3>Ищем незакрытые имбалансы</h3>
                <p>Проверяем {eligibleCount} контрактов на {imbalanceSettings.timeframes.length} таймфреймах. Проходы идут один за другим, пока сканер включён.</p>
                <div className="scanning-asset"><i className="scanning-pulse" />{scanMessage}</div>
              </div>
            ) : imbalanceSignals.length > 0 ? (
              <div className="scanner-empty">
                <div className="empty-icon"><ListFilter size={24} /></div>
                <h3>Ничего не найдено</h3>
                <p>Измените поисковый запрос или дождитесь новых свечей.</p>
              </div>
            ) : (
              <div className="scanner-empty ready-empty">
                <div className="scanner-radar idle"><span /><span /><Radar size={34} /></div>
                <div className="ready-badge"><Sparkles size={13} />Алгоритм имбалансов готов</div>
                <h3>Запустите первый поиск</h3>
                <p>Бот найдёт импульсные свечи, между фитилями которых остался незакрытый разрыв, а 50% уровня движения проходит внутри него — и покажет только те зоны, куда цена ещё не заходила.</p>
                <div className="how-it-works">
                  <div><b>01</b><span>Импульс и разрыв</span></div><i /><div><b>02</b><span>50% движения в зоне</span></div><i /><div><b>03</b><span>Зона не отработана</span></div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}