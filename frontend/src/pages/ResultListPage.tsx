// 결과 목록 화면 (FEAT-007, FEAT-010, SPEC-004 / 와이어프레임 05, 07)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteFile, listBatches, listFiles } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate, isInProgress, KIND_LABEL, VERDICT_LABEL } from '../format';
import type { BatchSummary, FileItem, Verdict } from '../types/api';

type Filter = 'all' | 'completed' | 'in_progress' | 'failed';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'completed', label: '완료' },
  { key: 'in_progress', label: '검사 중' },
  { key: 'failed', label: '실패' },
];

const matches = (f: FileItem, filter: Filter) =>
  filter === 'all' ||
  (filter === 'completed' && f.status === 'completed') ||
  (filter === 'in_progress' && isInProgress(f.status)) ||
  (filter === 'failed' && f.status === 'failed');

/** 처리 중 파일이 있을 때 상태를 다시 조회하는 간격 */
const POLL_MS = 2000;

export default function ResultListPage() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<FileItem[] | null>(null);
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteFailed, setDeleteFailed] = useState<{ file: FileItem; message: string } | null>(null);

  // 가장 최근 요청의 응답만 반영한다 (늦게 도착한 옛 응답이 새 목록을 덮지 않게).
  const requestSeq = useRef(0);
  // 삭제에 성공한 파일. 삭제 전에 출발한 폴링 응답이 다시 보여주지 않게 거른다.
  const deletedIds = useRef(new Set<string>());

  const load = useCallback(async (silent = false) => {
    const seq = ++requestSeq.current;
    if (!silent) setLoading(true);
    try {
      const [list, batchList] = await Promise.all([listFiles(), listBatches()]);
      if (seq !== requestSeq.current) return;
      // 서버가 업로드 순서대로 준다 (FEAT-007).
      setFiles(list.filter((f) => !deletedIds.current.has(f.fileId)));
      setBatches(batchList);
      setLoadError(false);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      if (e instanceof ApiError && e.code === 'SESSION_REQUIRED') {
        // 아직 업로드하지 않았거나 세션이 만료됨 → 볼 수 있는 결과가 없다.
        setFiles([]);
        setBatches([]);
        setLoadError(false);
      } else if (!silent) {
        setLoadError(true);
      }
    } finally {
      if (!silent && seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const running =
    (files?.some((f) => isInProgress(f.status)) ?? false) || batches.some((b) => b.crossCheckStatus === 'waiting');
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => void load(true), POLL_MS);
    return () => clearInterval(id);
  }, [running, load]);

  const stats = useMemo(() => {
    const list = files ?? [];
    return {
      total: list.length,
      suspected: list.filter((f) => f.summary?.verdict === 'suspected').length,
      inProgress: list.filter((f) => isInProgress(f.status)).length,
      failed: list.filter((f) => f.status === 'failed').length,
    };
  }, [files]);

  function removeFromList(fileId: string) {
    deletedIds.current.add(fileId);
    setFiles((prev) => prev?.filter((f) => f.fileId !== fileId) ?? prev);
    setDeleteFailed(null);
  }

  async function handleDelete(file: FileItem) {
    if (deletingId) return;
    setDeletingId(file.fileId);
    try {
      await deleteFile(file.fileId);
      // 서버 삭제가 성공한 뒤에만 목록에서 지운다 (실패를 성공처럼 보이지 않게).
      removeFromList(file.fileId);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') {
        removeFromList(file.fileId); // 이미 삭제된 파일
      } else {
        setDeleteFailed({
          file,
          message: e instanceof ApiError && e.code !== 'NETWORK'
            ? e.message
            : `서버 연결이 불안정해 ${file.originalName}을(를) 목록에서 제거하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.`,
        });
      }
    } finally {
      setDeletingId(null);
    }
  }

  const visible = (files ?? []).filter((f) => matches(f, filter));

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">검사 결과 목록</h1>
        <button className="btn" onClick={() => void load()} disabled={loading}>
          {loading ? '불러오는 중…' : '새로고침'}
        </button>
      </div>

      <div className="card notice">
        <p>이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있습니다.</p>
        <p>업로드한 자료는 업로드 시각으로부터 24시간 후 자동 삭제됩니다.</p>
      </div>

      {loadError ? (
        <ErrorPanel
          title="검사 목록을 불러오지 못했습니다"
          message="서버 연결이 불안정해 목록 조회에 실패했습니다. 잠시 후 다시 시도해 주세요."
          retryLabel="목록 다시 조회"
          onRetry={() => void load()}
          retrying={loading}
        />
      ) : files === null ? (
        <p className="muted">불러오는 중…</p>
      ) : files.length === 0 ? (
        <div className="card empty">
          <strong>검사한 파일이 없습니다.</strong>
          <p className="muted">파일을 업로드하면 이곳에서 파일별 결과를 확인할 수 있습니다.</p>
          <Link to="/upload" className="btn btn-primary">새 파일 검사하기</Link>
        </div>
      ) : (
        <>
          <div className="stats">
            <Stat label="전체 파일" value={stats.total} />
            <Stat label="위조 의심" value={stats.suspected} />
            <Stat label="검사 중" value={stats.inProgress} />
            <Stat label="실패" value={stats.failed} />
          </div>

          {batches.length > 0 && (
            <>
              <h2 className="section-title">1차 교차검증 (지원자별 서류 대조)</h2>
              <ul className="card batch-list">
                {batches.map((b) => <BatchRow key={b.batchId} batch={b} />)}
              </ul>
            </>
          )}

          <h2 className="section-title">2차·3차 판별 (파일별 결과)</h2>
          <div className="chips" role="tablist" aria-label="상태 필터">
            {FILTERS.map((f) => (
              <button key={f.key} role="tab" aria-selected={filter === f.key}
                className={`chip${filter === f.key ? ' chip-active' : ''}`}
                onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <p className="muted">해당 상태의 파일이 없습니다.</p>
          ) : (
            <ul className="card file-list">
              {visible.map((f) => (
                <FileRow key={f.fileId} file={f}
                  deleting={deletingId === f.fileId}
                  onOpen={() => navigate(`/results/${encodeURIComponent(f.fileId)}`)}
                  onDelete={() => void handleDelete(f)} />
              ))}
            </ul>
          )}
        </>
      )}

      {deleteFailed && (
        <Modal
          title="삭제 요청에 실패했습니다"
          onClose={() => setDeleteFailed(null)}
          actions={
            <>
              <button className="btn" onClick={() => setDeleteFailed(null)}>돌아가기</button>
              <button className="btn btn-primary" disabled={deletingId !== null}
                onClick={() => void handleDelete(deleteFailed.file)}>
                {deletingId ? '삭제 중…' : '다시 시도'}
              </button>
            </>
          }
        >
          {deleteFailed.message}
        </Modal>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}개</div>
    </div>
  );
}

