import type { Candle, Coin, Timeframe } from '../types';

export const COINS: Coin[] = [
  { symbol: 'BTCUSDT', base: 'BTC', name: 'Bitcoin', price: 97420, volume24h: 28_400_000_000, volatility: 0.0018, color: '#f7931a' },
  { symbol: 'ETHUSDT', base: 'ETH', name: 'Ethereum', price: 3420, volume24h: 14_800_000_000, volatility: 0.0025, color: '#8a9cff' },
  { symbol: 'SOLUSDT', base: 'SOL', name: 'Solana', price: 214.6, volume24h: 4_200_000_000, volatility: 0.0041, color: '#9945ff' },
  { symbol: 'BNBUSDT', base: 'BNB', name: 'BNB', price: 688.4, volume24h: 1_900_000_000, volatility: 0.0023, color: '#f3ba2f' },
  { symbol: 'XRPUSDT', base: 'XRP', name: 'XRP', price: 2.42, volume24h: 3_700_000_000, volatility: 0.0037, color: '#a7b0bd' },
  { symbol: 'DOGEUSDT', base: 'DOGE', name: 'Dogecoin', price: 0.386, volume24h: 2_800_000_000, volatility: 0.0046, color: '#c2a633' },
  { symbol: 'ADAUSDT', base: 'ADA', name: 'Cardano', price: 1.042, volume24h: 1_250_000_000, volatility: 0.0038, color: '#6aa8ff' },
  { symbol: 'AVAXUSDT', base: 'AVAX', name: 'Avalanche', price: 43.8, volume24h: 890_000_000, volatility: 0.0044, color: '#ff6b6b' },
  { symbol: 'LINKUSDT', base: 'LINK', name: 'Chainlink', price: 22.7, volume24h: 740_000_000, volatility: 0.0039, color: '#5b8cff' },
  { symbol: 'DOTUSDT', base: 'DOT', name: 'Polkadot', price: 8.92, volume24h: 420_000_000, volatility: 0.0041, color: '#e6007a' },
  { symbol: 'LTCUSDT', base: 'LTC', name: 'Litecoin', price: 112.3, volume24h: 510_000_000, volatility: 0.0029, color: '#b8c1cc' },
  { symbol: 'NEARUSDT', base: 'NEAR', name: 'NEAR Protocol', price: 5.84, volume24h: 360_000_000, volatility: 0.0048, color: '#62e6b7' },
  { symbol: 'ARBUSDT', base: 'ARB', name: 'Arbitrum', price: 0.924, volume24h: 290_000_000, volatility: 0.0049, color: '#66c8ff' },
  { symbol: 'OPUSDT', base: 'OP', name: 'Optimism', price: 2.13, volume24h: 220_000_000, volatility: 0.0047, color: '#ff5f5f' },
  { symbol: 'SUIUSDT', base: 'SUI', name: 'Sui', price: 3.66, volume24h: 680_000_000, volatility: 0.0052, color: '#7aa7ff' },
  { symbol: 'APTUSDT', base: 'APT', name: 'Aptos', price: 11.48, volume24h: 180_000_000, volatility: 0.0046, color: '#7ce7d4' },
];

const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14_400,
  '1d': 86_400,
};

const SETUPS: Record<string, Partial<Record<Timeframe, 'bullish' | 'bearish'>>> = {
  BTCUSDT: { '4h': 'bearish', '1d': 'bearish' },
  ETHUSDT: { '1h': 'bullish', '4h': 'bullish' },
  SOLUSDT: { '15m': 'bearish', '1h': 'bearish' },
  BNBUSDT: { '1h': 'bearish' },
  XRPUSDT: { '15m': 'bullish', '4h': 'bullish' },
  DOGEUSDT: { '1h': 'bullish' },
  ADAUSDT: { '4h': 'bearish', '1h': 'bearish' },
  AVAXUSDT: { '1h': 'bullish' },
  LINKUSDT: { '15m': 'bearish' },
  DOTUSDT: { '4h': 'bullish' },
  LTCUSDT: { '1h': 'bearish' },
  NEARUSDT: { '15m': 'bullish' },
  ARBUSDT: { '1h': 'bullish' },
  OPUSDT: { '4h': 'bearish' },
  SUIUSDT: { '15m': 'bullish', '1h': 'bullish' },
  APTUSDT: { '4h': 'bearish' },
};

