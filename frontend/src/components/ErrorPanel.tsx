import { WarningIcon } from './WarningIcon';

interface Props {
  title: string;
  message: string;
  retryLabel: string;
  onRetry: () => void;
  retrying?: boolean;
}

/** 조회 실패 시 빈 화면 대신 보여주는 안내 (FEAT-008) */
export function ErrorPanel({ title, message, retryLabel, onRetry, retrying }: Props) {
  return (
    <div className="card error-panel" role="alert">
      <WarningIcon />
      <div className="error-panel-text">
        <strong>{title}</strong>
        <p>{message}</p>
      </div>
      <button className="btn" onClick={onRetry} disabled={retrying}>
        {retrying ? '조회 중…' : retryLabel}
      </button>
    </div>
  );
}
