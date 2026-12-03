import { useMarketData } from '../context/MarketDataContext';
import { EXCHANGE_LIST } from '../data/exchanges';

export default function ExchangeSwitcher({ variant = 'default' }: { variant?: 'default' | 'compact' }) {
  const { exchange, setExchange } = useMarketData();

  return (
    <div className={`exchange-switcher ${variant}`} role="group" aria-label="Биржа">
      {EXCHANGE_LIST.map((item) => (
        <button
          key={item.id}
          type="button"
          className={item.id === exchange ? 'active' : ''}
          aria-pressed={item.id === exchange}
          title={`${item.label} · REST + WebSocket`}
          onClick={() => setExchange(item.id)}
        >
          <i style={{ background: item.color }} />
          <span>{variant === 'compact' ? item.short : item.label}</span>
        </button>
      ))}
    </div>
  );
}
