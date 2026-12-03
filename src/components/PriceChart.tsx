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
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import { getCoin } from '../data/coins';
import { calculateRSI, calculateSMA } from '../lib/indicators';
import type { Candle, DivergenceSignal, FormationSignal, Timeframe } from '../types';
import { formatPrice } from '../types';

interface PriceChartProps {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  signal: DivergenceSignal | null;
  formation: FormationSignal | null;
  rsiPeriod: number;
}

type LegendState = {
  open: number;
  high: number;
  low: number;
  close: number;
  rsi: number;
} | null;

interface ChartBundle {
  priceChart: IChartApi;
  rsiChart: IChartApi;
  candleSeries: ISeriesApi<'Candlestick'>;
  volumeSeries: ISeriesApi<'Histogram'>;
  ma7: ISeriesApi<'Line'>;
  ma25: ISeriesApi<'Line'>;
  rsiSeries: ISeriesApi<'Line'>;
  markers: ISeriesMarkersPluginApi<Time>;
  data: Candle[];
  rsiValues: (number | null)[];
}

const toTime = (value: number) => value as Time;
const volumeColor = (candle: Candle) =>
  candle.close >= candle.open ? 'rgba(32, 201, 151, 0.20)' : 'rgba(240, 91, 108, 0.18)';

export default function PriceChart({ symbol, timeframe, candles, signal, formation, rsiPeriod }: PriceChartProps) {
  const priceContainerRef = useRef<HTMLDivElement>(null);
  const rsiContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ChartBundle | null>(null);
  /** Bumped after the chart is (re)built so the data/overlay effects can run. */
  const [chartVersion, setChartVersion] = useState(0);
  const [legend, setLegend] = useState<LegendState>(null);

  /**
   * 1) Build the charts once. Live candles never rebuild them — they flow
   * into the existing series through the data effect below, so the chart is
   * always live while the terminal is open.
   */
  useEffect(() => {
    const priceContainer = priceContainerRef.current;
    const rsiContainer = rsiContainerRef.current;
    if (!priceContainer || !rsiContainer || chartRef.current) return;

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

    const priceChart: IChartApi = createChart(priceContainer, {
      ...sharedLayout,
      width: priceContainer.clientWidth,
      height: priceContainer.clientHeight,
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

    const volumeSeries = priceChart.addSeries(HistogramSeries, {
      priceScaleId: 'volume',
      priceFormat: { type: 'volume' },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
      visible: false,
    });

    const ma7 = priceChart.addSeries(LineSeries, {
      color: 'rgba(93, 211, 255, 0.76)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const ma25 = priceChart.addSeries(LineSeries, {
      color: 'rgba(245, 183, 84, 0.68)',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const rsiChart: IChartApi = createChart(rsiContainer, {
      ...sharedLayout,
      width: rsiContainer.clientWidth,
      height: rsiContainer.clientHeight,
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

    const markers = createSeriesMarkers(candleSeries, []);

    // Keep the price and RSI panes on the same visible window.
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

    // Crosshair on one pane drives the legend and mirrors onto the other.
    let syncingCrosshair = false;
    priceChart.subscribeCrosshairMove((parameter) => {
      if (syncingCrosshair) return;
      syncingCrosshair = true;
      if (parameter.time) rsiChart.setCrosshairPosition(50, parameter.time, rsiSeries);
      else rsiChart.clearCrosshairPosition();
      syncingCrosshair = false;

      const current = chartRef.current;
      if (!current) return;
      const seriesData = parameter.seriesData.get(candleSeries) as Candle | undefined;
      if (seriesData && 'open' in seriesData) {
        const index = current.data.findIndex((candle) => candle.time === Number(parameter.time));
        setLegend({
          open: seriesData.open,
          high: seriesData.high,
          low: seriesData.low,
          close: seriesData.close,
          rsi: index >= 0 && current.rsiValues[index] !== null ? (current.rsiValues[index] as number) : 50,
        });
      } else {
        const last = current.data[current.data.length - 1];
        const lastRsi = current.rsiValues[current.rsiValues.length - 1] ?? 50;
        if (last) setLegend({ open: last.open, high: last.high, low: last.low, close: last.close, rsi: lastRsi });
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      priceChart.applyOptions({ width: priceContainer.clientWidth, height: priceContainer.clientHeight });
      rsiChart.applyOptions({ width: rsiContainer.clientWidth, height: rsiContainer.clientHeight });
    });
    resizeObserver.observe(priceContainer);
    resizeObserver.observe(rsiContainer);

    chartRef.current = {
      priceChart,
      rsiChart,
      candleSeries,
      volumeSeries,
      ma7,
      ma25,
      rsiSeries,
      markers,
      data: [],
      rsiValues: [],
    };
    setChartVersion((value) => value + 1);

    return () => {
      resizeObserver.disconnect();
      priceChart.timeScale().unsubscribeVisibleLogicalRangeChange(syncPriceRange);
      rsiChart.timeScale().unsubscribeVisibleLogicalRangeChange(syncRsiRange);
      chartRef.current = null;
      priceChart.remove();
      rsiChart.remove();
    };
  }, []);

  /**
   * 2) Live data: WebSocket ticks and REST refreshes stream into the series
   * without ever rebuilding the chart. The viewport is preserved — a user
   * pinned to the right edge follows the newest candle, a scrolled-back view
   * stays where it is.
   */
  useEffect(() => {
    const bundle = chartRef.current;
    if (!bundle || candles.length === 0) return;

    const latest = candles[candles.length - 1];
    const previous = bundle.data[bundle.data.length - 1];
    const sameSeries =
      bundle.data.length === candles.length && previous !== undefined && previous.time === latest.time;
    const prevRange = sameSeries ? null : bundle.priceChart.timeScale().getVisibleLogicalRange();
    const prevLength = bundle.data.length;

    if (sameSeries) {
      bundle.candleSeries.update({ ...latest, time: toTime(latest.time) });
      bundle.volumeSeries.update({ time: toTime(latest.time), value: latest.volume, color: volumeColor(latest) });
    } else {
      bundle.candleSeries.setData(candles.map((candle) => ({ ...candle, time: toTime(candle.time) })));
      bundle.volumeSeries.setData(
        candles.map((candle) => ({ time: toTime(candle.time), value: candle.volume, color: volumeColor(candle) })),
      );
    }

    const rsi = calculateRSI(candles, rsiPeriod);
    bundle.data = candles;
    bundle.rsiValues = rsi;
    bundle.rsiSeries.setData(
      candles.flatMap((candle, index) => {
        const value = rsi[index];
        return value === null ? [] : [{ time: toTime(candle.time), value }];
      }),
    );
    bundle.ma7.setData(calculateSMA(candles, 7).map((point) => ({ ...point, time: toTime(point.time) })));
    bundle.ma25.setData(calculateSMA(candles, 25).map((point) => ({ ...point, time: toTime(point.time) })));

    if (!sameSeries) {
      const timeScale = bundle.priceChart.timeScale();
      // Snap to the newest candles when the view was at the right edge (or empty);
      // otherwise keep the user's position within the new data.
      const atEdge = prevRange !== null && prevRange.to >= prevLength - 2.5;
      const range =
        prevRange === null || atEdge
          ? { from: Math.max(0, candles.length - 105), to: candles.length + 5 }
          : {
              from: Math.max(0, prevRange.from),
              to: Math.min(candles.length + 5, Math.max(prevRange.from + 10, prevRange.to)),
            };
      timeScale.setVisibleLogicalRange(range);
      bundle.rsiChart.timeScale().setVisibleLogicalRange(range);
    }

    setLegend({
      open: latest.open,
      high: latest.high,
      low: latest.low,
      close: latest.close,
      rsi: rsi[rsi.length - 1] ?? 50,
    });
  }, [candles, rsiPeriod, chartVersion]);

  /**
   * 3) Signal and formation overlays: added and removed surgically whenever
   * the selection changes — the chart itself is never rebuilt.
   */
  useEffect(() => {
    const bundle = chartRef.current;
    if (!bundle || chartVersion === 0) return;

    const extraSeries: { chart: IChartApi; series: ISeriesApi<'Line'> }[] = [];
    const priceLines: IPriceLine[] = [];
    const markerList: SeriesMarker<Time>[] = [];

    if (signal) {
      const isBullish = signal.direction === 'bullish';
      const signalColor = isBullish ? '#27d9ae' : '#fb7185';
      const priceDivergence = bundle.priceChart.addSeries(LineSeries, {
        color: signalColor,
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      priceDivergence.setData([
        { time: toTime(signal.startTime), value: signal.priceStart },
        { time: toTime(signal.endTime), value: signal.priceEnd },
      ]);
      extraSeries.push({ chart: bundle.priceChart, series: priceDivergence });

      const rsiDivergence = bundle.rsiChart.addSeries(LineSeries, {
        color: signalColor,
        lineWidth: 2,
        lineStyle: LineStyle.Dashed,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      rsiDivergence.setData([
        { time: toTime(signal.startTime), value: signal.rsiStart },
        { time: toTime(signal.endTime), value: signal.rsiEnd },
      ]);
      extraSeries.push({ chart: bundle.rsiChart, series: rsiDivergence });

      markerList.push(
        {
          time: toTime(signal.startTime),
          position: isBullish ? 'belowBar' : 'aboveBar',
          color: signalColor,
          shape: 'circle',
          text: '1',
          size: 1.2,
        },
        {
          time: toTime(signal.endTime),
          position: isBullish ? 'belowBar' : 'aboveBar',
          color: signalColor,
          shape: 'circle',
          text: isBullish ? 'Бычья дивергенция' : 'Медвежья дивергенция',
          size: 1.5,
        },
      );
    }

    if (formation) {
      const bullish = formation.direction === 'bullish';
      const formationColor = bullish ? '#27d9ae' : '#fb7185';
      const lowSweep = formation.pattern === 'low_sweep';
      const imbalance = formation.pattern === 'imbalance_50';

      if (imbalance) {
        // The 50% Fibonacci level of the move plus the two borders of the gap.
        priceLines.push(
          bundle.candleSeries.createPriceLine({
            price: formation.level,
            color: formationColor,
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: 'FIB 50%',
          }),
        );
        const zoneColor = bullish ? 'rgba(39, 217, 174, 0.5)' : 'rgba(251, 113, 133, 0.5)';
        if (formation.zoneLow !== undefined) {
          priceLines.push(
            bundle.candleSeries.createPriceLine({
              price: formation.zoneLow,
              color: zoneColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'ИМБ',
            }),
          );
        }
        if (formation.zoneHigh !== undefined) {
          priceLines.push(
            bundle.candleSeries.createPriceLine({
              price: formation.zoneHigh,
              color: zoneColor,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: 'ИМБ',
            }),
          );
        }
      } else {
        priceLines.push(
          bundle.candleSeries.createPriceLine({
            price: formation.level,
            color: formationColor,
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
            title: lowSweep ? 'ЛОУ' : 'ХАЙ',
          }),
        );
      }

      markerList.push(
        {
          time: toTime(formation.levelTime),
          position: (imbalance ? bullish : lowSweep) ? 'belowBar' : 'aboveBar',
          color: bullish ? 'rgba(39, 217, 174, 0.55)' : 'rgba(251, 113, 133, 0.55)',
          shape: 'circle',
          text: imbalance ? 'импульс' : lowSweep ? 'прошлый лоу' : 'прошлый хай',
          size: 1,
        },
        {
          time: toTime(formation.candleTime),
          position: (imbalance ? bullish : lowSweep) ? 'belowBar' : 'aboveBar',
          color: formationColor,
          shape: (imbalance ? bullish : lowSweep) ? 'arrowUp' : 'arrowDown',
          text: imbalance ? 'Имбаланс 50%' : lowSweep ? 'Свек лоя' : 'Свек хая',
          size: 1.5,
        },
      );
    }

    bundle.markers.setMarkers(markerList);

    return () => {
      for (const { chart, series } of extraSeries) chart.removeSeries(series);
      for (const line of priceLines) bundle.candleSeries.removePriceLine(line);
    };
  }, [signal, formation, chartVersion]);

  const positive = (legend?.close ?? 0) >= (legend?.open ?? 0);

  return (
    <div className="price-chart-wrap">
      <div className="chart-legend">
        <div className="chart-legend-symbol">
          <strong>{getCoin(symbol).base}/USDT</strong>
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
      <div className="chart-live-pill"><i />LIVE</div>
      <div ref={priceContainerRef} className="price-chart" />
      <div className="rsi-heading">
        <span>RSI <i>{rsiPeriod}</i></span>
        <b>{legend?.rsi.toFixed(2) ?? '—'}</b>
      </div>
      <div ref={rsiContainerRef} className="rsi-chart" />
    </div>
  );
}