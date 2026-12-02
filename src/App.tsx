import { BrowserRouter, Route, Routes } from 'react-router-dom';
import Header from './components/Header';
import { TerminalProvider } from './context/TerminalContext';
import DivergencesPage from './pages/DivergencesPage';
import TerminalPage from './pages/TerminalPage';

export default function App() {
  return (
    <BrowserRouter>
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
            <span>RSI Divergence Engine v0.1</span>
            <span>Публичные рыночные данные · Не является инвестиционной рекомендацией</span>
          </footer>
        </div>
      </TerminalProvider>
    </BrowserRouter>
  );
}