import { useEffect, useState } from 'react';
import { Activity, CandlestickChart, Waves } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import ExchangeSwitcher from './ExchangeSwitcher';
import { useMarketData } from '../context/MarketDataContext';
import { useTerminal } from '../context/TerminalContext';

export default function Header() {
  const {
    hasUnseenSignals,
    signals,
    formationSignals,
    formationSettings,
    hasUnseenFormations,
    isScanning,
    markSignalsSeen,
    markFormationsSeen,
  } = useTerminal();
  const { exchangeLabel, streamStatus, candleStatus, tickerStatus, retry } = useMarketData();
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const offline = candleStatus === 'error' && tickerStatus === 'error';
  const feedState = offline ? 'offline' : streamStatus === 'live' ? 'live' : 'rest';
  const feedLabel = offline ? 'OFFLINE' : streamStatus === 'live' ? 'LIVE' : 'REST';

  return (
    <header className="app-header">
      <NavLink to="/" className="brand" aria-label="Analbot — терминал">
        <span className="brand-mark"><Activity size={20} strokeWidth={2.4} /></span>
        <span className="brand-copy">
          <strong>ANALBOT</strong>
          <small>FORMATION TERMINAL</small>
        </span>
      </NavLink>

      <nav className="main-nav" aria-label="Основная навигация">
        <NavLink to="/" className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
          <CandlestickChart size={16} />
          <span>Терминал</span>
        </NavLink>
        <NavLink
          to="/divergences"
          onClick={markSignalsSeen}
          className={({ isActive }) => `nav-item divergence-nav ${isActive ? 'active' : ''} ${hasUnseenSignals ? 'has-signal' : ''}`}
        >
          <Waves size={16} />
          <span>Дивергенции</span>
          {isScanning && <i className="nav-scanning-dot" />}
          {signals.length > 0 && <b>{signals.length}</b>}
        </NavLink>
        <NavLink
          to="/formations"
          onClick={markFormationsSeen}
          className={({ isActive }) => `nav-item formation-nav ${isActive ? 'active' : ''} ${hasUnseenFormations ? 'has-signal' : ''}`}
        >
          <CandlestickChart size={16} />
          <span>Свечные формации</span>
          {isScanning && formationSettings.timeframes.length > 0 && <i className="nav-scanning-dot" />}
          {formationSignals.length > 0 && <b>{formationSignals.length}</b>}
        </NavLink>
      </nav>

      <div className="header-status">
        <ExchangeSwitcher variant="compact" />
        <button
          type="button"
          className={`feed-status ${feedState}`}
          onClick={offline ? retry : undefined}
          title={offline ? `${exchangeLabel}: нет связи. Нажмите, чтобы повторить запрос` : `${exchangeLabel} · ${feedLabel}`}
        >
          <i />
          {exchangeLabel.toUpperCase()} · {feedLabel}
        </button>
        <span className="header-clock">{clock.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} <i>UTC{clock.getTimezoneOffset() <= 0 ? '+' : '−'}{Math.abs(clock.getTimezoneOffset() / 60)}</i></span>
      </div>
    </header>
  );
}
