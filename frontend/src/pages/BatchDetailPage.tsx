// 1차 교차검증 결과 (지원자 묶음) — docs/api.md "1차 교차검증"
// 불일치는 위조 판정이 아니다. 이 화면에서는 "위조"라는 말을 쓰지 않는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { getBatch } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { StatusBadge } from '../components/StatusBadge';
import { OUTCOME_LABEL } from '../format';
import type { BatchDetailResponse, CheckOutcome, CrossCheckItem } from '../types/api';

const POLL_MS = 2000;
const ORDER: CheckOutcome[] = ['mismatch', 'review', 'match'];

type LoadState = { kind: 'loading' } | { kind: 'ok'; data: BatchDetailResponse } | { kind: 'denied' } | { kind: 'error' };

export default function BatchDetailPage() {
  const { batchId = '' } = useParams();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [retrying, setRetrying] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const data = await getBatch(batchId);
      if (seq === requestSeq.current) setState({ kind: 'ok', data });
    } catch (e) {
      if (seq !== requestSeq.current) return;
      setState(e instanceof ApiError && e.isAccessDenied ? { kind: 'denied' } : { kind: 'error' });
    }
  }, [batchId]);

  useEffect(() => {
    setState({ kind: 'loading' });
    void load();
  }, [load]);

  // 서류를 읽는 중이면 완료될 때까지 다시 조회한다.
  const waiting = state.kind === 'ok' && state.data.crossCheck.status === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [waiting, load]);

  if (state.kind === 'denied') return <Navigate to="/access-denied" replace />;

  return (
    <div className="page">
      <h1 className="page-title">1차 교차검증 결과</h1>

      {state.kind === 'loading' && <p className="muted">불러오는 중…</p>}
      {state.kind === 'error' && (
        <ErrorPanel
          title="교차검증 결과를 불러오지 못했습니다"
          message="서버 연결이 불안정해 조회에 실패했습니다. 잠시 후 다시 시도해 주세요."
          retryLabel="다시 조회"
          onRetry={async () => { setRetrying(true); await load(); setRetrying(false); }}
          retrying={retrying}
        />
      )}

      {state.kind === 'ok' && (() => {
        const { batch, files, crossCheck } = state.data;
        const skipped = crossCheck.checks.filter((c) => c.outcome === 'skipped');
        return (
          <>
            <div className="card file-summary">
              <div>
                <div className="file-name">{batch.label ?? '지원자 묶음'}</div>
                <div className="file-meta">
                  서류 {batch.fileCount}개 · 2차 의심 {batch.editingSuspectedCount}개 · 3차 의심 {batch.aiSuspectedCount}개
                </div>
              </div>
              {crossCheck.status === 'completed' && (
                <div className="file-summary-badges">
                  <span className="badge badge-outcome-mismatch">불일치 {crossCheck.summary.mismatch}</span>
                  <span className="badge badge-outcome-review">확인 필요 {crossCheck.summary.review}</span>
                  <span className="badge badge-outcome-match">일치 {crossCheck.summary.match}</span>
                </div>
              )}
            </div>

            {crossCheck.status === 'waiting' && (
              <div className="card notice"><p>AI가 서류 내용을 읽는 중입니다. 잠시 후 자동으로 갱신됩니다…</p></div>
            )}
            {crossCheck.status === 'unavailable' && (
              <div className="card notice">
                <strong className="notice-title">교차검증을 하지 않았습니다</strong>
                <p>{crossCheck.message ?? '서류 읽기 기능이 꺼져 있습니다.'} 2차·3차 판별 결과는 아래 파일에서 확인할 수 있습니다.</p>
              </div>
            )}
            {crossCheck.status === 'completed' && crossCheck.message && (
              <div className="card notice"><p>{crossCheck.message}</p></div>
            )}

            {crossCheck.status === 'completed' && (
              <section>
                <h2 className="section-title">서류 대조 항목</h2>
                <ul className="check-list">
                  {ORDER.flatMap((o) => crossCheck.checks.filter((c) => c.outcome === o)).map((c, i) => (
                    <CheckCard key={`${c.code}-${i}`} check={c} />
                  ))}
                </ul>
                {skipped.length > 0 && (
                  <>
                    <button className="text-link toggle-skipped" onClick={() => setShowSkipped((s) => !s)}>
                      확인하지 못한 항목 {skipped.length}개 {showSkipped ? '접기' : '보기'}
                    </button>
                    {showSkipped && (
                      <ul className="check-list">
                        {skipped.map((c, i) => <CheckCard key={`${c.code}-s${i}`} check={c} />)}
                      </ul>
                    )}
                  </>
                )}
                {crossCheck.notice && <p className="muted small check-notice">{crossCheck.notice}</p>}
              </section>
            )}

            <section>
              <h2 className="section-title">이 지원자의 서류 (2차·3차 판별)</h2>
              <ul className="card file-list">
                {files.map((f) => (
                  <li key={f.fileId} className="file-row">
                    {f.status === 'completed' ? (
                      <Link to={`/results/${encodeURIComponent(f.fileId)}`} className="file-info file-info-link">
                        <span className="file-name">{f.originalName}</span>
                      </Link>
                    ) : (
                      <div className="file-info"><span className="file-name">{f.originalName}</span></div>
                    )}
                    <div className="file-result"><StatusBadge status={f.status} /></div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        );
      })()}

      <div className="page-foot">
        <Link to="/results" className="text-link">검사 자료 목록으로</Link>
      </div>
    </div>
  );
}

function CheckCard({ check }: { check: CrossCheckItem }) {
  return (
    <li className={`card check check-${check.outcome}`}>
      <div className="check-head">
        <strong>{check.title}</strong>
        <span className={`badge badge-outcome-${check.outcome}`}>{OUTCOME_LABEL[check.outcome]}</span>
        <span className="badge">{check.method === 'calculation' ? '계산' : '서류 대조'}</span>
      </div>
      <p>{check.message}</p>
      {check.evidence.length > 0 && (
        <table className="doc-table evidence">
          <thead><tr><th>서류</th><th>항목</th><th>AI가 읽은 값 · 원본과 확인 필요</th></tr></thead>
          <tbody>
            {check.evidence.map((e, i) => (
              <tr key={i}><td>{e.originalName}</td><td>{e.label}</td><td>{e.value}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </li>
  );
}
