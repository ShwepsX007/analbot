import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { getExchangeAdapter, getExchangeMeta } from '../data/exchanges';
import { fetchCandles, updateCachedCandle } from '../data/exchanges/marketData';
import { calculateRSI, calculateSMA } from '../lib/indicators';
import type { Candle, DivergenceSignal, ExchangeId, FeedStatus, Timeframe } from '../types';
import { formatPrice } from '../types';

interface PriceChartProps {
  exchange: ExchangeId;
  symbol: string;
  timeframe: Timeframe;
  signal: DivergenceSignal | null;
  rsiPeriod: number;
  onLivePrice?: (price: number) => void;
}

type LegendState = {
  open: number;
  high: number;
  low: number;
  close: number;
  rsi: number;
} | null;

export default function PriceChart({ exchange, symbol, timeframe, signal, rsiPeriod, onLivePrice }: PriceChartProps) {
  const priceContainerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const onLivePriceRef = useRef(onLivePrice);
  const [legend, setLegend] = useState<LegendState>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedStatus, setFeedStatus] = useState<FeedStatus>('connecting');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    onLivePriceRef.current = onLivePrice;
  }, [onLivePrice]);

  useEffect(() => {
    const priceContainer = priceContainerRef.current;
    const rsiContainer = rsiContainerRef.current;
    if (!priceContainer || !rsiContainer) return;

    let disposed = false;
    let destroyChart: (() => void) | undefined;

    setLoading(true);
    setError(null);
    setFeedStatus('connecting');
    setLegend(null);

    fetchCandles(exchange, symbol, timeframe, 300, true)
      .then((initialCandles) => {
        if (disposed) return;
        destroyChart = buildChart(priceContainer, rsiContainer, initialCandles);
        setLoading(false);
      })
      .catch((reason) => {
        if (disposed) return;
        setLoading(false);
        setFeedStatus('error');
        setError(reason instanceof Error ? reason.message : 'Не удалось загрузить свечи');
      });

    function buildChart(
      priceElement: HTMLDivElement,
      rsiElement: HTMLDivElement,
      initialCandles: Candle[],
    ): () => void {
      const candles = initialCandles.map((candle) => ({ ...candle }));
      let stopped = false;

      const sharedLayout = {
        layout: {
          background: { type: ColorType.Solid, color: 'transparent' },
          textColor: '#718096',
          fontFamily: "Inter, 'Segoe UI', sans-serif",
          fontSize: 11,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: 'rgba(132, 151, 176, 0.055)' },
          horzLines: { color: 'rgba(132, 151, 176, 0.07)' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: { color: 'rgba(148, 163, 184, 0.38)', width: 1 as const, style: LineStyle.Dashed, labelBackgroundColor: '#263244' },
          horzLine: { color: 'rgba(148, 163, 184, 0.38)', width: 1 as const, style: LineStyle.Dashed, labelBackgroundColor: '#263244' },
        },
        rightPriceScale: {
          borderColor: 'rgba(132, 151, 176, 0.12)',
          minimumWidth: 76,
          scaleMargins: { top: 0.09, bottom: 0.22 },
        },
        timeScale: {
          borderColor: 'rgba(132, 151, 176, 0.12)',
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 5,
          barSpacing: 8,
          minBarSpacing: 3,
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: {
          mouseWheel: true,
          pinch: true,
          axisPressedMouseMove: true,
        },
      };

      const priceChart: IChartApi = createChart(priceElement, {
        ...sharedLayout,
        width: priceElement.clientWidth,
        height: priceElement.clientHeight,
      });

      const candleSeries = priceChart.addSeries(CandlestickSeries, {
        upColor: '#20c997',
        downColor: '#f05b6c',
        borderUpColor: '#20c997',
        borderDownColor: '#f05b6c',
        wickUpColor: '#35d6a5',
        wickDownColor: '#f47787',
        priceLineColor: '#8b9bb4',
        lastValueVisible: true,
      });
      candleSeries.setData(candles.map((candle) => ({
        time: candle.time as Time,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      })));

      const volumeSeries = priceChart.addSeries(HistogramSeries, {
        priceScaleId: 'volume',
        priceFormat: { type: 'volume' },
        lastValueVisible: false,
        priceLineVisible: false,
      });
      volumeSeries.setData(candles.map((candle) => ({
        time: candle.time as Time,
        value: candle.volume,
        color: candle.close >= candle.open ? 'rgba(32, 201, 151, 0.20)' : 'rgba(240, 91, 108, 0.18)',
      })));
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
        visible: false,
      });

      const ma7Series = priceChart.addSeries(LineSeries, {
        color: 'rgba(93, 211, 255, 0.76)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      ma7Series.setData(calculateSMA(candles, 7).map((point) => ({ ...point, time: point.time as Time })));

      const ma25Series = priceChart.addSeries(LineSeries, {
        color: 'rgba(245, 183, 84, 0.68)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      ma25Series.setData(calculateSMA(candles, 25).map((point) => ({ ...point, time: point.time as Time })));

      const rsiChart = createChart(rsiElement, {
        ...sharedLayout,
        width: rsiElement.clientWidth,
        height: rsiElement.clientHeight,
        rightPriceScale: {
          ...sharedLayout.rightPriceScale,
          scaleMargins: { top: 0.14, bottom: 0.12 },
        },
        timeScale: {
          ...sharedLayout.timeScale,
          timeVisible: false,
        },
      });

      const rsiSeries = rsiChart.addSeries(LineSeries, {
        color: '#a78bfa',
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      const initialRsi = calculateRSI(candles, rsiPeriod);
      rsiSeries.setData(candles.flatMap((candle, index) => {
        const value = initialRsi[index];
        return value === null ? [] : [{ time: candle.time as Time, value }];
      }));
      [70, 50, 30].forEach((level) => {
        rsiSeries.createPriceLine({
          price: level,
          color: level === 50 ? 'rgba(148, 163, 184, 0.15)' : 'rgba(167, 139, 250, 0.25)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: level !== 50,
          title: level === 50 ? '' : String(level),
        });
      });

      if (signal) {
        const isBullish = signal.direction === 'bullish';
        const signalColor = isBullish ? '#27d9ae' : '#fb7185';
        const priceDivergence = priceChart.addSeries(LineSeries, {
          color: signalColor,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        priceDivergence.setData([
          { time: signal.startTime as Time, value: signal.priceStart },
          { time: signal.endTime as Time, value: signal.priceEnd },
        ]);

        const rsiDivergence = rsiChart.addSeries(LineSeries, {
          color: signalColor,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
        rsiDivergence.setData([
          { time: signal.startTime as Time, value: signal.rsiStart },
          { time: signal.endTime as Time, value: signal.rsiEnd },
        ]);

        const priceMarkers: SeriesMarker<Time>[] = [
          {
            time: signal.startTime as Time,
            position: isBullish ? 'belowBar' : 'aboveBar',
            color: signalColor,
            shape: 'circle',
            text: '1',
            size: 1.2,
          },
          {
            time: signal.endTime as Time,
            position: isBullish ? 'belowBar' : 'aboveBar',
            color: signalColor,
            shape: 'circle',
            text: isBullish ? 'Бычья дивергенция' : 'Медвежья дивергенция',
            size: 1.5,
          },
        ];
        createSeriesMarkers(candleSeries, priceMarkers);
        createSeriesMarkers(rsiSeries, [
          { time: signal.startTime as Time, position: 'inBar', color: signalColor, shape: 'circle', size: 1 },
          { time: signal.endTime as Time, position: 'inBar', color: signalColor, shape: 'circle', size: 1 },
        ]);
      }

      const visibleRange = { from: candles.length - 105, to: candles.length + 5 };
      priceChart.timeScale().setVisibleLogicalRange(visibleRange);
      rsiChart.timeScale().setVisibleLogicalRange(visibleRange);

      let syncingRange = false;
      const syncPriceRange = (range: { from: number; to: number } | null) => {
        if (!range || syncingRange) return;
        syncingRange = true;
        rsiChart.timeScale().setVisibleLogicalRange(range);
        syncingRange = false;
      };
      const syncRsiRange = (range: { from: number; to: number } | null) => {
        if (!range || syncingRange) return;
        syncingRange = true;
        priceChart.timeScale().setVisibleLogicalRange(range);
        syncingRange = false;
      };
      priceChart.timeScale().subscribeVisibleLogicalRangeChange(syncPriceRange);
      rsiChart.timeScale().subscribeVisibleLogicalRangeChange(syncRsiRange);

      let syncingCrosshair = false;
      priceChart.subscribeCrosshairMove((parameter) => {
        if (syncingCrosshair) return;
        syncingCrosshair = true;
        if (parameter.time) rsiChart.setCrosshairPosition(50, parameter.time, rsiSeries);
        else rsiChart.clearCrosshairPosition();
        syncingCrosshair = false;

        const data = parameter.seriesData.get(candleSeries) as Candle | undefined;
        const rsiValues = calculateRSI(candles, rsiPeriod);
        if (data && 'open' in data) {
          const index = candles.findIndex((candle) => candle.time === Number(parameter.time));
          setLegend({
            open: data.open,
            high: data.high,
            low: data.low,
            close: data.close,
            rsi: index >= 0 && rsiValues[index] !== null ? (rsiValues[index] as number) : 50,
          });
        } else {
          updateLegendFromLatest();
        }
      });

      function updateLegendFromLatest() {
        const latest = candles[candles.length - 1];
        const rsiValues = calculateRSI(candles, rsiPeriod);
        const latestRsi = rsiValues[rsiValues.length - 1] || 50;
        setLegend({ open: latest.open, high: latest.high, low: latest.low, close: latest.close, rsi: latestRsi });
      }

      updateLegendFromLatest();
      onLivePriceRef.current?.(candles[candles.length - 1].close);

      const applyLiveCandle = (incoming: Candle) => {
        if (stopped || !incoming.time) return;
        const last = candles[candles.length - 1];
        if (incoming.time < last.time) return;
        if (incoming.time === last.time) candles[candles.length - 1] = { ...incoming };
        else {
          candles.push({ ...incoming });
          if (candles.length > 500) candles.shift();
        }

        candleSeries.update({
          time: incoming.time as Time,
          open: incoming.open,
          high: incoming.high,
          low: incoming.low,
          close: incoming.close,
        });
        volumeSeries.update({
          time: incoming.time as Time,
          value: incoming.volume,
          color: incoming.close >= incoming.open ? 'rgba(32, 201, 151, 0.20)' : 'rgba(240, 91, 108, 0.18)',
        });

        const rsiValues = calculateRSI(candles, rsiPeriod);
        const latestRsi = rsiValues[rsiValues.length - 1];
        if (latestRsi !== null) rsiSeries.update({ time: incoming.time as Time, value: latestRsi });
        const ma7 = calculateSMA(candles, 7);
        const ma25 = calculateSMA(candles, 25);
        if (ma7.length) ma7Series.update({ time: ma7[ma7.length - 1].time as Time, value: ma7[ma7.length - 1].value });
        if (ma25.length) ma25Series.update({ time: ma25[ma25.length - 1].time as Time, value: ma25[ma25.length - 1].value });

        updateCachedCandle(exchange, symbol, timeframe, incoming);
        updateLegendFromLatest();
        onLivePriceRef.current?.(incoming.close);
      };

      const unsubscribe = getExchangeAdapter(exchange).subscribeCandles(
        symbol,
        timeframe,
        applyLiveCandle,
        (status) => {
          if (!stopped) setFeedStatus(status);
        },
      );

      const pollTimer = window.setInterval(async () => {
        try {
          const latest = await fetchCandles(exchange, symbol, timeframe, 3, true);
          if (stopped) return;
          latest.forEach(applyLiveCandle);
          setFeedStatus((current) => current === 'live' ? 'live' : 'polling');
        } catch {
          if (!stopped) setFeedStatus((current) => current === 'live' ? 'live' : 'error');
        }
      }, 10_000);

      const resizeObserver = new ResizeObserver(() => {
        priceChart.applyOptions({ width: priceElement.clientWidth, height: priceElement.clientHeight });
        rsiChart.applyOptions({ width: rsiElement.clientWidth, height: rsiElement.clientHeight });
      });
      resizeObserver.observe(priceElement);
      resizeObserver.observe(rsiElement);

      return () => {
        stopped = true;
        window.clearInterval(pollTimer);
        unsubscribe();
        resizeObserver.disconnect();
        priceChart.timeScale().unsubscribeVisibleLogicalRangeChange(syncPriceRange);
        rsiChart.timeScale().unsubscribeVisibleLogicalRangeChange(syncRsiRange);
        priceChart.remove();
        rsiChart.remove();
      };
    }

    return () => {
      disposed = true;
      destroyChart?.();
    };
  }, [exchange, symbol, timeframe, signal, rsiPeriod, reloadKey]);

  const positive = (legend?.close ?? 0) >= (legend?.open ?? 0);
  const statusLabel = feedStatus === 'live' ? 'LIVE' : feedStatus === 'polling' ? 'POLLING' : feedStatus === 'connecting' ? 'CONNECTING' : 'OFFLINE';

  return (
    <div className="price-chart-wrap">
      <div className="chart-legend">
        <div className="chart-legend-symbol">
          <strong>{getExchangeMeta(exchange).name} · {symbol.replace('USDT', '')}/USDT</strong>
          <span>{timeframe.toUpperCase()}</span>
        </div>
        {legend && (
          <div className="ohlc-values">
            <span>O <b>{formatPrice(legend.open)}</b></span>
            <span>H <b>{formatPrice(legend.high)}</b></span>
            <span>L <b>{formatPrice(legend.low)}</b></span>
            <span>C <b className={positive ? 'text-green' : 'text-red'}>{formatPrice(legend.close)}</b></span>
            <span className="legend-rsi">RSI <b>{legend.rsi.toFixed(1)}</b></span>
          </div>
        )}
        <div className="chart-indicators">
          <span><i className="ma-dot ma-7" />MA 7</span>
          <span><i className="ma-dot ma-25" />MA 25</span>
        </div>
      </div>
      <div className={`chart-live-pill ${feedStatus}`}><i />{statusLabel}</div>
      {loading && (
        <div className="chart-state-overlay">
          <span className="chart-spinner" />
          <b>Загружаем {getExchangeMeta(exchange).name}</b>
          <small>{symbol.replace('USDT', '')}/USDT · {timeframe.toUpperCase()} · 300 свечей</small>
        </div>
      )}
      {error && !loading && (
        <div className="chart-state-overlay error">
          <span className="chart-error-icon">!</span>
          <b>Нет данных от {getExchangeMeta(exchange).name}</b>
          <small>{error}</small>
          <button onClick={() => setReloadKey((value) => value + 1)}>Повторить запрос</button>
        </div>
      )}
      <div ref={priceContainerRef} className="price-chart" />
      <div className="rsi-heading">
        <span>RSI <i>{rsiPeriod}</i></span>
        <b>{legend?.rsi.toFixed(2) ?? '—'}</b>
      </div>
      <div ref={rsiContainerRef} className="rsi-chart" />
    </div>
  );
}