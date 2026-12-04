// 결과 대시보드 (FEAT-007, FEAT-010, SPEC-004)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { deleteFile, getFileDetail, listBatches, listFiles } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { ArrowRightIcon, FileIcon, ImageIcon, RefreshIcon, TrashIcon, UploadIcon, UserIcon } from '../components/Icons';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { BarList, ChartCard, RiskChart, SegmentedBar, type Segment } from '../components/viz/Charts';
import { RiskBadge, RiskMeter } from '../components/viz/Risk';
import { formatDate, formatRemaining, isInProgress, KIND_LABEL, RISK_LABEL, SOURCE_LABEL } from '../format';
import type { AnalysisResult, BatchSummary, EvidenceSource, FileItem } from '../types/api';

type Filter = 'all' | 'risky' | 'low' | 'in_progress' | 'failed';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'risky', label: '위조 의심' },
  { key: 'low', label: '가능성 낮음' },
  { key: 'in_progress', label: '검사 중' },
  { key: 'failed', label: '실패' },
];
const matches = (f: FileItem, filter: Filter) =>
  filter === 'all' ||
  (filter === 'risky' && f.summary?.verdict === 'suspected') ||
  (filter === 'low' && f.summary?.verdict === 'low_risk') ||
  (filter === 'in_progress' && isInProgress(f.status)) ||
  (filter === 'failed' && f.status === 'failed');

const SOURCES: EvidenceSource[] = ['structure', 'font', 'metadata', 'exif', 'ela', 'ai_vision'];
const SOURCE_HINT: Record<EvidenceSource, string> = {
  structure: '가려진 글자, 덧붙여 저장한 흔적',
  font: '한 칸만 다른 글꼴',
  metadata: '편집 프로그램 기록, 수정 날짜',
  exif: '사진 속 편집 프로그램 기록',
  ela: '압축 흔적, 복제 영역, 덧댄 글자',
  ai_vision: 'AI가 그림을 보고 판독 (사람 확인 필요)',
};
const POLL_MS = 2000;