function hashSeed(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  return function random() {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const candleCache = new Map<string, Candle[]>();

export function getCoin(symbol: string): Coin {
  return COINS.find((coin) => coin.symbol === symbol) || COINS[0];
}

export function generateCandles(symbol: string, timeframe: Timeframe): Candle[] {
  const key = `${symbol}-${timeframe}`;
  const cached = candleCache.get(key);
  if (cached) return cached.map((candle) => ({ ...candle }));

  const coin = COINS.find((item) => item.symbol === symbol) || COINS[0];
  const random = mulberry32(hashSeed(key));
  const count = 300;
  const setup = SETUPS[symbol]?.[timeframe];
  const returns: number[] = [];

  for (let i = 0; i < count; i += 1) {
    const cycle = Math.sin(i / 21) * coin.volatility * 0.16;
    returns.push((random() - 0.495) * coin.volatility * 2 + cycle);
  }

  if (setup === 'bearish') {
    for (let i = 218; i < 236; i += 1) returns[i] = 0.0042 + (random() - 0.5) * 0.0008;
    for (let i = 236; i < 248; i += 1) returns[i] = -0.0031 + (random() - 0.5) * 0.0007;
    for (let i = 248; i < 271; i += 1) returns[i] = 0.00215 + (random() - 0.5) * 0.00045;
    for (let i = 271; i < 285; i += 1) returns[i] = -0.0033 + (random() - 0.5) * 0.0007;
    for (let i = 285; i < count; i += 1) returns[i] = -0.0005 + (random() - 0.5) * 0.0014;
  } else if (setup === 'bullish') {
    for (let i = 218; i < 236; i += 1) returns[i] = -0.0042 + (random() - 0.5) * 0.0008;
    for (let i = 236; i < 248; i += 1) returns[i] = 0.0031 + (random() - 0.5) * 0.0007;
    for (let i = 248; i < 271; i += 1) returns[i] = -0.00215 + (random() - 0.5) * 0.00045;
    for (let i = 271; i < 285; i += 1) returns[i] = 0.0034 + (random() - 0.5) * 0.0007;
    for (let i = 285; i < count; i += 1) returns[i] = 0.0005 + (random() - 0.5) * 0.0014;
  }

  const closes: number[] = [];
  let price = coin.price * 0.91;
  for (let i = 0; i < count; i += 1) {
    price *= Math.exp(returns[i]);
    closes.push(price);
  }

  const scale = coin.price / closes[closes.length - 1];
  const step = TIMEFRAME_SECONDS[timeframe];
  const currentBucket = Math.floor(Date.now() / 1000 / step) * step;
  const startTime = currentBucket - (count - 1) * step;
  const candles: Candle[] = [];

  for (let i = 0; i < count; i += 1) {
    const close = closes[i] * scale;
    const open = i === 0 ? close * (1 - returns[i]) : closes[i - 1] * scale;
    const spread = Math.max(Math.abs(close - open), close * coin.volatility * 0.32);
    const high = Math.max(open, close) + spread * (0.3 + random() * 0.75);
    const low = Math.max(0.000001, Math.min(open, close) - spread * (0.3 + random() * 0.75));
    const baseVolume = coin.volume24h / 24 / (3600 / step);
    const volume = baseVolume * (0.55 + random() * 1.1) * (1 + Math.abs(returns[i]) / coin.volatility);
    candles.push({
      time: startTime + i * step,
      open,
      high,
      low,
      close,
      volume,
    });
  }

  candleCache.set(key, candles);
  return candles.map((candle) => ({ ...candle }));
}

export function getTimeframeSeconds(timeframe: Timeframe): number {
  return TIMEFRAME_SECONDS[timeframe];
}

export function getCoinChange(symbol: string, timeframe: Timeframe): number {
  const candles = generateCandles(symbol, timeframe);
  const last = candles[candles.length - 1].close;
  const reference = candles[Math.max(0, candles.length - 25)].close;
  return ((last - reference) / reference) * 100;
}