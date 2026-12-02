import type { Coin, Timeframe } from '../types';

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

export function getCoin(symbol: string): Coin {
  return COINS.find((coin) => coin.symbol === symbol) || COINS[0];
}

export function getTimeframeSeconds(timeframe: Timeframe): number {
  return TIMEFRAME_SECONDS[timeframe];
}
