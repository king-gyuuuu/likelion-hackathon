// 위험도 표시: 배지(아이콘+글자), 미터(0~100 눈금 위 위치)
// 색만으로 구분하지 않도록 항상 아이콘과 글자가 함께 있다.
import { RISK_LABEL, RISK_THRESHOLD } from '../../format';
import type { RiskLevel } from '../../types/api';
import { AlertIcon, CheckIcon, XIcon } from '../Icons';

export function RiskIcon({ level, size = 12 }: { level: RiskLevel; size?: number }) {
  return (
    <span className={`risk-icon risk-icon-${level}`} aria-hidden="true">
      {level === 'low' ? <CheckIcon size={size} /> : level === 'suspicious' ? <AlertIcon size={size} /> : <XIcon size={size} />}
    </span>
  );
}

export function RiskBadge({ level, score }: { level: RiskLevel; score?: number }) {
  return (
    <span className={`risk-badge risk-badge-${level}`}>
      <RiskIcon level={level} />
      {RISK_LABEL[level]}
      {score != null && <b>{score}</b>}
    </span>
  );
}

/** 0~100 눈금 위에 위험 점수를 표시한다. 40·70 경계가 함께 보인다. */
export function RiskMeter({ score, level, compact = false }: { score: number; level: RiskLevel; compact?: boolean }) {
  const v = Math.max(0, Math.min(100, score));
  return (
    <div className={`meter${compact ? ' meter-compact' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={v} aria-label={`위험 점수 ${v}점, ${RISK_LABEL[level]}`}>
      <div className="meter-track">
        <span className="meter-band meter-band-low" style={{ width: `${RISK_THRESHOLD.suspicious}%` }} />
        <span className="meter-band meter-band-suspicious" style={{ width: `${RISK_THRESHOLD.high - RISK_THRESHOLD.suspicious}%` }} />
        <span className="meter-band meter-band-high" style={{ width: `${100 - RISK_THRESHOLD.high}%` }} />
        <span className={`meter-fill meter-fill-${level}`} style={{ width: `${Math.max(v, 1.5)}%` }} />
      </div>
      {!compact && (
        <div className="meter-scale" aria-hidden="true">
          <span style={{ left: 0 }}>0</span>
          <span style={{ left: `${RISK_THRESHOLD.suspicious}%` }}>40 의심</span>
          <span style={{ left: `${RISK_THRESHOLD.high}%` }}>70 강한 의심</span>
          <span style={{ left: '100%' }}>100</span>
        </div>
      )}
    </div>
  );
}
