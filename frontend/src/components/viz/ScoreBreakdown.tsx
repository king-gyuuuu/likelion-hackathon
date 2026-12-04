// 위험 점수가 어떻게 쌓였는지: 근거마다 더한 점수를 0~100 눈금 위에 차례로 쌓는다.
import { RISK_THRESHOLD, SEVERITY_LABEL, SEVERITY_POINTS, SOURCE_LABEL } from '../../format';
import type { Finding, RiskLevel } from '../../types/api';
import { useTip } from './Tooltip';

export function ScoreBreakdown({ findings, score, level }: { findings: Finding[]; score: number; level: RiskLevel }) {
  const tip = useTip();
  const scored = findings.filter((f) => SEVERITY_POINTS[f.severity] > 0);
  let used = 0;
  const parts = scored.map((f, i) => {
    const pts = Math.min(SEVERITY_POINTS[f.severity], 100 - used); // 100점에서 멈춘다
    used += pts;
    return { f, pts, i };
  }).filter((p) => p.pts > 0);

  return (
    <div className="breakdown">
      <div className="breakdown-track" role="img"
        aria-label={`위험 점수 ${score}점: ${scored.map((f) => `${SEVERITY_LABEL[f.severity]} +${SEVERITY_POINTS[f.severity]}`).join(', ') || '근거 없음'}`}>
        {parts.map(({ f, pts, i }) => (
          <span key={i} className={`breakdown-part sev-${f.severity} level-${level}`} style={{ width: `${pts}%` }}
            {...tip(<><b>+{pts}점</b> · {SEVERITY_LABEL[f.severity]} · {SOURCE_LABEL[f.source]}<br />{f.message.slice(0, 80)}{f.message.length > 80 ? '…' : ''}</>)}>
            {pts >= 12 && <em>+{pts}</em>}
          </span>
        ))}
        <span className="breakdown-line" style={{ left: `${RISK_THRESHOLD.suspicious}%` }} aria-hidden="true" />
        <span className="breakdown-line" style={{ left: `${RISK_THRESHOLD.high}%` }} aria-hidden="true" />
      </div>
      <div className="breakdown-scale" aria-hidden="true">
        <span style={{ left: 0 }}>0</span>
        <span style={{ left: `${RISK_THRESHOLD.suspicious}%` }}>40 위조 의심</span>
        <span style={{ left: `${RISK_THRESHOLD.high}%` }}>70</span>
        <span style={{ left: '100%' }}>100</span>
      </div>
      {parts.length === 0 && <p className="viz-empty">점수를 올린 근거가 없어요 (0점).</p>}
    </div>
  );
}