function BatchRow({ batch }: { batch: BatchSummary }) {
  const status =
    batch.crossCheckStatus === 'waiting' ? <span className="muted">서류 읽는 중…</span>
    : batch.crossCheckStatus === 'unavailable' ? <span className="muted">교차검증 꺼짐</span>
    : (
      <>
        <span className={`badge ${batch.mismatchCount ? 'badge-outcome-mismatch' : 'badge-outcome-match'}`}>
          불일치 {batch.mismatchCount}
        </span>
        <span className={`badge ${batch.reviewCount ? 'badge-outcome-review' : ''}`}>확인 필요 {batch.reviewCount}</span>
      </>
    );
  return (
    <li className="file-row">
      <Link to={`/batches/${encodeURIComponent(batch.batchId)}`} className="file-info file-info-link">
        <span className="file-name">{batch.label ?? `지원자 묶음 (${formatDate(batch.createdAt)})`}</span>
        <span className="file-meta">
          서류 {batch.fileCount}개 · 2차 의심 {batch.editingSuspectedCount}개 · 3차 의심 {batch.aiSuspectedCount}개
        </span>
      </Link>
      <div className="file-result">{status}</div>
    </li>
  );
}

interface RowProps {
  file: FileItem;
  deleting: boolean;
  onOpen: () => void;
  onDelete: () => void;
}

function FileRow({ file, deleting, onOpen, onDelete }: RowProps) {
  const done = file.status === 'completed';
  const meta = `파일 형식 ${KIND_LABEL[file.kind]} · 업로드 날짜 ${formatDate(file.uploadedAt)}`;

  return (
    <li className="file-row">
      {done ? (
        // 완료된 파일만 상세 결과로 이동할 수 있다 (SPEC-004).
        <button className="file-info file-info-link" onClick={onOpen}>
          <span className="file-name">{file.originalName}</span>
          <span className="file-meta">{meta}</span>
        </button>
      ) : (
        <div className="file-info">
          <span className="file-name">{file.originalName}</span>
          <span className="file-meta">{meta}</span>
        </div>
      )}

      <div className="file-result">
        {done && file.summary && (
          <div className="file-stage-badges">
            <StageVerdictBadge label="2차" verdict={file.summary.stages.editing} />
            <StageVerdictBadge label="3차" verdict={file.summary.stages.ai} />
          </div>
        )}
        {done && file.summary && <span className="risk-score">위험도 {file.summary.riskScore}</span>}
        {isInProgress(file.status) && <span className="muted">결과 대기 중</span>}
        {file.status === 'failed' && (
          <span className="muted" title={file.error?.message}>검사에 실패했습니다</span>
        )}
        <StatusBadge status={file.status} />
        <button className="btn btn-danger" onClick={onDelete} disabled={deleting}>
          {deleting ? '삭제 중…' : '삭제'}
        </button>
      </div>
    </li>
  );
}

function StageVerdictBadge({ label, verdict }: { label: string; verdict: Verdict }) {
  return (
    <span className={`badge stage-verdict-badge badge-verdict-${verdict}`}>
      {label} {VERDICT_LABEL[verdict]}
    </span>
  );
}
