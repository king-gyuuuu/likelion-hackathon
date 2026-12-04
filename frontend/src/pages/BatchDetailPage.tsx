// 1차 교차검증 (지원자 묶음) — 불일치는 위조 판정이 아니다. 이 화면에서는 "위조"라고 쓰지 않는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { getBatch } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { ArrowLeftIcon, ArrowRightIcon, FileIcon, UserIcon } from '../components/Icons';
import { StatusBadge } from '../components/StatusBadge';
import { SegmentedBar } from '../components/viz/Charts';
import { RiskBadge } from '../components/viz/Risk';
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

  useEffect(() => { setState({ kind: 'loading' }); void load(); }, [load]);
  const waiting = state.kind === 'ok' && state.data.crossCheck.status === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [waiting, load]);

  if (state.kind === 'denied') return <Navigate to="/access-denied" replace />;

  return (
    <div className="page">
      <Link to="/results" className="back"><ArrowLeftIcon /> 결과 대시보드</Link>
      {state.kind === 'loading' && <div className="skeleton-grid"><div /><div /></div>}
      {state.kind === 'error' && (
        <ErrorPanel title="교차검증 결과를 불러오지 못했습니다" message="서버 연결이 불안정해 조회에 실패했습니다. 잠시 후 다시 시도해 주세요."
          retryLabel="다시 조회" retrying={retrying} onRetry={async () => { setRetrying(true); await load(); setRetrying(false); }} />
      )}
      {state.kind === 'ok' && (() => {
        const { batch, files, crossCheck } = state.data;
        const done = crossCheck.status === 'completed';
        const skipped = crossCheck.checks.filter((c) => c.outcome === 'skipped');
        const total = Object.values(crossCheck.summary).reduce((s, v) => s + v, 0);
        return (
          <>
            <section className="card batch-head">
              <div className="detail-file">
                <span className="file-glyph lg"><UserIcon size={22} /></span>
                <div>
                  <h2>{batch.label ?? '지원자 묶음'}</h2>
                  <p className="muted">
                    서류 {batch.fileCount}개 · 2차 편집 흔적 의심 {batch.editingSuspectedCount}개 · 3차 AI 표시 의심 {batch.aiSuspectedCount}개
                  </p>
                </div>
              </div>
              {done ? (
                <div className="batch-summary">
                  <SegmentedBar total={total} ariaLabel="대조 결과"
                    segments={[
                      { key: 'mismatch', label: '불일치', value: crossCheck.summary.mismatch, tone: 'suspicious' },
                      { key: 'review', label: '확인 필요', value: crossCheck.summary.review, tone: 'review' },
                      { key: 'match', label: '일치', value: crossCheck.summary.match, tone: 'low' },
                      { key: 'skipped', label: '확인 못함', value: crossCheck.summary.skipped, tone: 'waiting' },
                    ]} />
                </div>
              ) : (
                <div className="batch-summary">
                  <p className="muted">{crossCheck.status === 'waiting'
                    ? <span className="live"><i />AI가 서류를 읽는 중이에요. 자동으로 갱신돼요.</span>
                    : crossCheck.message ?? '서류 읽기 기능이 꺼져 있어요.'}</p>
                </div>
              )}
            </section>

            <div className="detail-grid batch-grid-2">
              <section className="card">
                <header className="card-head">
                  <div><h2>서류 대조 항목</h2><p>불일치·확인 필요를 먼저 보여 줘요</p></div>
                </header>
                {!done ? (
                  <p className="viz-empty">
                    {crossCheck.status === 'unavailable'
                      ? '1차 교차검증을 하지 않았어요. 서버에 AI(Gemini) 키를 넣으면 이력서와 증명서를 서로 맞춰 봐요. 2차·3차 결과는 오른쪽에서 볼 수 있어요.'
                      : '결과를 기다리는 중이에요.'}
                  </p>
                ) : (
                  <>
                    <ul className="checks">
                      {ORDER.flatMap((o) => crossCheck.checks.filter((c) => c.outcome === o)).map((c, i) => <CheckRow key={`${c.code}-${i}`} c={c} />)}
                    </ul>
                    {skipped.length > 0 && (
                      <>
                        <button type="button" className="link-btn" onClick={() => setShowSkipped((s) => !s)}>
                          비교할 서류가 없어 확인하지 못한 항목 {skipped.length}개 {showSkipped ? '접기' : '보기'}
                        </button>
                        {showSkipped && <ul className="checks">{skipped.map((c, i) => <CheckRow key={`s${i}`} c={c} />)}</ul>}
                      </>
                    )}
                    {crossCheck.notice && <p className="chart-foot">{crossCheck.notice}</p>}
                  </>
                )}
              </section>

              <section className="card">
                <header className="card-head"><div><h2>이 지원자의 서류</h2><p>2차·3차 판정</p></div></header>
                <ul className="mini-files">
                  {files.map((f) => (
                    <li key={f.fileId}>
                      <span className="file-glyph"><FileIcon /></span>
                      {f.status === 'completed'
                        ? <Link to={`/results/${encodeURIComponent(f.fileId)}`} className="file-name">{f.originalName}</Link>
                        : <span className="file-name">{f.originalName}</span>}
                      {f.summary ? <RiskBadge level={f.summary.riskLevel} score={f.summary.riskScore} /> : <StatusBadge status={f.status} />}
                      {f.status === 'completed' && <ArrowRightIcon size={14} />}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        );
      })()}
    </div>
  );
}

function CheckRow({ c }: { c: CrossCheckItem }) {
  return (
    <li className={`check check-${c.outcome}`}>
      <div className="check-head">
        <span className={`outcome outcome-${c.outcome}`}>{OUTCOME_LABEL[c.outcome]}</span>
        <strong>{c.title}</strong>
        <span className="src-tag">{c.method === 'calculation' ? '계산' : '서류 대조'}</span>
      </div>
      <p>{c.message}</p>
      {c.evidence.length > 0 && (
        <table className="data-table evidence">
          <thead><tr><th>서류</th><th>항목</th><th>AI가 읽은 값 · 원본과 확인 필요</th></tr></thead>
          <tbody>{c.evidence.map((e, i) => <tr key={i}><td>{e.originalName}</td><td>{e.label}</td><td>{e.value}</td></tr>)}</tbody>
        </table>
      )}
    </li>
  );
}
