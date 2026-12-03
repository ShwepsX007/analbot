import { ArrowDownRight, ArrowUpRight, Info, TrendingUp, X } from 'lucide-react';
import ExchangeBadge from './ExchangeBadge';
import { getCoin } from '../data/coins';
import { barsAgoLabel } from '../lib/signals';
import { formatPrice, type FormationSignal } from '../types';
import { ScoreMeter } from './SignalBadge';

export default function FormationDetails({ formation, onClose }: { formation: FormationSignal; onClose: () => void }) {
  const coin = getCoin(formation.symbol);
  const sweepAtr = formation.atr > 0 ? (formation.level - formation.low) / formation.atr : 0;

  return (
    <div className="signal-details">
      <div className="signal-details-head">
        <div>
          <span className="signal-badge bullish">
            <ArrowUpRight size={15} />
            Свек прошлого лоя
          </span>
          <h3>{coin.base}/USDT <i>·</i> {formation.timeframe.toUpperCase()} <ExchangeBadge id={formation.exchange} /></h3>
        </div>
        <button className="icon-button subtle" onClick={onClose} aria-label="Скрыть сигнал"><X size={16} /></button>
      </div>
      <p className="signal-explanation">
        Фитиль пробил предыдущий минимум, но свеча закрылась выше уровня — всё тело осталось в диапазоне.
        Продавцы не смогли удержать цену под поддержкой: типичный сбор ликвидности и отказ от новых минимумов.
      </p>
      <div className="pivot-comparison">
        <div className="pivot-column">
          <span>Уровень · прошлый лоу</span>
          <strong>{formatPrice(formation.level)}</strong>
          <small>прокол −{formation.sweepDepthPct.toFixed(2)}% · {sweepAtr.toFixed(2)} ATR</small>
        </div>
        <div className="pivot-arrow bullish">
          <span className="price-direction"><ArrowDownRight size={15} /></span>
          <i />
          <span className="rsi-direction"><TrendingUp size={15} /></span>
        </div>
        <div className="pivot-column second">
          <span>Свеча · закрытие</span>
          <strong>{formatPrice(formation.close)}</strong>
          <small>минимум {formatPrice(formation.low)}</small>
        </div>
      </div>
      <div className="signal-score-row">
        <span>Оценка сигнала · {barsAgoLabel(formation.ageBars)}</span>
        <ScoreMeter value={formation.score} />
      </div>
      <div className="signal-note">
        <Info size={14} />
        <span>Свип уровня — это повод для анализа, а не самостоятельная рекомендация к сделке.</span>
      </div>
      <div className="signal-bias bullish">
        <TrendingUp size={16} />
        <span>Отказ от пробоя поддержки — потенциальное ослабление продавцов</span>
      </div>
    </div>
  );
}