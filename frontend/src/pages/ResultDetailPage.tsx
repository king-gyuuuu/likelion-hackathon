// 결과 상세 (FEAT-004, FEAT-005, SPEC-003)
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { getBatch, getFileDetail } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { FilePreview } from '../components/FilePreview';
import { ArrowLeftIcon, ArrowRightIcon, CompareIcon, FileIcon, ImageIcon, LayersIcon, SparkIcon } from '../components/Icons';
import { StatusBadge } from '../components/StatusBadge';
import { RiskBadge, RiskMeter } from '../components/viz/Risk';
import { ScoreBreakdown } from '../components/viz/ScoreBreakdown';
import {
  formatDate, formatRemaining, formatSize, formatTime, KIND_LABEL, SEVERITY_LABEL, SEVERITY_POINTS, SOURCE_LABEL,
} from '../format';
import type { AnalysisResult, BatchDetailResponse, FileItem, Finding, InspectionStage } from '../types/api';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ok'; file: FileItem; result: AnalysisResult }
  | { kind: 'not_completed'; file: FileItem }
  | { kind: 'denied' }
  | { kind: 'error' };

export default function ResultDetailPage() {
  const { fileId = '' } = useParams();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [retrying, setRetrying] = useState(false);
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const { file, result } = await getFileDetail(fileId);
      if (seq !== requestSeq.current) return;
      setState(result ? { kind: 'ok', file, result } : { kind: 'not_completed', file });
    } catch (e) {
      if (seq !== requestSeq.current) return;
      setState(e instanceof ApiError && e.isAccessDenied ? { kind: 'denied' } : { kind: 'error' });
    }
  }, [fileId]);

  useEffect(() => {
    setState({ kind: 'loading' });
    void load();
  }, [load]);

  if (state.kind === 'denied') return <Navigate to="/access-denied" replace />;

  return (
    <div className="page">
      <Link to="/results" className="back"><ArrowLeftIcon /> 결과 대시보드</Link>
      {state.kind === 'loading' && <div className="skeleton-grid"><div /><div /></div>}
      {state.kind === 'not_completed' && (
        <section className="card empty-hero">
          <h2>{state.file.originalName}</h2>
          <p><StatusBadge status={state.file.status} /> {state.file.error?.message ?? '아직 검사가 끝나지 않았어요. 완료되면 다시 열어 주세요.'}</p>
          <Link to="/progress" className="btn">검사 진행 보기</Link>
        </section>
      )}
      {state.kind === 'error' && (
        <ErrorPanel title="결과를 불러오지 못했습니다" message="서버 연결이 불안정해 결과 조회에 실패했습니다. 잠시 후 다시 시도해 주세요."
          retryLabel="결과 다시 조회" retrying={retrying}
          onRetry={async () => { setRetrying(true); await load(); setRetrying(false); }} />
      )}
      {state.kind === 'ok' && <ResultView key={state.file.fileId} file={state.file} result={state.result} />}
    </div>
  );
}

