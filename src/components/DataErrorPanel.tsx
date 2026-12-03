import { RefreshCw, WifiOff } from 'lucide-react';

interface DataErrorPanelProps {
  title: string;
  message: string;
  onRetry: () => void;
  compact?: boolean;
}

export default function DataErrorPanel({ title, message, onRetry, compact = false }: DataErrorPanelProps) {
  return (
    <div className={`data-error ${compact ? 'compact' : ''}`} role="alert">
      <span className="data-error-icon"><WifiOff size={compact ? 15 : 18} /></span>
      <div className="data-error-copy">
        <b>{title}</b>
        <p>{message}</p>
      </div>
      <button type="button" className="data-error-retry" onClick={onRetry}>
        <RefreshCw size={13} />
        Повторить запрос
      </button>
    </div>
  );
}
