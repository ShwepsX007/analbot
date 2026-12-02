import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { DivergenceSignal, DivergenceType } from '../types';
import { divergenceLabel } from '../types';

export function CoinIcon({ base, color, size = 30 }: { base: string; color: string; size?: number }) {
  return (
    <span
      className="coin-icon"
      style={{
        width: size,
        height: size,
        color,
        background: `${color}14`,
        borderColor: `${color}30`,
        fontSize: size < 28 ? 9 : 10,
      }}
    >
      {base.slice(0, 3)}
    </span>
  );
}

export function DirectionIcon({ type, size = 16 }: { type: DivergenceType; size?: number }) {
  if (type.includes('bullish')) return <ArrowUpRight size={size} />;
  if (type.includes('bearish')) return <ArrowDownRight size={size} />;
  return <Minus size={size} />;
}

export default function SignalBadge({ signal, compact = false }: { signal: DivergenceSignal; compact?: boolean }) {
  return (
    <span className={`signal-badge ${signal.direction} ${compact ? 'compact' : ''}`}>
      <DirectionIcon type={signal.type} size={compact ? 13 : 15} />
      {compact ? (signal.kind === 'regular' ? 'Regular' : 'Hidden') : divergenceLabel(signal.type)}
    </span>
  );
}

export function ConfidenceMeter({ value }: { value: number }) {
  return (
    <div className="confidence-meter">
      <div className="confidence-track"><i style={{ width: `${value}%` }} /></div>
      <b>{value}%</b>
    </div>
  );
}