function ResultView({ file, result }: { file: FileItem; result: AnalysisResult }) {
  const [batch, setBatch] = useState<BatchDetailResponse | null>(null);
  useEffect(() => {
    getBatch(file.batchId).then(setBatch).catch(() => setBatch(null));
  }, [file.batchId]);

  const stages: InspectionStage[] = ['editing', 'ai'];
  const verifyNote = result.explanations.find((e) => e.code === 'VERIFY_WITH_ISSUER');
  const mine = batch?.crossCheck.checks.filter((c) => c.evidence.some((e) => e.fileId === file.fileId)) ?? [];
  const myMismatch = mine.filter((c) => c.outcome === 'mismatch').length;

  return (
    <>
      {/* ── 머리: 파일 + 위험 점수 ── */}
      <section className="card detail-head">
        <div className="detail-file">
          <span className="file-glyph lg">{file.kind === 'image' ? <ImageIcon size={22} /> : <FileIcon size={22} />}</span>
          <div>
            <h2>{file.originalName}</h2>
            <p className="muted">
              {KIND_LABEL[file.kind]} · {formatSize(file.size)} · 업로드 {formatDate(file.uploadedAt)} {formatTime(file.uploadedAt)}
              {' · '}자동 삭제까지 {formatRemaining(file.expiresAt)}
            </p>
            <div className="detail-tags">
              <StatusBadge status={file.status} />
              {result.isMock && <span className="pill pill-warn">모의 결과</span>}
            </div>
          </div>
        </div>
        <div className="detail-score">
          <div className="detail-score-top">
            <div>
              <div className="hero-label">종합 위험 점수</div>
              <div className="hero-figure">{result.riskScore}<span>/ 100</span></div>
            </div>
            <RiskBadge level={result.riskLevel} />
          </div>
          <RiskMeter score={result.riskScore} level={result.riskLevel} />
        </div>
      </section>

      {/* ── 단계별 카드 ── */}
      <div className="stage-grid">
        <Link to={`/batches/${encodeURIComponent(file.batchId)}`} className="card stage-card">
          <div className="stage-card-head"><span className="stage-no">1차</span><CompareIcon /><strong>서류끼리 대조</strong><ArrowRightIcon /></div>
          {batch?.crossCheck.status === 'completed' ? (
            <>
              <div className="stage-card-value">{myMismatch}<small>건 불일치</small></div>
              <p>이 서류가 들어간 비교 {mine.length}건 중 · 위조 판정이 아닌 확인 요청</p>
            </>
          ) : (
            <>
              <div className="stage-card-value muted">–</div>
              <p>{batch?.crossCheck.status === 'waiting' ? 'AI가 서류를 읽는 중이에요' : batch?.crossCheck.message ?? '교차검증 결과가 없어요'}</p>
            </>
          )}
        </Link>
        {stages.map((st) => {
          const s = result.stages[st];
          const n = s.explanations.filter((e) => e.severity !== 'info').length;
          return (
            <div key={st} className="card stage-card">
              <div className="stage-card-head">
                <span className="stage-no">{st === 'editing' ? '2차' : '3차'}</span>
                {st === 'editing' ? <LayersIcon /> : <SparkIcon />}
                <strong>{st === 'editing' ? '편집 프로그램 흔적' : 'AI 생성 표시'}</strong>
              </div>
              <div className="stage-card-value">{s.riskScore}<small>점</small><RiskBadge level={s.riskLevel} /></div>
              <RiskMeter score={s.riskScore} level={s.riskLevel} compact />
              <p>{n > 0 ? `근거 ${n}개` : '점수를 올린 근거 없음'}{st === 'ai' ? ' · AI 생성 표시 + AI 판독(사람 확인 필요)' : ''}</p>
            </div>
          );
        })}
      </div>

      {/* ── 미리보기 + 근거 ── */}
      <div className="detail-grid">
        <section className="card">
          <header className="card-head">
            <div>
              <h2>의심 위치</h2>
              <p>{result.regions.length > 0
                ? `2차 ${result.stages.editing.regions.length}곳 · 3차 AI 판독 ${result.stages.ai.regions.length}곳 (보라색)`
                : '위치를 특정한 근거는 없어요'}</p>
            </div>
          </header>
          <FilePreview file={file} regions={[
            ...result.stages.editing.regions,
            ...result.stages.ai.regions.map((r) => ({ ...r, tone: 'ai' as const })),
          ]} />
        </section>

        <section className="card">
          <header className="card-head">
            <div>
              <h2>점수가 나온 이유</h2>
              <p>근거마다 정해진 점수를 더해요 · 높음 +{SEVERITY_POINTS.high} · 보통 +{SEVERITY_POINTS.medium} · 낮음 +{SEVERITY_POINTS.low}</p>
            </div>
          </header>
          {stages.map((st) => {
            const s = result.stages[st];
            const own = s.explanations;
            return (
              <div key={st} className="reason-block">
                <div className="reason-block-head">
                  <span className="stage-no">{st === 'editing' ? '2차' : '3차'}</span>
                  <strong>{st === 'editing' ? '편집 프로그램 흔적' : 'AI 생성 표시'}</strong>
                  <span className="muted">{s.riskScore}점</span>
                </div>
                <ScoreBreakdown findings={own} score={s.riskScore} level={s.riskLevel} />
                <ul className="findings">
                  {own.map((f, i) => <FindingRow key={i} f={f} />)}
                </ul>
              </div>
            );
          })}
          {verifyNote && <p className="verify-note">{verifyNote.message}</p>}
        </section>
      </div>

      <section className="notice">
        <strong>주의</strong>
        <p>{result.notice}</p>
      </section>
    </>
  );
}

function FindingRow({ f }: { f: Finding }) {
  const pts = SEVERITY_POINTS[f.severity];
  return (
    <li className={`finding sev-${f.severity}`}>
      <span className="finding-pts">{pts > 0 ? `+${pts}` : '참고'}</span>
      <div>
        <p>{f.message}</p>
        <div className="finding-tags">
          <span className={`sev-tag sev-${f.severity}`}>{SEVERITY_LABEL[f.severity]}</span>
          <span className="src-tag">{SOURCE_LABEL[f.source]}</span>
        </div>
      </div>
    </li>
  );
}

