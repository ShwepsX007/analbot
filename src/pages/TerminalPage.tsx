import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  ArrowUpRight,
  BarChart3,
  CandlestickChart,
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
  Waves,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import DataErrorPanel from '../components/DataErrorPanel';
import ExchangeBadge from '../components/ExchangeBadge';
import FormationDetails from '../components/FormationDetails';
import PriceChart from '../components/PriceChart';
import SignalFeed from '../components/SignalFeed';
import SignalBadge, { CoinIcon, ScoreMeter } from '../components/SignalBadge';
import { useMarketData } from '../context/MarketDataContext';
import { useTerminal } from '../context/TerminalContext';
import { getCoin, getTimeframeSeconds } from '../data/coins';
import { getLatestRSI } from '../lib/indicators';
import {
  TIMEFRAMES,
  divergenceLabel,
  formatPrice,
  formatVolume,
  formationPatternLabel,
  type Candle,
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

function barsFor24h(timeframe: Timeframe): number {
  return Math.max(1, Math.round(86_400 / getTimeframeSeconds(timeframe)));
}

function lastCandle(candles: Candle[] | null): Candle | null {
  return candles && candles.length > 0 ? candles[candles.length - 1] : null;
}

function RangeBar({ low, high, price }: { low: number; high: number; price: number }) {
  const span = high - low;
  const position = span > 0 ? Math.min(100, Math.max(0, ((price - low) / span) * 100)) : 50;
  return (
    <span className="watch-range" title={`24h: ${formatPrice(low)} — ${formatPrice(high)}`}>
      <i style={{ left: `${position}%` }} />
    </span>
  );
}

function SignalDetails({ signal, onClose }: { signal: DivergenceSignal; onClose: () => void }) {
  const bullish = signal.direction === 'bullish';
  return (
    <div className="signal-details">
      <div className="signal-details-head">
        <div>
          <SignalBadge signal={signal} />
          <h3>{getCoin(signal.symbol).base}/USDT <i>·</i> {signal.timeframe.toUpperCase()} <ExchangeBadge id={signal.exchange} /></h3>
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
      <div className="signal-score-row">
        <span>Оценка сигнала</span>
        <ScoreMeter value={signal.score} />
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
    selectedFormation,
    selectedSymbol,
    selectedTimeframe,
    selectMarket,
    openSignal,
    openFormation,
    clearSelectedSignal,
    isScanning,
    progress,
    scanMessage,
    startAllScanners,
    settings,
    coinScan,
    coinScanRunning,
    quickScanEnabled,
    updateQuickScanEnabled,
  } = useTerminal();
  const {
    exchangeLabel,
    candles,
    candleStatus,
    candleError,
    streamStatus,
    lastUpdate,
    retry,
    getTicker,
    tickerStatus,
    tickerError,
    universe,
    tickers,
  } = useMarketData();

  const coin = getCoin(selectedSymbol);
  const ticker = getTicker(coin.base);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const price = lastCandle(candles)?.close ?? ticker?.price ?? null;

  const change = useMemo(() => {
    if (ticker) return ticker.change24h;
    if (!candles || candles.length < 2) return null;
    const bars = Math.min(candles.length - 1, barsFor24h(selectedTimeframe));
    const last = candles[candles.length - 1].close;
    const reference = candles[candles.length - 1 - bars].close;
    return reference > 0 ? ((last - reference) / reference) * 100 : null;
  }, [ticker, candles, selectedTimeframe]);

  const marketStats = useMemo(() => {
    const fallbackBars = candles ? Math.min(candles.length, barsFor24h(selectedTimeframe)) : 0;
    const window = fallbackBars > 0 ? candles!.slice(-fallbackBars) : [];
    return {
      high: ticker?.high24h ?? (window.length ? Math.max(...window.map((candle) => candle.high)) : null),
      low: ticker?.low24h ?? (window.length ? Math.min(...window.map((candle) => candle.low)) : null),
      volume: ticker?.volume24h ?? null,
      rsi: candles && candles.length ? getLatestRSI(candles, settings.rsiPeriod) : null,
    };
  }, [ticker, candles, selectedTimeframe, settings.rsiPeriod]);

  const chartSignal = selectedSignal?.symbol === selectedSymbol && selectedSignal.timeframe === selectedTimeframe
    ? selectedSignal
    : null;
  const chartFormation = selectedFormation?.symbol === selectedSymbol && selectedFormation.timeframe === selectedTimeframe
    ? selectedFormation
    : null;
  const chartRsiPeriod = chartSignal?.rsiPeriod ?? settings.rsiPeriod;

  const secondsLeft = getTimeframeSeconds(selectedTimeframe) - Math.floor(now / 1000) % getTimeframeSeconds(selectedTimeframe);
  const countdown = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  const positive = (change ?? 0) >= 0;
  const rsiValue = marketStats.rsi;
  const marketCoins = useMemo(
    () =>
      [...universe].sort(
        (a, b) => (tickers[b.base]?.volume24h ?? 0) - (tickers[a.base]?.volume24h ?? 0),
      ),
    [universe, tickers],
  );
  const watchCoins = marketCoins.slice(0, 7);

  const updatedLabel = lastUpdate
    ? new Date(lastUpdate).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';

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
                    {marketCoins.map((item) => <option key={item.symbol} value={item.symbol}>{item.base}/USDT</option>)}
                  </select>
                </span>
              </label>
              <div className="market-price-block">
                <strong className={price === null ? '' : positive ? 'text-green' : 'text-red'}>{price === null ? '—' : formatPrice(price)}</strong>
                <span className={change === null ? '' : positive ? 'text-green' : 'text-red'}>
                  {change === null ? '24h —' : `${positive ? '+' : ''}${change.toFixed(2)}%`}
                </span>
              </div>
            </div>
            <div className="market-stats">
              <div><span>24h High</span><b>{marketStats.high === null ? '—' : formatPrice(marketStats.high)}</b></div>
              <div><span>24h Low</span><b>{marketStats.low === null ? '—' : formatPrice(marketStats.low)}</b></div>
              <div><span>Объём 24h</span><b>{marketStats.volume === null ? '—' : formatVolume(marketStats.volume)}</b></div>
              <div><span>RSI ({settings.rsiPeriod})</span><b className={rsiValue === null ? '' : rsiValue > 70 ? 'text-red' : rsiValue < 30 ? 'text-green' : ''}>{rsiValue === null ? '—' : rsiValue.toFixed(1)}</b></div>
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
                  <p>Цена, объём и индекс относительной силы · {exchangeLabel}</p>
                </div>
              </div>
              <div className="chart-tools">
                {chartSignal && <span className={`chart-signal-chip ${chartSignal.direction}`}><Crosshair size={13} />{divergenceLabel(chartSignal.type)}</span>}
                {chartFormation && (
                  <span className={`chart-signal-chip ${chartFormation.direction}`}>
                    <Crosshair size={13} />{formationPatternLabel(chartFormation.pattern)}
                  </span>
                )}
                <span className="indicator-chip"><Layers3 size={13} />MA 7 / 25</span>
                <span className="indicator-chip rsi">RSI {chartRsiPeriod}</span>
              </div>
            </div>

            {candleStatus === 'error' ? (
              <div className="chart-state">
                <DataErrorPanel
                  title={`Нет данных с ${exchangeLabel}`}
                  message={candleError ?? 'Биржа не отвечает. Проверьте соединение и повторите запрос.'}
                  onRetry={retry}
                />
              </div>
            ) : !candles || candles.length === 0 ? (
              <div className="chart-state chart-loading">
                <i className="scanning-pulse" />
                <span>Загрузка 300 свечей с {exchangeLabel}…</span>
              </div>
            ) : (
              <PriceChart
                symbol={selectedSymbol}
                timeframe={selectedTimeframe}
                candles={candles}
                signal={chartSignal}
                formation={chartFormation}
                rsiPeriod={chartRsiPeriod}
              />
            )}

            <div className="chart-footer">
              <span>
                <i className={`status-dot ${streamStatus === 'live' ? '' : 'warn'}`} />
                {streamStatus === 'live'
                  ? 'Поток котировок по WebSocket'
                  : streamStatus === 'reconnecting'
                    ? 'Переподключение к бирже…'
                    : streamStatus === 'connecting'
                      ? 'Подключение к бирже…'
                      : 'Резервный опрос REST'}
              </span>
              <span>Свечей: {candles?.length ?? 0}</span>
              <span>Данные: {exchangeLabel}</span>
              <span>Обновлено: {updatedLabel}</span>
            </div>
          </section>

          <section className="panel coin-scan-panel">
            <div className="section-heading coin-scan-heading">
              <div>
                <span className="panel-icon purple"><Radar size={17} /></span>
                <div>
                  <h2>Анализ монеты {coin.base}/USDT</h2>
                  <p>
                    {coinScanRunning
                      ? `Сканируем ${candles?.length ?? 0} свечей всеми детекторами…`
                      : coinScan
                        ? `Пройдено ${candles?.length ?? 0} свечей · дивергенции: ${coinScan.divergences.length} · свипы: ${coinScan.formations.length} · имбалансы: ${coinScan.imbalances.length}`
                        : 'Все детекторы проходят по свечам открытой монеты автоматически'}
                  </p>
                </div>
              </div>
              <div className="coin-scan-toggles">
                <button
                  className={`scan-toggle-chip divergence ${quickScanEnabled.divergence ? 'on' : ''}`}
                  onClick={() => updateQuickScanEnabled({ divergence: !quickScanEnabled.divergence })}
                >
                  <Waves size={13} />Дивергенции
                  {coinScan && <b>{coinScan.divergences.length}</b>}
                </button>
                <button
                  className={`scan-toggle-chip sweep ${quickScanEnabled.formation ? 'on' : ''}`}
                  onClick={() => updateQuickScanEnabled({ formation: !quickScanEnabled.formation })}
                >
                  <CandlestickChart size={13} />Свипы
                  {coinScan && <b>{coinScan.formations.length}</b>}
                </button>
                <button
                  className={`scan-toggle-chip imbalance ${quickScanEnabled.imbalance ? 'on' : ''}`}
                  onClick={() => updateQuickScanEnabled({ imbalance: !quickScanEnabled.imbalance })}
                >
                  <ArrowDownUp size={13} />Имбаланс 50%
                  {coinScan && <b>{coinScan.imbalances.length}</b>}
                </button>
              </div>
            </div>

            {!quickScanEnabled.divergence && !quickScanEnabled.formation && !quickScanEnabled.imbalance ? (
              <div className="coin-scan-off">
                <ShieldCheck size={16} />
                <span>Все сканеры монеты выключены — включите любой, чтобы увидеть, что было на графике.</span>
              </div>
            ) : coinScanRunning && !coinScan ? (
              <div className="coin-scan-off">
                <i className="scanning-pulse" />
                <span>Анализируем историю свечей…</span>
              </div>
            ) : coinScan ? (
              <div className="coin-scan-grid">
                <div className="coin-scan-column">
                  <div className="coin-scan-col-head"><Waves size={14} /><span>Дивергенции</span><b>{coinScan.divergences.length}</b></div>
                  {coinScan.divergences.length > 0 ? (
                    <div className="coin-scan-list">
                      {[...coinScan.divergences]
                        .sort((a, b) => b.endTime - a.endTime)
                        .slice(0, 8)
                        .map((signal) => (
                          <button
                            key={signal.id}
                            className={`coin-scan-item ${signal.direction}`}
                            onClick={() => { openSignal(signal); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                          >
                            <SignalBadge signal={signal} compact />
                            <span className="coin-scan-item-time">{timeAgo(signal.endTime)}</span>
                            <ScoreMeter value={signal.score} />
                          </button>
                        ))}
                    </div>
                  ) : (
                    <div className="coin-scan-empty">Не найдено</div>
                  )}
                </div>
                <div className="coin-scan-column">
                  <div className="coin-scan-col-head"><CandlestickChart size={14} /><span>Свечные формации</span><b>{coinScan.formations.length}</b></div>
                  {coinScan.formations.length > 0 ? (
                    <div className="coin-scan-list">
                      {[...coinScan.formations]
                        .sort((a, b) => b.candleTime - a.candleTime)
                        .slice(0, 8)
                        .map((formation) => (
                          <button
                            key={formation.id}
                            className={`coin-scan-item ${formation.direction}`}
                            onClick={() => { openFormation(formation); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                          >
                            <span className={`signal-badge ${formation.direction}`}>
                              {formation.direction === 'bullish' ? <ArrowUpRight size={13} /> : <TrendingDown size={13} />}
                              {formationPatternLabel(formation.pattern)}
                            </span>
                            <span className="coin-scan-item-time">{timeAgo(formation.candleTime)}</span>
                            <ScoreMeter value={formation.score} />
                          </button>
                        ))}
                    </div>
                  ) : (
                    <div className="coin-scan-empty">Не найдено</div>
                  )}
                </div>
                <div className="coin-scan-column">
                  <div className="coin-scan-col-head"><ArrowDownUp size={14} /><span>Имбаланс 50%</span><b>{coinScan.imbalances.length}</b></div>
                  {coinScan.imbalances.length > 0 ? (
                    <div className="coin-scan-list">
                      {[...coinScan.imbalances]
                        .sort((a, b) => b.candleTime - a.candleTime)
                        .slice(0, 8)
                        .map((imbalance) => (
                          <button
                            key={imbalance.id}
                            className={`coin-scan-item ${imbalance.direction}`}
                            onClick={() => { openFormation(imbalance); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                          >
                            <span className={`signal-badge ${imbalance.direction}`}>
                              {imbalance.direction === 'bullish' ? <ArrowUpRight size={13} /> : <TrendingDown size={13} />}
                              {imbalance.direction === 'bullish' ? 'Бычий имбаланс' : 'Медвежий имбаланс'}
                            </span>
                            <span className="coin-scan-item-time">{timeAgo(imbalance.candleTime)}</span>
                            <ScoreMeter value={imbalance.score} />
                          </button>
                        ))}
                    </div>
                  ) : (
                    <div className="coin-scan-empty">Не найдено</div>
                  )}
                </div>
              </div>
            ) : (
              <div className="coin-scan-off">
                <i className="scanning-pulse" />
                <span>Ожидание свечей…</span>
              </div>
            )}
          </section>

          <div className="terminal-info-grid">
            <section className="panel insight-panel">
              <div className="section-heading">
                <div><span className="panel-icon purple"><ScanSearch size={17} /></span><div><h2>{chartSignal || chartFormation ? 'Сигнал на графике' : 'Анализ формации'}</h2><p>Почему бот отметил это движение</p></div></div>
                {(chartSignal || chartFormation) && <span className="detected-time">{timeAgo((chartSignal ?? chartFormation)!.detectedAt)}</span>}
              </div>
              {chartSignal ? (
                <SignalDetails signal={chartSignal} onClose={clearSelectedSignal} />
              ) : chartFormation ? (
                <FormationDetails formation={chartFormation} onClose={clearSelectedSignal} />
              ) : (
                <div className="no-signal-state">
                  <div className="radar-visual"><span /><span /><Radar size={30} /></div>
                  <div>
                    <h3>Сейчас расхождений не выбрано</h3>
                    <p>Запустите сканер или выберите найденный сигнал — на графике появятся обе точки дивергенции и линии RSI.</p>
                  </div>
                  <div className="rsi-snapshot">
                    <div><span>Текущий RSI</span><strong className={rsiValue === null ? '' : rsiValue > 70 ? 'text-red' : rsiValue < 30 ? 'text-green' : ''}>{rsiValue === null ? '—' : rsiValue.toFixed(1)}</strong></div>
                    <div className="rsi-scale"><i style={{ left: `${Math.min(96, Math.max(3, rsiValue ?? 50))}%` }} /><span>30</span><span>70</span></div>
                    <small>{rsiValue === null ? 'Ожидание данных' : rsiValue > 70 ? 'Зона перекупленности' : rsiValue < 30 ? 'Зона перепроданности' : 'Нейтральная зона'}</small>
                  </div>
                  <button className="secondary-button" onClick={() => navigate('/divergences')}><ScanSearch size={15} />Настроить поиск<ChevronRight size={15} /></button>
                </div>
              )}
            </section>

            <section className="panel watchlist-panel">
              <div className="section-heading">
                <div><span className="panel-icon blue"><Activity size={17} /></span><div><h2>Обзор рынка</h2><p>Монеты из области сканирования</p></div></div>
                <span className="live-label"><i />{tickerStatus === 'error' ? 'OFFLINE' : 'LIVE'}</span>
              </div>

              {tickerStatus === 'error' && (
                <DataErrorPanel
                  compact
                  title="Обзор рынка недоступен"
                  message={tickerError ?? 'Не удалось загрузить 24h-тикеры.'}
                  onRetry={retry}
                />
              )}

              <div className="watchlist">
                {watchCoins.map((item) => {
                  const itemTicker = getTicker(item.base);
                  const itemChange = itemTicker?.change24h ?? null;
                  return (
                    <button
                      key={item.symbol}
                      className={`watchlist-row ${item.symbol === selectedSymbol ? 'selected' : ''}`}
                      onClick={() => selectMarket(item.symbol)}
                    >
                      <CoinIcon base={item.base} color={item.color} size={29} />
                      <span className="watch-coin"><b>{item.base}</b><small>{itemTicker ? formatVolume(itemTicker.volume24h) : '—'}</small></span>
                      {itemTicker
                        ? <RangeBar low={itemTicker.low24h} high={itemTicker.high24h} price={itemTicker.price} />
                        : <span className="watch-range empty" />}
                      <span className="watch-price">
                        <b>{itemTicker ? formatPrice(itemTicker.price) : '—'}</b>
                        <small className={itemChange === null ? '' : itemChange >= 0 ? 'text-green' : 'text-red'}>
                          {itemChange === null ? '—' : `${itemChange >= 0 ? '+' : ''}${itemChange.toFixed(2)}%`}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
              <button className="watchlist-more" onClick={() => navigate('/divergences')}>Все монеты сканера <ChevronRight size={14} /></button>
            </section>
          </div>

          <section className="panel recent-signals-panel">
            <div className="section-heading table-heading">
              <div><span className="panel-icon green"><Sparkles size={17} /></span><div><h2>Найденные дивергенции</h2><p>{signals.length > 0 ? 'Нажмите на строку, чтобы увидеть сигнал на графике' : 'Здесь появятся результаты сканирования'}</p></div></div>
              <div className="scanner-mini-status">
                {isScanning ? <><i className="scanning-pulse" /><span>{scanMessage}</span><b>{progress}%</b></> : <><ShieldCheck size={14} /><span>{scanMessage}</span></>}
                {!isScanning && signals.length === 0 && (settings.regular || settings.hidden) && settings.timeframes.length > 0 && (
                  <button onClick={startAllScanners}><ScanSearch size={14} />Запустить</button>
                )}
              </div>
            </div>
            {signals.length > 0 ? (
              <div className="signals-table-wrap">
                <table className="signals-table">
                  <thead><tr><th>Монета</th><th>Биржа</th><th>Формация</th><th>Таймфрейм</th><th>Движение цены</th><th>RSI</th><th>Оценка</th><th>Обнаружено</th><th /></tr></thead>
                  <tbody>
                    {signals.slice(0, 8).map((signal) => {
                      const signalCoin = getCoin(signal.symbol);
                      return (
                        <tr key={signal.id} onClick={() => { openSignal(signal); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                          <td><div className="table-coin"><CoinIcon base={signalCoin.base} color={signalCoin.color} size={28} /><b>{signalCoin.base}<small>/USDT</small></b></div></td>
                          <td><ExchangeBadge id={signal.exchange} /></td>
                          <td><SignalBadge signal={signal} compact /></td>
                          <td><span className="tf-badge">{signal.timeframe.toUpperCase()}</span></td>
                          <td><span className={signal.priceEnd >= signal.priceStart ? 'text-green' : 'text-red'}>{formatPrice(signal.priceStart)} → {formatPrice(signal.priceEnd)}</span></td>
                          <td><span className="rsi-move">{signal.rsiStart.toFixed(1)} → <b>{signal.rsiEnd.toFixed(1)}</b></span></td>
                          <td><ScoreMeter value={signal.score} /></td>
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
