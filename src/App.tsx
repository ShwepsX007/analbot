import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Header from './components/Header';
import { MarketDataProvider } from './context/MarketDataContext';
import { TerminalProvider } from './context/TerminalContext';
import DivergencesPage from './pages/DivergencesPage';
import TerminalPage from './pages/TerminalPage';

export default function App() {
  return (
    <BrowserRouter>
      <MarketDataProvider>
        <TerminalProvider>
          <div className="app-shell">
            <Header />
            <div className="app-content">
              <Routes>
                <Route path="/" element={<TerminalPage />} />
                <Route path="/divergences" element={<DivergencesPage />} />
              </Routes>
            </div>
            <footer className="app-footer">
              <span>ANALBOT <i>·</i> Formation Terminal</span>
              <span>RSI Divergence Engine v0.2 · Binance / Bybit / Gate</span>
              <span>Реальные данные бирж · Не является инвестиционной рекомендацией</span>
            </footer>
          </div>
        </TerminalProvider>
      </MarketDataProvider>
    </BrowserRouter>
  );
}
