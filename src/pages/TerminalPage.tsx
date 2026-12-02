import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  ChevronRight,
  Clock3,
  Crosshair,
  Info,
  Layers3,
  Radar,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PriceChart from '../components/PriceChart';
import SignalFeed from '../components/SignalFeed';
import SignalBadge, { CoinIcon, ConfidenceMeter } from '../components/SignalBadge';
import { useTerminal } from '../context/TerminalContext';
import { COINS, generateCandles, getCoin, getCoinChange, getTimeframeSeconds } from '../data/market';
import { getLatestRSI } from '../lib/indicators';
import { TIMEFRAMES, divergenceLabel, formatPrice, formatVolume, type DivergenceSignal } from '../types';

function timeAgo(timestamp: number): string {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'только что';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} мин назад`;
  return `${Math.floor(minutes / 60)} ч назад`;
}

function SignalDetails({ signal, onClose }: { signal: DivergenceSignal; onClose: () => void }) {
  const bullish = signal.direction === 'bullish';
  return (
    <div className="signal-details">
      <div className="signal-details-head">
        <div>
          <SignalBadge signal={signal} />
          <h3>{getCoin(signal.symbol).base}/USDT <i>·</i> {signal.timeframe.toUpperCase()}</h3>
        </div>
        <button className="icon-button subtle" onClick={onClose} aria-label="Скрыть сигнал"><X size={16} /></button>
      </div>
      <p className="signal-explanation">
        {signal.type === 'bearish' && 'Цена сформировала более высокий максимум, а RSI — более низкий. Покупатели обновляют цену на слабеющем импульсе.'}
        {signal.type === 'bullish' && 'Цена сформировала более низкий минимум, а RSI — более высокий. Продавцы обновляют минимум на слабеющем импульсе.'}
        {signal.type === 'hidden_bearish' && 'Цена не смогла обновить максимум, а RSI поднялся выше предыдущего пика. Это может указывать на продолжение нисходящего движения.'}
        {signal.type === 'hidden_bullish' && 'Цена удержалась выше предыдущего минимума, а RSI обновил локальный минимум. Это может указывать на продолжение восходящего движения.'}
      </p>
      <div className="pivot-comparison">
        <div className="pivot-column">
          <span>Точка 1</span>
          <strong>{formatPrice(signal.priceStart)}</strong>
          <small>RSI {signal.rsiStart.toFixed(1)}</small>
        </div>
        <div className={`pivot-arrow ${signal.direction}`}>
          <span className="price-direction">{signal.priceEnd > signal.priceStart ? <TrendingUp size={15} /> : <TrendingDown size={15} />}</span>
          <i />
          <span className="rsi-direction">{signal.rsiEnd > signal.rsiStart ? <TrendingUp size={15} /> : <TrendingDown size={15} />}</span>
        </div>
        <div className="pivot-column second">
          <span>Точка 2</span>
          <strong>{formatPrice(signal.priceEnd)}</strong>
          <small>RSI {signal.rsiEnd.toFixed(1)}</small>
        </div>
      </div>
      <div className="signal-confidence-row">
        <span>Сила сигнала</span>
        <ConfidenceMeter value={signal.confidence} />
      </div>
      <div className="signal-note">
        <Info size={14} />
        <span>Дивергенция — это повод для анализа, а не самостоятельная рекомендация к сделке.</span>
      </div>
      <div className={`signal-bias ${bullish ? 'bullish' : 'bearish'}`}>
        {bullish ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
        <span>{bullish ? 'Потенциальное ослабление продавцов' : 'Потенциальное ослабление покупателей'}</span>
      </div>
    </div>
  );
}

export default function TerminalPage() {
  const navigate = useNavigate();
  const {
    signals,
    selectedSignal,
    selectedSymbol,
    selectedTimeframe,
    selectMarket,
    openSignal,
    clearSelectedSignal,
    isScanning,
    progress,
    scanMessage,
    startScan,
    settings,
  } = useTerminal();
  const coin = getCoin(selectedSymbol);
  const [liveMarket, setLiveMarket] = useState(() => ({
    price: coin.price,
    change: getCoinChange(selectedSymbol, selectedTimeframe),
  }));
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setLiveMarket({ price: getCoin(selectedSymbol).price, change: getCoinChange(selectedSymbol, selectedTimeframe) });
  }, [selectedSymbol, selectedTimeframe]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const handleLivePrice = useCallback((price: number, change: number) => {
    setLiveMarket({ price, change });
  }, []);

  const marketStats = useMemo(() => {
    const candles = generateCandles(selectedSymbol, selectedTimeframe);
    const recent = candles.slice(-24);
    return {
      high: Math.max(...recent.map((candle) => candle.high)),
      low: Math.min(...recent.map((candle) => candle.low)),
      rsi: getLatestRSI(candles, settings.rsiPeriod),
      volume: coin.volume24h,
    };
  }, [selectedSymbol, selectedTimeframe, settings.rsiPeriod, coin.volume24h]);

  const chartSignal = selectedSignal?.symbol === selectedSymbol && selectedSignal.timeframe === selectedTimeframe
    ? selectedSignal
    : null;
  const chartRsiPeriod = chartSignal?.rsiPeriod ?? settings.rsiPeriod;

  const secondsLeft = getTimeframeSeconds(selectedTimeframe) - Math.floor(now / 1000) % getTimeframeSeconds(selectedTimeframe);
  const countdown = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const positive = liveMarket.change >= 0;

  return (
    <main className="page terminal-page">
      <div className="terminal-layout">
        <div className="terminal-main-column">
          <section className="market-toolbar panel">
        <div className="market-identity">
          <label className="symbol-picker">
            <CoinIcon base={coin.base} color={coin.color} size={36} />
            <span className="symbol-select-wrap">
              <small>{coin.name}</small>
              <select value={selectedSymbol} onChange={(event) => selectMarket(event.target.value)} aria-label="Выбор монеты">
                {COINS.map((item) => <option key={item.symbol} value={item.symbol}>{item.base}/USDT</option>)}
              </select>
            </span>
          </label>
          <div className="market-price-block">
            <strong className={positive ? 'text-green' : 'text-red'}>{formatPrice(liveMarket.price)}</strong>
            <span className={positive ? 'text-green' : 'text-red'}>{positive ? '+' : ''}{liveMarket.change.toFixed(2)}%</span>
          </div>
        </div>
        <div className="market-stats">
          <div><span>24h High</span><b>{formatPrice(marketStats.high)}</b></div>
          <div><span>24h Low</span><b>{formatPrice(marketStats.low)}</b></div>
          <div><span>Объём 24h</span><b>{formatVolume(marketStats.volume)}</b></div>
          <div><span>RSI ({settings.rsiPeriod})</span><b className={marketStats.rsi > 70 ? 'text-red' : marketStats.rsi < 30 ? 'text-green' : ''}>{marketStats.rsi.toFixed(1)}</b></div>
        </div>
        <div className="market-toolbar-right">
          <div className="timeframe-switch" aria-label="Таймфрейм">
            {TIMEFRAMES.map((timeframe) => (
              <button
                key={timeframe}
                className={selectedTimeframe === timeframe ? 'active' : ''}
                onClick={() => selectMarket(selectedSymbol, timeframe)}
              >
                {timeframe.toUpperCase()}
              </button>
            ))}
          </div>
          <span className="candle-countdown"><Clock3 size={13} />{countdown}</span>
        </div>
      </section>

      <section className="chart-panel panel">
        <div className="chart-panel-header">
          <div className="chart-title-group">
            <span className="panel-icon"><BarChart3 size={17} /></span>
            <div>
              <h2>{coin.base}/USDT <span>·</span> {selectedTimeframe.toUpperCase()}</h2>
              <p>Цена, объём и индекс относительной силы</p>
            </div>
          </div>
          <div className="chart-tools">
            {chartSignal && <span className={`chart-signal-chip ${chartSignal.direction}`}><Crosshair size={13} />{divergenceLabel(chartSignal.type)}</span>}
            <span className="indicator-chip"><Layers3 size={13} />MA 7 / 25</span>
            <span className="indicator-chip rsi">RSI {chartRsiPeriod}</span>
          </div>
        </div>
        <PriceChart
          symbol={selectedSymbol}
          timeframe={selectedTimeframe}
          signal={chartSignal}
          rsiPeriod={chartRsiPeriod}
          onLivePrice={handleLivePrice}
        />
        <div className="chart-footer">
          <span><i className="status-dot" />Поток котировок активен</span>
          <span>Свечей: 300</span>
          <span>Демонстрационные данные</span>
        </div>
      </section>

      <div className="terminal-info-grid">
        <section className="panel insight-panel">
          <div className="section-heading">
            <div><span className="panel-icon purple"><ScanSearch size={17} /></span><div><h2>{chartSignal ? 'Сигнал на графике' : 'Анализ формации'}</h2><p>Почему бот отметил это движение</p></div></div>
            {chartSignal && <span className="detected-time">{timeAgo(chartSignal.detectedAt)}</span>}
          </div>
          {chartSignal ? (
            <SignalDetails signal={chartSignal} onClose={clearSelectedSignal} />
          ) : (
            <div className="no-signal-state">
              <div className="radar-visual"><span /><span /><Radar size={30} /></div>
              <div>
                <h3>Сейчас расхождений не выбрано</h3>
                <p>Запустите сканер или выберите найденный сигнал — на графике появятся обе точки дивергенции и линии RSI.</p>
              </div>
              <div className="rsi-snapshot">
                <div><span>Текущий RSI</span><strong className={marketStats.rsi > 70 ? 'text-red' : marketStats.rsi < 30 ? 'text-green' : ''}>{marketStats.rsi.toFixed(1)}</strong></div>
                <div className="rsi-scale"><i style={{ left: `${Math.min(96, Math.max(3, marketStats.rsi))}%` }} /><span>30</span><span>70</span></div>
                <small>{marketStats.rsi > 70 ? 'Зона перекупленности' : marketStats.rsi < 30 ? 'Зона перепроданности' : 'Нейтральная зона'}</small>
              </div>
              <button className="secondary-button" onClick={() => navigate('/divergences')}><ScanSearch size={15} />Настроить поиск<ChevronRight size={15} /></button>
            </div>
          )}
        </section>

        <section className="panel watchlist-panel">
          <div className="section-heading">
            <div><span className="panel-icon blue"><Activity size={17} /></span><div><h2>Обзор рынка</h2><p>Монеты из области сканирования</p></div></div>
            <span className="live-label"><i />LIVE</span>
          </div>
          <div className="watchlist">
            {COINS.slice(0, 7).map((item) => {
              const change = getCoinChange(item.symbol, selectedTimeframe);
              return (
                <button
                  key={item.symbol}
                  className={`watchlist-row ${item.symbol === selectedSymbol ? 'selected' : ''}`}
                  onClick={() => selectMarket(item.symbol)}
                >
                  <CoinIcon base={item.base} color={item.color} size={29} />
                  <span className="watch-coin"><b>{item.base}</b><small>{formatVolume(item.volume24h)}</small></span>
                  <span className="watch-spark"><i style={{ height: `${8 + Math.abs(change) * 2}px`, background: change >= 0 ? '#27d9ae' : '#fb7185' }} /><i style={{ height: `${12 + Math.abs(change) * 1.4}px`, background: change >= 0 ? '#27d9ae' : '#fb7185' }} /><i style={{ height: `${7 + Math.abs(change) * 2.6}px`, background: change >= 0 ? '#27d9ae' : '#fb7185' }} /><i style={{ height: `${10 + Math.abs(change) * 1.8}px`, background: change >= 0 ? '#27d9ae' : '#fb7185' }} /></span>
                  <span className="watch-price"><b>{formatPrice(item.price)}</b><small className={change >= 0 ? 'text-green' : 'text-red'}>{change >= 0 ? '+' : ''}{change.toFixed(2)}%</small></span>
                </button>
              );
            })}
          </div>
          <button className="watchlist-more" onClick={() => navigate('/divergences')}>Все монеты сканера <ChevronRight size={14} /></button>
        </section>
      </div>

      <section className="panel recent-signals-panel">
        <div className="section-heading table-heading">
          <div><span className="panel-icon green"><Sparkles size={17} /></span><div><h2>Найденные формации</h2><p>{signals.length > 0 ? 'Нажмите на строку, чтобы увидеть сигнал на графике' : 'Здесь появятся результаты сканирования'}</p></div></div>
          <div className="scanner-mini-status">
            {isScanning ? <><i className="scanning-pulse" /><span>{scanMessage}</span><b>{progress}%</b></> : <><ShieldCheck size={14} /><span>{scanMessage}</span></>}
            {!isScanning && signals.length === 0 && <button onClick={startScan}><ScanSearch size={14} />Запустить</button>}
          </div>
        </div>
        {signals.length > 0 ? (
          <div className="signals-table-wrap">
            <table className="signals-table">
              <thead><tr><th>Монета</th><th>Формация</th><th>Таймфрейм</th><th>Движение цены</th><th>RSI</th><th>Сила</th><th>Обнаружено</th><th /></tr></thead>
              <tbody>
                {signals.slice(0, 8).map((signal) => {
                  const signalCoin = getCoin(signal.symbol);
                  return (
                    <tr key={signal.id} onClick={() => { openSignal(signal); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                      <td><div className="table-coin"><CoinIcon base={signalCoin.base} color={signalCoin.color} size={28} /><b>{signalCoin.base}<small>/USDT</small></b></div></td>
                      <td><SignalBadge signal={signal} compact /></td>
                      <td><span className="tf-badge">{signal.timeframe.toUpperCase()}</span></td>
                      <td><span className={signal.priceEnd >= signal.priceStart ? 'text-green' : 'text-red'}>{formatPrice(signal.priceStart)} → {formatPrice(signal.priceEnd)}</span></td>
                      <td><span className="rsi-move">{signal.rsiStart.toFixed(1)} → <b>{signal.rsiEnd.toFixed(1)}</b></span></td>
                      <td><ConfidenceMeter value={signal.confidence} /></td>
                      <td><span className="muted-cell">{timeAgo(signal.detectedAt)}</span></td>
                      <td><span className="row-open"><Crosshair size={14} />На график<ArrowUpRight size={13} /></span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-empty-state">
            <div className="empty-icon"><Target size={24} /></div>
            <div><h3>Сканер ещё не нашёл формаций</h3><p>Выберите таймфреймы и минимальный объём на странице дивергенций.</p></div>
            <button className="primary-button small" onClick={() => navigate('/divergences')}><ScanSearch size={15} />Перейти к сканеру</button>
          </div>
        )}
          </section>
        </div>
        <SignalFeed />
      </div>
    </main>
  );
}