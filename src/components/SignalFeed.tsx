import { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  CandlestickChart,
  ChevronRight,
  Crosshair,
  Play,
  Radar,
  Rss,
  Settings2,
  Sparkles,
  Square,
  Waves,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ExchangeBadge from './ExchangeBadge';
import { useTerminal } from '../context/TerminalContext';
import { getCoin } from '../data/coins';
import { ageInBars, barsAgoLabel } from '../lib/signals';
import { formationPatternLabel, formatPrice, type DivergenceSignal, type FormationSignal } from '../types';
import { CoinIcon } from './SignalBadge';

type FeedTab = 'divergences' | 'candles' | 'imbalance';

function timeAgo(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'только что';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  return `${Math.floor(minutes / 60)} ч`;
}

function FeedSignal({ signal, selected, onOpen }: { signal: DivergenceSignal; selected: boolean; onOpen: () => void }) {
  const coin = getCoin(signal.symbol);
  return (
    <button className={`feed-signal ${signal.direction} ${selected ? 'selected' : ''}`} onClick={onOpen}>
      <span className="feed-signal-accent" />
      <span className="feed-signal-top">
        <CoinIcon base={coin.base} color={coin.color} size={28} />
        <span className="feed-signal-coin">
          <b>{coin.base}<small>/USDT</small></b>
          <span className="feed-signal-meta"><ExchangeBadge id={signal.exchange} /><small>{signal.timeframe.toUpperCase()} · {timeAgo(signal.detectedAt)}</small></span>
        </span>
        <span className={`feed-direction ${signal.direction}`}>
          {signal.direction === 'bullish' ? '↗' : '↘'}
        </span>
      </span>
      <span className="feed-signal-name">
        <b>{signal.kind === 'regular' ? 'Обычная' : 'Скрытая'} {signal.direction === 'bullish' ? 'бычья' : 'медвежья'}</b>
        <small>Оценка {signal.score}% · {barsAgoLabel(ageInBars(signal.endTime, signal.timeframe))}</small>
      </span>
      <span className="feed-signal-data">
        <span><small>Цена</small><b>{formatPrice(signal.priceStart)} → {formatPrice(signal.priceEnd)}</b></span>
        <span><small>RSI</small><b>{signal.rsiStart.toFixed(1)} → {signal.rsiEnd.toFixed(1)}</b></span>
      </span>
      <span className="feed-signal-open"><Crosshair size={12} />Показать на графике</span>
    </button>
  );
}

function FormationFeedSignal({ formation, selected, onOpen }: { formation: FormationSignal; selected: boolean; onOpen: () => void }) {
  const coin = getCoin(formation.symbol);
  const bullish = formation.direction === 'bullish';
  return (
    <button className={`feed-signal ${formation.direction} ${selected ? 'selected' : ''}`} onClick={onOpen}>
      <span className="feed-signal-accent" />
      <span className="feed-signal-top">
        <CoinIcon base={coin.base} color={coin.color} size={28} />
        <span className="feed-signal-coin">
          <b>{coin.base}<small>/USDT</small></b>
          <span className="feed-signal-meta"><ExchangeBadge id={formation.exchange} /><small>{formation.timeframe.toUpperCase()} · {timeAgo(formation.detectedAt)}</small></span>
        </span>
        <span className={`feed-direction ${formation.direction}`}>{bullish ? '↗' : '↘'}</span>
      </span>
      <span className="feed-signal-name">
        <b>{formationPatternLabel(formation.pattern)}</b>
        <small>Оценка {formation.score}% · {barsAgoLabel(ageInBars(formation.candleTime, formation.timeframe))}</small>
      </span>
      <span className="feed-signal-data">
        <span><small>Уровень</small><b>{formatPrice(formation.level)}</b></span>
        <span><small>Прокол</small><b>{bullish ? '−' : '+'}{formation.sweepDepthPct.toFixed(2)}%</b></span>
      </span>
      <span className="feed-signal-open"><Crosshair size={12} />Показать на графике</span>
    </button>
  );
}

function ImbalanceFeedSignal({ formation, selected, onOpen }: { formation: FormationSignal; selected: boolean; onOpen: () => void }) {
  const coin = getCoin(formation.symbol);
  const bullish = formation.direction === 'bullish';
  return (
    <button className={`feed-signal ${formation.direction} ${selected ? 'selected' : ''}`} onClick={onOpen}>
      <span className="feed-signal-accent" />
      <span className="feed-signal-top">
        <CoinIcon base={coin.base} color={coin.color} size={28} />
        <span className="feed-signal-coin">
          <b>{coin.base}<small>/USDT</small></b>
          <span className="feed-signal-meta"><ExchangeBadge id={formation.exchange} /><small>{formation.timeframe.toUpperCase()} · {timeAgo(formation.detectedAt)}</small></span>
        </span>
        <span className={`feed-direction ${formation.direction}`}>{bullish ? '↗' : '↘'}</span>
      </span>
      <span className="feed-signal-name">
        <b>Имбаланс 50% · {bullish ? 'бычий' : 'медвежий'}</b>
        <small>Оценка {formation.score}% · {barsAgoLabel(ageInBars(formation.candleTime, formation.timeframe))}</small>
      </span>
      <span className="feed-signal-data">
        <span><small>Fib 50%</small><b>{formatPrice(formation.fibLevel ?? formation.level)}</b></span>
        <span><small>Зона</small><b>{formatPrice(formation.zoneLow ?? formation.level)}–{formatPrice(formation.zoneHigh ?? formation.level)}</b></span>
      </span>
      <span className="feed-signal-open"><Crosshair size={12} />Показать на графике</span>
    </button>
  );
}

export default function SignalFeed() {
  const navigate = useNavigate();
  const {
    signals,
    formationSignals,
    imbalanceSignals,
    selectedSignal,
    selectedFormation,
    isScanning,
    progress,
    scannedCount,
    totalChecks,
    hasUnseenSignals,
    hasUnseenFormations,
    hasUnseenImbalances,
    startAllScanners,
    stopAllScanners,
    openSignal,
    openFormation,
    markSignalsSeen,
    markFormationsSeen,
    markImbalancesSeen,
  } = useTerminal();
  const [activeTab, setActiveTab] = useState<FeedTab>('divergences');

  // The context lists already respect the live scanner settings
  // (timeframes, types, volume, freshness) — here we only order them.
  const feedSignals = useMemo(
    () => [...signals].sort((a, b) => b.detectedAt - a.detectedAt || b.score - a.score),
    [signals],
  );

  const feedFormations = useMemo(
    () => [...formationSignals].sort((a, b) => b.detectedAt - a.detectedAt || b.score - a.score),
    [formationSignals],
  );

  const feedImbalances = useMemo(
    () => [...imbalanceSignals].sort((a, b) => b.detectedAt - a.detectedAt || b.score - a.score),
    [imbalanceSignals],
  );

  const openOnChart = (signal: DivergenceSignal) => {
    openSignal(signal);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openFormationOnChart = (formation: FormationSignal) => {
    openFormation(formation);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <aside className="signal-feed panel" aria-label="Лента торговых сигналов">
      <div className="feed-header">
        <div className="feed-title">
          <span className="panel-icon purple"><Rss size={16} /></span>
          <div><h2>Лента сигналов</h2><p>Новые формации в реальном времени</p></div>
        </div>
        <span className={`feed-live ${isScanning ? 'scanning' : ''}`}><i />{isScanning ? 'SCAN' : 'LIVE'}</span>
      </div>

      <div className="feed-tabs" role="tablist" aria-label="Типы сигналов">
        <button
          role="tab"
          aria-selected={activeTab === 'divergences'}
          className={`feed-tab ${activeTab === 'divergences' ? 'active' : ''} ${hasUnseenSignals ? 'has-new' : ''}`}
          onClick={() => {
            setActiveTab('divergences');
            markSignalsSeen();
          }}
        >
          <Waves size={14} />
          <span>Дивергенции</span>
          {feedSignals.length > 0 && <b>{feedSignals.length}</b>}
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'candles'}
          className={`feed-tab ${activeTab === 'candles' ? 'active' : ''} ${hasUnseenFormations ? 'has-new' : ''}`}
          onClick={() => {
            setActiveTab('candles');
            markFormationsSeen();
          }}
        >
          <CandlestickChart size={14} />
          <span>Свечные</span>
          {feedFormations.length > 0 && <b>{feedFormations.length}</b>}
        </button>
        <button
          role="tab"
          aria-selected={activeTab === 'imbalance'}
          className={`feed-tab ${activeTab === 'imbalance' ? 'active' : ''} ${hasUnseenImbalances ? 'has-new' : ''}`}
          onClick={() => {
            setActiveTab('imbalance');
            markImbalancesSeen();
          }}
        >
          <ArrowDownUp size={14} />
          <span>Имбаланс</span>
          {feedImbalances.length > 0 && <b>{feedImbalances.length}</b>}
        </button>
      </div>

      {isScanning && (
        <div className="feed-scan-status">
          <div><span><i className="scanning-pulse" />Сканирование рынка</span><b>{progress}%</b></div>
          <div className="feed-progress"><i style={{ width: `${progress}%` }} /></div>
          <small>Проверено {scannedCount} из {totalChecks}</small>
        </div>
      )}

      <div className="feed-list">
        {activeTab === 'divergences' && feedSignals.length > 0 ? (
          feedSignals.map((signal) => (
            <FeedSignal
              key={signal.id}
              signal={signal}
              selected={selectedSignal?.id === signal.id}
              onOpen={() => openOnChart(signal)}
            />
          ))
        ) : activeTab === 'candles' && feedFormations.length > 0 ? (
          feedFormations.map((formation) => (
            <FormationFeedSignal
              key={formation.id}
              formation={formation}
              selected={selectedFormation?.id === formation.id}
              onOpen={() => openFormationOnChart(formation)}
            />
          ))
        ) : activeTab === 'imbalance' && feedImbalances.length > 0 ? (
          feedImbalances.map((imbalance) => (
            <ImbalanceFeedSignal
              key={imbalance.id}
              formation={imbalance}
              selected={selectedFormation?.id === imbalance.id}
              onOpen={() => openFormationOnChart(imbalance)}
            />
          ))
        ) : isScanning ? (
          <div className="feed-empty">
            <div className="feed-radar"><span /><Radar size={25} /></div>
            <b>Ищем первые сигналы</b>
            <p>
              {activeTab === 'divergences'
                ? 'Новые дивергенции будут появляться здесь сразу после обнаружения.'
                : activeTab === 'candles'
                  ? 'Свежие свипы прошлого лоя будут появляться здесь сразу после обнаружения.'
                  : 'Незакрытые имбалансы 50% будут появляться здесь сразу после обнаружения.'}
            </p>
          </div>
        ) : (
          <div className="feed-empty">
            <div className="feed-radar idle"><span /><Sparkles size={23} /></div>
            <b>Пока нет сигналов</b>
            <p>
              {activeTab === 'divergences'
                ? 'Запустите сканер — лента начнёт наполняться найденными дивергенциями.'
                : activeTab === 'candles'
                  ? 'Запустите сканер — лента начнёт наполняться свечными формациями.'
                  : 'Запустите сканер — лента начнёт наполняться имбалансами 50%.'}
            </p>
            <button className="feed-start-button" onClick={startAllScanners}><Play size={12} fill="currentColor" />Запустить сканер</button>
          </div>
        )}
      </div>

      <div className="feed-footer">
        {isScanning ? (
          <button onClick={stopAllScanners}><Square size={11} fill="currentColor" />Остановить</button>
        ) : (
          <button onClick={startAllScanners} disabled={feedSignals.length === 0 && feedFormations.length === 0 && feedImbalances.length === 0 && totalChecks === 0}><Play size={11} fill="currentColor" />{feedSignals.length + feedFormations.length + feedImbalances.length > 0 ? 'Сканировать снова' : 'Начать поиск'}</button>
        )}
        <button onClick={() => navigate(activeTab === 'divergences' ? '/divergences' : activeTab === 'candles' ? '/formations' : '/imbalance')}><Settings2 size={12} />Настроить<ChevronRight size={12} /></button>
      </div>
    </aside>
  );
}