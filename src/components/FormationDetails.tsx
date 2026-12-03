import { ArrowDownRight, ArrowUpRight, Info, TrendingDown, TrendingUp, X } from 'lucide-react';
import ExchangeBadge from './ExchangeBadge';
import { getCoin } from '../data/coins';
import { barsAgoLabel } from '../lib/signals';
import { formatPrice, formationPatternLabel, type FormationSignal } from '../types';
import { ScoreMeter } from './SignalBadge';

export default function FormationDetails({ formation, onClose }: { formation: FormationSignal; onClose: () => void }) {
  const coin = getCoin(formation.symbol);
  const bullish = formation.direction === 'bullish';
  const lowSweep = formation.pattern === 'low_sweep';
  const imbalance = formation.pattern === 'imbalance_50';
  const sweepAtr = formation.atr > 0 ? Math.abs(formation.level - (lowSweep ? formation.low : formation.high)) / formation.atr : 0;
  const biasIcon = bullish ? <TrendingUp size={16} /> : <TrendingDown size={16} />;
  const gapAtr = formation.atr > 0 && formation.zoneLow !== undefined && formation.zoneHigh !== undefined
    ? (formation.zoneHigh - formation.zoneLow) / formation.atr
    : 0;

  return (
    <div className="signal-details">
      <div className="signal-details-head">
        <div>
          <span className={`signal-badge ${formation.direction}`}>
            {bullish ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}
            {formationPatternLabel(formation.pattern)}
          </span>
          <h3>{coin.base}/USDT <i>·</i> {formation.timeframe.toUpperCase()} <ExchangeBadge id={formation.exchange} /></h3>
        </div>
        <button className="icon-button subtle" onClick={onClose} aria-label="Скрыть сигнал"><X size={16} /></button>
      </div>
      <p className="signal-explanation">
        {imbalance
          ? bullish
            ? 'Импульсная свеча оставила между фитилями предыдущей и следующей свечи разрыв — незакрытый имбаланс. Цена вернулась в эту зону, и уровень 50% по Фибоначчи движения проходит прямо через неё: классическая точка входа откатом.'
            : 'Импульс вниз оставил между фитилями предыдущей и следующей свечи разрыв — незакрытый имбаланс. Цена вернулась в эту зону, и уровень 50% по Фибоначчи движения проходит прямо через неё: классическая точка выхода откатом.'
          : lowSweep
            ? 'Фитиль пробил предыдущий минимум, но свеча закрылась выше уровня — всё тело осталось в диапазоне. Продавцы не смогли удержать цену под поддержкой: типичный сбор ликвидности и отказ от новых минимумов.'
            : 'Фитиль пробил предыдущий максимум, но свеча закрылась ниже уровня — всё тело осталось в диапазоне. Покупатели не смогли удержать цену над сопротивлением: типичный сбор ликвидности и отказ от новых максимумов.'}
      </p>
      <div className="pivot-comparison">
        <div className="pivot-column">
          <span>
            {imbalance
              ? (bullish ? '50% Фибо · бычье движение' : '50% Фибо · медвежье движение')
              : lowSweep ? 'Уровень · прошлый лоу' : 'Уровень · прошлый хай'}
          </span>
          <strong>{formatPrice(formation.level)}</strong>
          <small>
            {imbalance
              ? `зона ${formatPrice(formation.zoneLow ?? formation.level)}–${formatPrice(formation.zoneHigh ?? formation.level)} · ${gapAtr.toFixed(2)} ATR`
              : `прокол ${bullish ? '−' : '+'}${formation.sweepDepthPct.toFixed(2)}% · ${sweepAtr.toFixed(2)} ATR`}
          </small>
        </div>
        <div className={`pivot-arrow ${formation.direction}`}>
          <span className="price-direction">{bullish ? <ArrowDownRight size={15} /> : <ArrowUpRight size={15} />}</span>
          <i />
          <span className="rsi-direction">{bullish ? <TrendingUp size={15} /> : <TrendingDown size={15} />}</span>
        </div>
        <div className="pivot-column second">
          <span>Свеча · закрытие</span>
          <strong>{formatPrice(formation.close)}</strong>
          <small>
            {imbalance
              ? `движение ${formatPrice(formation.legLow ?? formation.low)} → ${formatPrice(formation.legHigh ?? formation.high)}`
              : `${lowSweep ? 'минимум' : 'максимум'} ${formatPrice(lowSweep ? formation.low : formation.high)}`}
          </small>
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
      <div className={`signal-bias ${formation.direction}`}>
        {biasIcon}
        <span>
          {imbalance
            ? bullish
              ? 'Цена тестирует 50% имбаланса — отбой возможен, если зона удержится'
              : 'Цена тестируется 50% имбаланса — откат возможен, если зона удержится'
            : bullish
              ? 'Отказ от пробоя поддержки — потенциальное ослабление продавцов'
              : 'Отказ от пробоя сопротивления — потенциальное ослабление покупателей'}
        </span>
      </div>
    </div>
  );
}