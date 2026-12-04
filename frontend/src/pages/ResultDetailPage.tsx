// 결과 상세 화면 (FEAT-004, FEAT-005, SPEC-003 / 와이어프레임 06)
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { getFileDetail } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { FilePreview } from '../components/FilePreview';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate, formatSize, KIND_LABEL, SEVERITY_LABEL, SOURCE_LABEL, STATUS_LABEL, VERDICT_LABEL } from '../format';
import type { AnalysisResult, FileItem } from '../types/api';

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
  const v = Math.max(0, Math.min(100, result.confidence));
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

      <div className="detail-grid">
        <section>
          <h2 className="section-title">의심 영역 미리보기</h2>
          <FilePreview file={file} regions={result.regions} />
        </section>

        <section>
          <h2 className="section-title">판별 결과</h2>
          <div className="card verdict-card">
            <div className={`verdict-head verdict-${result.verdict}`}>
              <div className="muted small">판별 결과</div>
              <div className="verdict-text">{VERDICT_LABEL[result.verdict]}</div>
            </div>
            <dl className="verdict-rows">
              <div><dt>신뢰도 점수</dt><dd>{v}점</dd></div>
              <div><dt>검사 상태</dt><dd>{STATUS_LABEL[file.status]}</dd></div>
            </dl>
          </div>

          <div className="confidence-bar">
            <div className="confidence-bar-head">
              <span>신뢰도 점수</span>
              <strong>{v} / 100</strong>
            </div>
            <div className="bar" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
              <div className="bar-fill" style={{ width: `${v}%` }} />
            </div>
          </div>

          <h2 className="section-title">판별 설명</h2>
          <ul className="card explanations">
            {result.explanations.map((e, i) => (
              <li key={i} className={`finding finding-${e.severity}`}>
                <div className="finding-tags">
                  <span className={`badge badge-severity-${e.severity}`}>{SEVERITY_LABEL[e.severity]}</span>
                  <span className="badge">{SOURCE_LABEL[e.source]}</span>
                </div>
                <p>{e.message}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
