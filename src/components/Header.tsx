import { useEffect, useState } from 'react';
import { Activity, CandlestickChart, Waves } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useTerminal } from '../context/TerminalContext';
import { getExchangeMeta } from '../data/exchanges';

export default function Header() {
  const { exchange, marketStatus, hasUnseenSignals, signals, isScanning, markSignalsSeen } = useTerminal();
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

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
        <span className="nav-item nav-soon">
          <span>Свечные формации</span>
          <small>скоро</small>
        </span>
      </nav>

      <div className="header-status">
        <span className={`feed-status ${marketStatus}`}><i />{marketStatus === 'online' ? `${getExchangeMeta(exchange).name.toUpperCase()} · LIVE` : marketStatus === 'loading' ? 'ПОДКЛЮЧЕНИЕ…' : 'НЕТ СОЕДИНЕНИЯ'}</span>
        <span className="header-clock">{clock.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} <i>UTC{clock.getTimezoneOffset() <= 0 ? '+' : '−'}{Math.abs(clock.getTimezoneOffset() / 60)}</i></span>
      </div>
    </header>
  );
}