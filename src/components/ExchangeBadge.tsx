import type { ExchangeId } from '../types';
import { getExchange } from '../data/exchanges';

export function ExchangeBadge({ id }: { id: ExchangeId }) {
  const adapter = getExchange(id);
  return (
    <span
      className="exchange-badge"
      style={{ color: adapter.color, borderColor: `${adapter.color}55`, background: `${adapter.color}14` }}
      title={`${adapter.label} — данные этой биржи`}
    >
      {adapter.short}
    </span>
  );
}

export default ExchangeBadge;
