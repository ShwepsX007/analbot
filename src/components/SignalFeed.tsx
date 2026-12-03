import { useMemo, useState } from 'react';
import {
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
import type { DivergenceSignal } from '../types';
import { formatPrice } from '../types';
import { CoinIcon } from './SignalBadge';

type FeedTab = 'divergences' | 'candles';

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
        <small>Оценка {signal.score}%</small>
      </span>
      <span className="feed-signal-data">
        <span><small>Цена</small><b>{formatPrice(signal.priceStart)} → {formatPrice(signal.priceEnd)}</b></span>
        <span><small>RSI</small><b>{signal.rsiStart.toFixed(1)} → {signal.rsiEnd.toFixed(1)}</b></span>
      </span>
      <span className="feed-signal-open"><Crosshair size={12} />Показать на графике</span>
    </button>
  );
}

export default function SignalFeed() {
  const navigate = useNavigate();
  const {
    signals,
    selectedSignal,
    isScanning,
    progress,
    scannedCount,
    totalChecks,
    hasUnseenSignals,
    startScan,
    stopScan,
    openSignal,
    markSignalsSeen,
  } = useTerminal();
  const [activeTab, setActiveTab] = useState<FeedTab>('divergences');

  const feedSignals = useMemo(
    () => [...signals].sort((a, b) => b.detectedAt - a.detectedAt || b.score - a.score),
    [signals],
  );

  const openOnChart = (signal: DivergenceSignal) => {
    openSignal(signal);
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
          {signals.length > 0 && <b>{signals.length}</b>}
        </button>
        <button className="feed-tab feed-tab-soon" disabled title="Вкладка появится вместе с новым типом сигналов">
          <CandlestickChart size={14} />
          <span>Свечные</span>
          <small>скоро</small>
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
        ) : activeTab === 'divergences' && isScanning ? (
          <div className="feed-empty">
            <div className="feed-radar"><span /><Radar size={25} /></div>
            <b>Ищем первые сигналы</b>
            <p>Новые дивергенции будут появляться здесь сразу после обнаружения.</p>
          </div>
        ) : (
          <div className="feed-empty">
            <div className="feed-radar idle"><span /><Sparkles size={23} /></div>
            <b>Пока нет сигналов</b>
            <p>Запустите сканер — лента начнёт наполняться найденными дивергенциями.</p>
            <button className="feed-start-button" onClick={startScan}><Play size={12} fill="currentColor" />Запустить сканер</button>
          </div>
        )}
      </div>

      <div className="feed-footer">
        {isScanning ? (
          <button onClick={stopScan}><Square size={11} fill="currentColor" />Остановить</button>
        ) : (
          <button onClick={startScan} disabled={signals.length === 0 && totalChecks === 0}><Play size={11} fill="currentColor" />{signals.length > 0 ? 'Сканировать снова' : 'Начать поиск'}</button>
        )}
        <button onClick={() => navigate('/divergences')}><Settings2 size={12} />Настроить<ChevronRight size={12} /></button>
      </div>
    </aside>
  );
}