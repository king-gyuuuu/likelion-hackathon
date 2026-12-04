// 결과 상세 화면 (FEAT-004, FEAT-005, SPEC-003 / 와이어프레임 06)
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { getFileDetail } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { FilePreview } from '../components/FilePreview';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate, formatSize, KIND_LABEL, SEVERITY_LABEL, SOURCE_LABEL, STATUS_LABEL, VERDICT_LABEL } from '../format';
import type { AnalysisResult, FileItem, StageResult } from '../types/api';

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
  // 가장 최근 요청의 응답만 반영한다 (다른 파일로 이동했을 때 옛 결과가 덮어쓰지 않게).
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

  async function retry() {
    setRetrying(true);
    await load();
    setRetrying(false);
  }

  if (state.kind === 'denied') return <Navigate to="/access-denied" replace />;

  return (
    <div className="page">
      <h1 className="page-title">검사 결과 상세</h1>

      {state.kind === 'loading' && <p className="muted">불러오는 중…</p>}

      {state.kind === 'not_completed' && (
        <div className="card empty">
          <strong>{state.file.originalName}: {STATUS_LABEL[state.file.status]}</strong>
          <p className="muted">
            {state.file.error?.message ?? '아직 검사가 끝나지 않았습니다. 검사가 완료되면 결과 목록에서 다시 열어 주세요.'}
          </p>
        </div>
      )}

      {state.kind === 'error' && (
        <ErrorPanel
          title="결과를 불러오지 못했습니다"
          message="서버 연결이 불안정해 결과 조회에 실패했습니다. 잠시 후 다시 시도해 주세요."
          retryLabel="결과 다시 조회"
          onRetry={() => void retry()}
          retrying={retrying}
        />
      )}

      {state.kind === 'ok' && <ResultView key={state.file.fileId} file={state.file} result={state.result} />}

      <div className="page-foot">
        <Link to="/results" className="text-link">검사 자료 목록으로</Link>
      </div>
    </div>
  );
}

function ResultView({ file, result }: { file: FileItem; result: AnalysisResult }) {
  return (
    <>
      <div className="card file-summary">
        <div>
          <div className="file-name">{file.originalName}</div>
          <div className="file-meta">
            형식 {KIND_LABEL[file.kind]} · {formatSize(file.size)} · 업로드 {formatDate(file.uploadedAt)}
          </div>
        </div>
        <div className="file-summary-badges">
          {result.isMock && <span className="badge badge-mock">모의 결과</span>}
          <StatusBadge status={file.status} />
        </div>
      </div>

      <div className="card notice">
        <strong className="notice-title">주의 안내</strong>
        <p>{result.notice}</p>
      </div>

      <div className="detail-grid stage-grid">
        <StageResultView
          title="2차 편집 프로그램 흔적"
          stage={result.stages.editing}
          file={file}
          showPreview
        />
        <StageResultView
          title="3차 AI 생성·수정 흔적"
          stage={result.stages.ai}
          file={file}
          showPreview
          regionTone="ai"
        />
      </div>
    </>
  );
}

function StageResultView({
  title,
  stage,
  file,
  showPreview = false,
  regionTone,
}: {
  title: string;
  stage: StageResult;
  file: FileItem;
  showPreview?: boolean;
  regionTone?: 'ai';
}) {
  const riskScore = Math.max(0, Math.min(100, stage.riskScore));

  return (
    <section className="stage-panel">
      <h2 className="section-title">{title}</h2>
      {showPreview && (
        <>
          <h3 className="section-title">의심 영역 미리보기</h3>
          <FilePreview file={file} regions={stage.regions} regionTone={regionTone} />
        </>
      )}

      <div className="card verdict-card">
        <div className={`verdict-head verdict-${stage.verdict}`}>
          <div className="muted small">판별 결과</div>
          <div className="verdict-text">{VERDICT_LABEL[stage.verdict]}</div>
        </div>
        <dl className="verdict-rows">
          <div><dt>위험도</dt><dd>{riskScore}점</dd></div>
        </dl>
      </div>

      <div className="risk-bar">
        <div className="risk-bar-head">
          <span>위험도</span>
          <strong>{riskScore} / 100</strong>
        </div>
        <div
          className="bar"
          role="progressbar"
          aria-label={`${title} 위험도`}
          aria-valuenow={riskScore}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className={`bar-fill risk-${stage.riskLevel}`} style={{ width: `${riskScore}%` }} />
        </div>
      </div>

      <h3 className="section-title">판별 설명</h3>
      <ul className="card explanations">
        {stage.explanations.map((e, i) => (
          <li key={`${e.code}-${i}`} className={`finding finding-${e.severity}`}>
            <div className="finding-tags">
              <span className={`badge badge-severity-${e.severity}`}>{SEVERITY_LABEL[e.severity]}</span>
              <span className="badge">{SOURCE_LABEL[e.source]}</span>
            </div>
            <p>{e.message}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
