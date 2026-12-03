import type { Coin, Timeframe } from '../types';

/**
 * Coins tracked by the terminal. Prices and volumes always come from the
 * selected exchange; this list is only a fallback used before the exchange
 * universe is loaded (and for well-known names/colours).
 */
export const COINS: Coin[] = [
  { symbol: 'BTCUSDT', base: 'BTC', name: 'Bitcoin', color: '#f7931a' },
  { symbol: 'ETHUSDT', base: 'ETH', name: 'Ethereum', color: '#8a9cff' },
  { symbol: 'SOLUSDT', base: 'SOL', name: 'Solana', color: '#9945ff' },
  { symbol: 'BNBUSDT', base: 'BNB', name: 'BNB', color: '#f3ba2f' },
  { symbol: 'XRPUSDT', base: 'XRP', name: 'XRP', color: '#a7b0bd' },
  { symbol: 'DOGEUSDT', base: 'DOGE', name: 'Dogecoin', color: '#c2a633' },
  { symbol: 'ADAUSDT', base: 'ADA', name: 'Cardano', color: '#6aa8ff' },
  { symbol: 'AVAXUSDT', base: 'AVAX', name: 'Avalanche', color: '#ff6b6b' },
  { symbol: 'LINKUSDT', base: 'LINK', name: 'Chainlink', color: '#5b8cff' },
  { symbol: 'DOTUSDT', base: 'DOT', name: 'Polkadot', color: '#e6007a' },
  { symbol: 'LTCUSDT', base: 'LTC', name: 'Litecoin', color: '#b8c1cc' },
  { symbol: 'NEARUSDT', base: 'NEAR', name: 'NEAR Protocol', color: '#62e6b7' },
  { symbol: 'ARBUSDT', base: 'ARB', name: 'Arbitrum', color: '#66c8ff' },
  { symbol: 'OPUSDT', base: 'OP', name: 'Optimism', color: '#ff5f5f' },
  { symbol: 'SUIUSDT', base: 'SUI', name: 'Sui', color: '#7aa7ff' },
  { symbol: 'APTUSDT', base: 'APT', name: 'Aptos', color: '#7ce7d4' },
];

const PALETTE = [
  '#f7931a', '#8a9cff', '#9945ff', '#f3ba2f', '#a7b0bd', '#c2a633',
  '#6aa8ff', '#ff6b6b', '#5b8cff', '#e6007a', '#b8c1cc', '#62e6b7',
  '#66c8ff', '#ff5f5f', '#7aa7ff', '#7ce7d4', '#ffb86b', '#b39dfb',
];

const BY_SYMBOL = new Map(COINS.map((coin) => [coin.symbol, coin]));
const dynamic = new Map<string, Coin>();

function colorFor(base: string): string {
  let hash = 0;
  for (let i = 0; i < base.length; i += 1) hash = (hash * 31 + base.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/** Builds (or reuses) a coin descriptor for any exchange symbol. */
export function coinFromBase(base: string): Coin {
  const symbol = `${base}USDT`;
  const known = BY_SYMBOL.get(symbol);
  if (known) return known;
  const cached = dynamic.get(base);
  if (cached) return cached;
  const coin: Coin = { symbol, base, name: base, color: colorFor(base) };
  dynamic.set(base, coin);
  return coin;
}

export function getCoin(symbol: string): Coin {
  const known = BY_SYMBOL.get(symbol);
  if (known) return known;
  const base = symbol.replace(/_?USDT$/i, '');
  return coinFromBase(base);
}

const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14_400,
  '1d': 86_400,
};

export function getTimeframeSeconds(timeframe: Timeframe): number {
  return TIMEFRAME_SECONDS[timeframe];
}
