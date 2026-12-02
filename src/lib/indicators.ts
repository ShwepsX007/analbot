import type { Candle, Coin, DivergenceSignal, DivergenceType, ExchangeId, ScanSettings, Timeframe } from '../types';

export function calculateRSI(candles: Candle[], period: number): (number | null)[] {
  const result: (number | null)[] = Array(candles.length).fill(null);
  if (candles.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = candles[i].close - candles[i - 1].close;
    gainSum += Math.max(change, 0);
    lossSum += Math.max(-change, 0);
  }

  let averageGain = gainSum / period;
  let averageLoss = lossSum / period;
  result[period] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);

  for (let i = period + 1; i < candles.length; i += 1) {
    const change = candles[i].close - candles[i - 1].close;
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[i] = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  }

  return result;
}

interface Pivot {
  index: number;
  price: number;
  rsi: number;
}

function findPivots(
  candles: Candle[],
  rsi: (number | null)[],
  strength: number,
  type: 'high' | 'low',
): Pivot[] {
  const pivots: Pivot[] = [];
  for (let i = strength; i < candles.length - strength; i += 1) {
    const rsiValue = rsi[i];
    if (rsiValue === null) continue;
    const price = type === 'high' ? candles[i].high : candles[i].low;
    let valid = true;
    for (let offset = 1; offset <= strength; offset += 1) {
      const left = type === 'high' ? candles[i - offset].high : candles[i - offset].low;
      const right = type === 'high' ? candles[i + offset].high : candles[i + offset].low;
      if ((type === 'high' && (price <= left || price <= right)) || (type === 'low' && (price >= left || price >= right))) {
        valid = false;
        break;
      }
    }
    if (valid) pivots.push({ index: i, price, rsi: rsiValue });
  }
  return pivots;
}

function buildSignal(
  exchange: ExchangeId,
  coin: Coin,
  volume24h: number,
  timeframe: Timeframe,
  type: DivergenceType,
  first: Pivot,
  second: Pivot,
  candles: Candle[],
  rsiPeriod: number,
): DivergenceSignal {
  const kind = type.startsWith('hidden') ? 'hidden' : 'regular';
  const direction = type.includes('bullish') ? 'bullish' : 'bearish';
  const rsiDistance = Math.abs(second.rsi - first.rsi);
  const recentVolume = candles.slice(-20).reduce((sum, candle) => sum + candle.volume, 0) / 20;
  const previousVolume = candles.slice(-60, -20).reduce((sum, candle) => sum + candle.volume, 0) / 40;
  const volumeRatio = previousVolume > 0 ? recentVolume / previousVolume : 1;
  const confidence = Math.min(97, Math.round(53 + rsiDistance * 1.5 + Math.min(volumeRatio, 1.8) * 8 + (kind === 'regular' ? 5 : 1)));

  return {
    id: `${exchange}-${coin.symbol}-${timeframe}-${type}-${candles[second.index].time}`,
    exchange,
    symbol: coin.symbol,
    timeframe,
    type,
    kind,
    direction,
    startTime: candles[first.index].time,
    endTime: candles[second.index].time,
    priceStart: first.price,
    priceEnd: second.price,
    rsiStart: first.rsi,
    rsiEnd: second.rsi,
    confidence,
    volume24h,
    rsiPeriod,
    detectedAt: Date.now(),
  };
}

export function detectDivergences(
  exchange: ExchangeId,
  coin: Coin,
  volume24h: number,
  timeframe: Timeframe,
  candles: Candle[],
  settings: ScanSettings,
): DivergenceSignal[] {
  const rsi = calculateRSI(candles, settings.rsiPeriod);
  const signals: DivergenceSignal[] = [];
  const minPriceChange = 0.0008;

  const inspect = (type: 'high' | 'low') => {
    const pivots = findPivots(candles, rsi, settings.pivotStrength, type);
    const recent = pivots.slice(-4);
    for (let i = 1; i < recent.length; i += 1) {
      const first = recent[i - 1];
      const second = recent[i];
      const distance = second.index - first.index;
      if (distance < settings.pivotStrength * 2 || distance > 90) continue;
      if (second.index < candles.length - 45) continue;

      const priceChange = (second.price - first.price) / first.price;
      const rsiChange = second.rsi - first.rsi;
      let typeFound: DivergenceType | null = null;

      if (type === 'high') {
        if (settings.regular && priceChange > minPriceChange && rsiChange < -2 && first.rsi > 53) typeFound = 'bearish';
        if (settings.hidden && priceChange < -minPriceChange && rsiChange > 2) typeFound = 'hidden_bearish';
      } else {
        if (settings.regular && priceChange < -minPriceChange && rsiChange > 2 && first.rsi < 47) typeFound = 'bullish';
        if (settings.hidden && priceChange > minPriceChange && rsiChange < -2) typeFound = 'hidden_bullish';
      }

      if (typeFound) signals.push(buildSignal(exchange, coin, volume24h, timeframe, typeFound, first, second, candles, settings.rsiPeriod));
    }
  };

  inspect('high');
  inspect('low');

  const unique = new Map<string, DivergenceSignal>();
  signals.forEach((signal) => unique.set(`${signal.type}-${signal.endTime}`, signal));
  return Array.from(unique.values())
    .sort((a, b) => b.endTime - a.endTime || b.confidence - a.confidence)
    .slice(0, 1);
}

export function calculateSMA(candles: Candle[], period: number): { time: number; value: number }[] {
  const result: { time: number; value: number }[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i += 1) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) result.push({ time: candles[i].time, value: sum / period });
  }
  return result;
}

export function getLatestRSI(candles: Candle[], period: number): number {
  const rsi = calculateRSI(candles, period);
  for (let i = rsi.length - 1; i >= 0; i -= 1) {
    if (rsi[i] !== null) return rsi[i] as number;
  }
  return 50;
}