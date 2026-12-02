import type { Candle, ExchangeId, FeedStatus, MarketTicker, Timeframe } from '../../types';

export interface ExchangeAdapter {
  id: ExchangeId;
  name: string;
  getCandles: (symbol: string, timeframe: Timeframe, limit?: number) => Promise<Candle[]>;
  getTickers: (symbols: string[]) => Promise<MarketTicker[]>;
  subscribeCandles: (
    symbol: string,
    timeframe: Timeframe,
    onCandle: (candle: Candle, closed: boolean) => void,
    onStatus?: (status: Exclude<FeedStatus, 'polling'>) => void,
  ) => () => void;
}