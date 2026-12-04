// 결과 목록 화면 (FEAT-007, FEAT-010, SPEC-004 / 와이어프레임 05, 07)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteFile, listFiles } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { Modal } from '../components/Modal';
import { StatusBadge, VerdictBadge } from '../components/StatusBadge';
import { formatDate, KIND_LABEL } from '../format';
import type { FileStatus, InspectionFile } from '../types/api';

type Filter = 'all' | 'completed' | 'in_progress' | 'failed';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'completed', label: '완료' },
  { key: 'in_progress', label: '검사 중' },
  { key: 'failed', label: '실패' },
];

/** '검사 중' 탭과 카드에는 대기 상태도 함께 센다. */
const isInProgress = (s: FileStatus) => s === 'pending' || s === 'processing';

const matches = (f: InspectionFile, filter: Filter) =>
  filter === 'all' ||
  (filter === 'completed' && f.status === 'completed') ||
  (filter === 'in_progress' && isInProgress(f.status)) ||
  (filter === 'failed' && f.status === 'failed');

/** 처리 중 파일이 있을 때 상태를 다시 조회하는 간격 (FEAT-008) */
const POLL_MS = 3000;

export default function ResultListPage() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<InspectionFile[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteFailed, setDeleteFailed] = useState<InspectionFile | null>(null);

  // 가장 최근 요청의 응답만 반영한다 (늦게 도착한 옛 응답이 새 목록을 덮지 않게).
  const requestSeq = useRef(0);
  // 삭제에 성공한 파일. 삭제 전에 출발한 폴링 응답이 다시 보여주지 않게 거른다.
  const deletedIds = useRef(new Set<string>());

  const load = useCallback(
    async (silent = false) => {
      const seq = ++requestSeq.current;
      if (!silent) setLoading(true);
      try {
        const list = await listFiles();
        if (seq !== requestSeq.current) return;
        // 업로드한 순서대로 배치한다 (FEAT-007). 같은 시각이면 서버 순서를 유지한다.
        setFiles(
          list
            .filter((f) => !deletedIds.current.has(f.fileId))
            .sort((a, b) => Date.parse(a.uploadedAt) - Date.parse(b.uploadedAt)),
        );
        setLoadError(false);
      } catch (e) {
        if (seq !== requestSeq.current) return;
        if (e instanceof ApiError && e.code === 'SESSION_MISSING') {
          // 검사 세션이 없으면 볼 수 있는 결과가 없다.
          setFiles([]);
          setLoadError(false);
        } else if (!silent) {
          setLoadError(true);
        }
      } finally {
        if (!silent && seq === requestSeq.current) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const hasRunning = files?.some((f) => isInProgress(f.status)) ?? false;
  useEffect(() => {
    if (!hasRunning) return;
    const id = setInterval(() => void load(true), POLL_MS);
    return () => clearInterval(id);
  }, [hasRunning, load]);

  const stats = useMemo(() => {
    const list = files ?? [];
    return {
      total: list.length,
      suspected: list.filter((f) => f.verdict === 'suspected_forgery').length,
      inProgress: list.filter((f) => isInProgress(f.status)).length,
      failed: list.filter((f) => f.status === 'failed').length,
    };
  }, [files]);

  function removeFromList(fileId: string) {
    deletedIds.current.add(fileId);
    setFiles((prev) => prev?.filter((f) => f.fileId !== fileId) ?? prev);
    setDeleteFailed(null);
  }

  async function handleDelete(file: InspectionFile) {
    if (deletingId) return;
    setDeletingId(file.fileId);
    try {
      await deleteFile(file.fileId);
      // 서버 삭제가 성공한 뒤에만 목록에서 지운다 (실패를 성공처럼 보이지 않게).
      removeFromList(file.fileId);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') {
        // 이미 삭제된 파일이면 목록에서도 지운다.
        removeFromList(file.fileId);
      } else {
        setDeleteFailed(file);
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

          <div className="chips" role="tablist" aria-label="상태 필터">
            {FILTERS.map((f) => (
              <button key={f.key} role="tab" aria-selected={filter === f.key}
                className={`chip${filter === f.key ? ' chip-active' : ''}`}
                onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>

          <h2 className="section-title">파일별 결과</h2>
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
                onClick={() => void handleDelete(deleteFailed)}>
                {deletingId ? '삭제 중…' : '다시 시도'}
              </button>
            </>
          }
        >
          서버 연결이 불안정해 {deleteFailed.fileName}을(를) 목록에서 제거하지 못했습니다.
          연결 상태를 확인한 뒤 다시 시도해 주세요.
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

interface RowProps {
  file: InspectionFile;
  deleting: boolean;
  onOpen: () => void;
  onDelete: () => void;
}

function FileRow({ file, deleting, onOpen, onDelete }: RowProps) {
  const done = file.status === 'completed';
  const meta = `파일 형식 ${KIND_LABEL[file.fileKind]} · 업로드 날짜 ${formatDate(file.uploadedAt)}`;

  return (
    <li className="file-row">
      {done ? (
        // 완료된 파일만 상세 결과로 이동할 수 있다 (SPEC-004).
        <button className="file-info file-info-link" onClick={onOpen}>
          <span className="file-name">{file.fileName}</span>
          <span className="file-meta">{meta}</span>
        </button>
      ) : (
        <div className="file-info">
          <span className="file-name">{file.fileName}</span>
          <span className="file-meta">{meta}</span>
        </div>
      )}

      <div className="file-result">
        {done && file.verdict && <VerdictBadge verdict={file.verdict} />}
        {done && file.confidence != null && <span className="confidence">신뢰도 {file.confidence}</span>}
        {isInProgress(file.status) && <span className="muted">결과 대기 중</span>}
        {file.status === 'failed' && (
          <span className="muted" title={file.failureReason}>검사에 실패했습니다</span>
        )}
        <StatusBadge status={file.status} />
        <button className="btn btn-danger" onClick={onDelete} disabled={deleting}>
          {deleting ? '삭제 중…' : '삭제'}
        </button>
      </div>
    </li>
  );
}