export default function ResultListPage() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<FileItem[] | null>(null);
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [details, setDetails] = useState<Record<string, AnalysisResult>>({});
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteFailed, setDeleteFailed] = useState<{ file: FileItem; message: string } | null>(null);

  // 가장 최근 요청의 응답만 반영하고, 삭제 직전에 출발한 폴링 응답이 지운 파일을 되살리지 않게 한다.
  const requestSeq = useRef(0);
  const deletedIds = useRef(new Set<string>());

  const load = useCallback(async (silent = false) => {
    const seq = ++requestSeq.current;
    if (!silent) setLoading(true);
    try {
      const [list, batchList] = await Promise.all([listFiles(), listBatches()]);
      if (seq !== requestSeq.current) return;
      setFiles(list.filter((f) => !deletedIds.current.has(f.fileId)));
      setBatches(batchList);
      setLoadError(false);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      if (e instanceof ApiError && e.code === 'SESSION_REQUIRED') {
        setFiles([]);
        setBatches([]);
        setLoadError(false);
      } else if (!silent) setLoadError(true);
    } finally {
      if (!silent && seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const running = (files?.some((f) => isInProgress(f.status)) ?? false) || batches.some((b) => b.crossCheckStatus === 'waiting');
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => void load(true), POLL_MS);
    return () => clearInterval(id);
  }, [running, load]);

  // 완료된 파일의 근거를 받아 "어떤 검사가 위조를 잡았는지"를 센다.
  useEffect(() => {
    const need = (files ?? []).filter((f) => f.status === 'completed' && !details[f.fileId]);
    if (need.length === 0) return;
    let cancelled = false;
    void Promise.all(need.map((f) => getFileDetail(f.fileId).then((d) => [f.fileId, d.result] as const).catch(() => null)))
      .then((pairs) => {
        if (cancelled) return;
        setDetails((prev) => {
          const next = { ...prev };
          for (const p of pairs) if (p && p[1]) next[p[0]] = p[1];
          return next;
        });
      });
    return () => { cancelled = true; };
  }, [files, details]);

  const list = files ?? [];
  const done = list.filter((f) => f.status === 'completed' && f.summary);
  const stats = useMemo(() => {
    const lv = (l: string) => done.filter((f) => f.summary!.riskLevel === l).length;
    const scores = done.map((f) => f.summary!.riskScore);
    const top = [...done].sort((a, b) => b.summary!.riskScore - a.summary!.riskScore)[0];
    return {
      total: list.length,
      high: lv('high'),
      suspicious: lv('suspicious'),
      low: lv('low'),
      running: list.filter((f) => isInProgress(f.status)).length,
      failed: list.filter((f) => f.status === 'failed').length,
      avg: scores.length ? Math.round(scores.reduce((s, v) => s + v, 0) / scores.length) : null,
      top,
      mismatch: batches.reduce((s, b) => s + b.mismatchCount, 0),
      crossOn: batches.some((b) => b.crossCheckStatus === 'completed'),
    };
  }, [list, done, batches]);

  const segments: Segment[] = [
    { key: 'high', label: '강한 위조 의심', value: stats.high, tone: 'high' },
    { key: 'suspicious', label: '위조 의심', value: stats.suspicious, tone: 'suspicious' },
    { key: 'low', label: '가능성 낮음', value: stats.low, tone: 'low' },
    { key: 'running', label: '검사 중', value: stats.running, tone: 'running' },
    { key: 'failed', label: '실패', value: stats.failed, tone: 'failed' },
  ];

  const sourceCounts = SOURCES.map((s) => ({
    key: s,
    label: SOURCE_LABEL[s],
    hint: SOURCE_HINT[s],
    value: Object.values(details).filter((r) => r.explanations.some((e) => e.source === s && e.severity !== 'info')).length,
  }));
  const stageSuspected = {
    editing: done.filter((f) => f.summary!.stages.editing === 'suspected').length,
    ai: done.filter((f) => f.summary!.stages.ai === 'suspected').length,
  };

  const riskRows = [...done]
    .sort((a, b) => b.summary!.riskScore - a.summary!.riskScore)
    .map((f) => ({ id: f.fileId, label: f.originalName, score: f.summary!.riskScore, level: f.summary!.riskLevel, sub: `${KIND_LABEL[f.kind]} · ${formatDate(f.uploadedAt)}` }));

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
      removeFromList(file.fileId); // 서버 삭제가 성공한 뒤에만 지운다
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') removeFromList(file.fileId);
      else setDeleteFailed({
        file,
        message: e instanceof ApiError && e.code !== 'NETWORK'
          ? e.message
          : `서버 연결이 불안정해 ${file.originalName}을(를) 목록에서 제거하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.`,
      });
    } finally {
      setDeletingId(null);
    }
  }

  const visible = list.filter((f) => matches(f, filter));
  const open = (id: string) => navigate(`/results/${encodeURIComponent(id)}`);

  if (loadError) {
    return (
      <div className="page">
        <ErrorPanel title="검사 목록을 불러오지 못했습니다" message="서버 연결이 불안정해 목록 조회에 실패했습니다. 잠시 후 다시 시도해 주세요."
          retryLabel="목록 다시 조회" onRetry={() => void load()} retrying={loading} />
      </div>
    );
  }
  if (files === null) return <div className="page"><div className="skeleton-grid"><div /><div /><div /></div></div>;
  if (files.length === 0) {
    return (
      <div className="page">
        <section className="card empty-hero">
          <span className="empty-icon"><UploadIcon size={28} /></span>
          <h2>아직 검사한 서류가 없어요</h2>
          <p>졸업·재학·경력증명서, 성적표, 자격증 사본을 올리면 서류끼리 대조하고, 편집 흔적과 AI 생성 표시를 찾아 위험 점수로 보여 드려요.</p>
          <Link to="/upload" className="btn btn-primary btn-lg">서류 올리기 <ArrowRightIcon /></Link>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="toolbar">
        <p className="muted">
          파일 {stats.total}개 · {running ? <span className="live"><i />실시간 갱신 중</span> : '모든 검사 완료'}
        </p>
        <button className="btn btn-ghost" onClick={() => void load()} disabled={loading}>
          <RefreshIcon /> {loading ? '불러오는 중…' : '새로고침'}
        </button>
      </div>

      {/* ── 요약 ── */}
      <div className="overview">
        <section className="card hero-card">
          <div className="hero-label">위조 의심 서류</div>
          <div className="hero-figure">
            {stats.high + stats.suspicious}
            <span>/ 검사 완료 {done.length}개</span>
          </div>
          <SegmentedBar segments={segments} total={stats.total} ariaLabel="검사 결과 구성" />
        </section>
        <div className="tiles">
          <div className="card tile">
            <div className="tile-label">평균 위험 점수</div>
            <div className="tile-value">{stats.avg ?? '–'}<small>/ 100</small></div>
            {stats.avg != null && <RiskMeter score={stats.avg} level={stats.avg >= 70 ? 'high' : stats.avg >= 40 ? 'suspicious' : 'low'} compact />}
          </div>
          <button type="button" className="card tile tile-link" disabled={!stats.top} onClick={() => stats.top && open(stats.top.fileId)}>
            <div className="tile-label">가장 위험한 서류</div>
            {stats.top ? (
              <>
                <div className="tile-value tile-value-sm" title={stats.top.originalName}>{stats.top.originalName}</div>
                <RiskBadge level={stats.top.summary!.riskLevel} score={stats.top.summary!.riskScore} />
              </>
            ) : <div className="tile-value">–</div>}
          </button>
          <div className="card tile">
            <div className="tile-label">단계별 위조 의심</div>
            <div className="tile-split">
              <div><b>{stageSuspected.editing}</b><span>2차 편집 흔적</span></div>
              <div><b>{stageSuspected.ai}</b><span>3차 AI 표시</span></div>
            </div>
          </div>
          <div className="card tile">
            <div className="tile-label">1차 서류 불일치</div>
            <div className="tile-value">{stats.crossOn ? stats.mismatch : '–'}<small>{stats.crossOn ? '건' : ''}</small></div>
            <p className="tile-note">{stats.crossOn ? '지원자에게 소명 요청' : '교차검증이 꺼져 있어요'}</p>
          </div>
        </div>
      </div>

      {/* ── 차트 ── */}
      <div className="chart-row">
        <ChartCard title="파일별 위험 점수" subtitle="40점부터 위조 의심, 70점부터 강한 위조 의심 · 막대를 누르면 상세로 이동"
          table={
            <table className="data-table">
              <thead><tr><th>파일</th><th className="num">위험 점수</th><th>판정</th></tr></thead>
              <tbody>{riskRows.map((r) => <tr key={r.id}><td>{r.label}</td><td className="num">{r.score}</td><td>{RISK_LABEL[r.level]}</td></tr>)}</tbody>
            </table>
          }>
          <RiskChart rows={riskRows} onSelect={open} />
        </ChartCard>
        <ChartCard title="위조를 잡은 근거" subtitle="근거가 나온 파일 수 · 검사 방법별"
          table={
            <table className="data-table">
              <thead><tr><th>검사 방법</th><th>찾는 것</th><th className="num">파일 수</th></tr></thead>
              <tbody>{sourceCounts.map((s) => <tr key={s.key}><td>{s.label}</td><td>{s.hint}</td><td className="num">{s.value}</td></tr>)}</tbody>
            </table>
          }>
          <BarList items={sourceCounts} unit="개 파일" empty="아직 위조 근거가 나온 파일이 없어요." />
          <p className="chart-foot">메타데이터(기록)만으로 잡힌 경우, 기록을 지운 위조는 놓칠 수 있어요.</p>
        </ChartCard>
      </div>

      {/* ── 1차 교차검증 ── */}
      {batches.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2>1차 교차검증 · 지원자별</h2>
            <p>AI가 서류에서 읽은 이름·날짜·성적을 서로 맞춰 봤어요. 불일치는 위조 판정이 아니라 확인 요청이에요.</p>
          </div>
          <div className="batch-grid">
            {batches.map((b) => <BatchCard key={b.batchId} batch={b} />)}
          </div>
        </section>
      )}

      {/* ── 파일 표 ── */}
      <section className="card table-card">
        <header className="card-head">
          <div>
            <h2>파일별 결과</h2>
            <p>완료된 파일을 누르면 근거와 의심 위치를 볼 수 있어요.</p>
          </div>
          <div className="chips" role="tablist" aria-label="결과 필터">
            {FILTERS.map((f) => (
              <button key={f.key} role="tab" aria-selected={filter === f.key}
                className={`chip${filter === f.key ? ' chip-on' : ''}`} onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
        </header>
        {visible.length === 0 ? (
          <p className="viz-empty">해당하는 파일이 없어요.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table files-table">
              <thead>
                <tr><th>파일</th><th>위험 점수</th><th>2차</th><th>3차</th><th>상태</th><th>자동 삭제까지</th><th aria-label="동작" /></tr>
              </thead>
              <tbody>
                {visible.map((f) => {
                  const s = f.summary;
                  const doneRow = f.status === 'completed' && s;
                  return (
                    <tr key={f.fileId} className={doneRow ? 'row-link' : ''} onClick={doneRow ? () => open(f.fileId) : undefined}>
                      <td>
                        <div className="file-cell">
                          <span className="file-glyph">{f.kind === 'image' ? <ImageIcon /> : <FileIcon />}</span>
                          <div>
                            {doneRow
                              ? <Link to={`/results/${encodeURIComponent(f.fileId)}`} onClick={(e) => e.stopPropagation()} className="file-name">{f.originalName}</Link>
                              : <span className="file-name">{f.originalName}</span>}
                            <span className="file-meta">{KIND_LABEL[f.kind]} · {formatDate(f.uploadedAt)}</span>
                          </div>
                        </div>
                      </td>
                      <td className="risk-cell">
                        {doneRow ? (
                          <div className="risk-inline"><RiskBadge level={s.riskLevel} score={s.riskScore} /><RiskMeter score={s.riskScore} level={s.riskLevel} compact /></div>
                        ) : f.status === 'failed' ? <span className="muted" title={f.error?.message}>{f.error?.message ?? '검사 실패'}</span>
                          : <span className="muted">결과 대기 중</span>}
                      </td>
                      <td>{doneRow ? <StageMark v={s.stages.editing} /> : '–'}</td>
                      <td>{doneRow ? <StageMark v={s.stages.ai} /> : '–'}</td>
                      <td><StatusBadge status={f.status} /></td>
                      <td className="muted nowrap">{formatRemaining(f.expiresAt)}</td>
                      <td className="num">
                        <button className="btn-icon danger" title={`${f.originalName} 삭제`} disabled={deletingId === f.fileId}
                          onClick={(e) => { e.stopPropagation(); void handleDelete(f); }}>
                          <TrashIcon /><span className="sr-only">삭제</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleteFailed && (
        <Modal title="삭제 요청에 실패했습니다" onClose={() => setDeleteFailed(null)}
          actions={
            <>
              <button className="btn" onClick={() => setDeleteFailed(null)}>돌아가기</button>
              <button className="btn btn-primary" disabled={deletingId !== null} onClick={() => void handleDelete(deleteFailed.file)}>
                {deletingId ? '삭제 중…' : '다시 시도'}
              </button>
            </>
          }>
          {deleteFailed.message}
        </Modal>
      )}
    </div>
  );
}

function StageMark({ v }: { v: 'suspected' | 'low_risk' }) {
  return v === 'suspected'
    ? <span className="stage-mark stage-mark-bad">● 의심</span>
    : <span className="stage-mark">○ 낮음</span>;
}

function BatchCard({ batch: b }: { batch: BatchSummary }) {
  const on = b.crossCheckStatus === 'completed';
  return (
    <Link to={`/batches/${encodeURIComponent(b.batchId)}`} className="card batch-card">
      <div className="batch-top">
        <span className="batch-avatar"><UserIcon size={16} /></span>
        <div>
          <strong>{b.label ?? `지원자 묶음 · ${formatDate(b.createdAt)}`}</strong>
          <span>서류 {b.fileCount}개</span>
        </div>
        <ArrowRightIcon />
      </div>
      <div className="batch-stats">
        <div><b className={b.suspectedCount ? 'txt-bad' : ''}>{b.suspectedCount}</b><span>위조 의심 파일</span></div>
        <div><b className={on && b.mismatchCount ? 'txt-warn' : ''}>{on ? b.mismatchCount : '–'}</b><span>서류 불일치</span></div>
        <div><b>{on ? b.reviewCount : '–'}</b><span>확인 필요</span></div>
      </div>
      <p className="batch-note">
        위조 의심 중 2차 {b.editingSuspectedCount} · 3차 {b.aiSuspectedCount}
        {' · '}
        {b.crossCheckStatus === 'waiting' ? 'AI가 서류를 읽는 중…' : on ? '교차검증 완료' : '교차검증 꺼짐 (서버에 AI 키 필요)'}
      </p>
    </Link>
  );
}
