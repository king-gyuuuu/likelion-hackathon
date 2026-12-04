// 결과 상세 화면 (FEAT-004, FEAT-005, SPEC-003 / 와이어프레임 06)
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { getResult } from '../api/client';
import { ApiError } from '../api/errors';
import { ErrorPanel } from '../components/ErrorPanel';
import { StatusBadge } from '../components/StatusBadge';
import { formatDate, KIND_LABEL, STATUS_LABEL, VERDICT_LABEL } from '../format';
import type { InspectionResult, PreviewPage, SuspiciousRegion } from '../types/api';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ok'; result: InspectionResult }
  | { kind: 'denied' }
  | { kind: 'not_completed' }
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
      const result = await getResult(fileId);
      if (seq === requestSeq.current) setState({ kind: 'ok', result });
    } catch (e) {
      if (seq !== requestSeq.current) return;
      if (e instanceof ApiError && e.isAccessDenied) setState({ kind: 'denied' });
      else if (e instanceof ApiError && e.code === 'NOT_COMPLETED') setState({ kind: 'not_completed' });
      else setState({ kind: 'error' });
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
          <strong>아직 검사가 끝나지 않은 파일입니다.</strong>
          <p className="muted">검사가 완료되면 결과 목록에서 다시 열어 주세요.</p>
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

      {state.kind === 'ok' && <ResultView key={state.result.fileId} result={state.result} />}

      <div className="page-foot">
        <Link to="/results" className="text-link">검사 자료 목록으로</Link>
      </div>
    </div>
  );
}

function ResultView({ result }: { result: InspectionResult }) {
  return (
    <>
      <div className="card file-summary">
        <div>
          <div className="file-name">{result.fileName}</div>
          <div className="file-meta">
            형식 {KIND_LABEL[result.fileKind]} · 업로드 {formatDate(result.uploadedAt)}
          </div>
        </div>
        <div className="file-summary-badges">
          {result.isMock && <span className="badge badge-mock">모의 결과</span>}
          <StatusBadge status={result.status} />
        </div>
      </div>

      <div className="card notice">
        <strong className="notice-title">주의 안내</strong>
        <p>
          이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있습니다. 채용 결정은 담당자가 직접
          판단해 주세요.
        </p>
      </div>

      <div className="detail-grid">
        <section>
          <h2 className="section-title">의심 영역 미리보기</h2>
          <RegionPreview pages={result.previewPages} regions={result.regions} />
        </section>

        <section>
          <h2 className="section-title">판별 결과</h2>
          <div className="card verdict-card">
            <div className={`verdict-head verdict-${result.verdict}`}>
              <div className="muted small">판별 결과</div>
              <div className="verdict-text">{result.verdict ? VERDICT_LABEL[result.verdict] : '-'}</div>
            </div>
            <dl className="verdict-rows">
              <div><dt>신뢰도 점수</dt><dd>{result.confidence ?? '-'}점</dd></div>
              <div><dt>검사 상태</dt><dd>{STATUS_LABEL[result.status]}</dd></div>
            </dl>
          </div>

          {result.confidence != null && <ConfidenceBar value={result.confidence} />}

          <h2 className="section-title">판별 설명</h2>
          <div className="card explanations">
            {result.explanations.length > 0 ? (
              result.explanations.map((t, i) => <p key={i}>{t}</p>)
            ) : (
              <p className="muted">제공된 설명이 없습니다.</p>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="confidence-bar">
      <div className="confidence-bar-head">
        <span>신뢰도 점수</span>
        <strong>{v} / 100</strong>
      </div>
      <div className="bar" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className="bar-fill" style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}

/** 페이지 범위 안에 완전히 들어가는 영역만 강조한다 (FEAT-005 비즈니스 규칙). */
function regionInPage(r: SuspiciousRegion, p: PreviewPage): boolean {
  return r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 &&
    r.x + r.width <= p.width && r.y + r.height <= p.height;
}

function RegionPreview({ pages, regions }: { pages: PreviewPage[]; regions: SuspiciousRegion[] }) {
  // 의심 영역이 있는 첫 페이지를 먼저 연다.
  const firstFlagged = pages.find((p) => regions.some((r) => r.page === p.page && regionInPage(r, p)));
  const [pageNo, setPageNo] = useState(firstFlagged?.page ?? pages[0]?.page ?? 1);
  // 불러오지 못한 페이지 번호. 한 페이지가 깨져도 다른 페이지는 계속 볼 수 있다.
  const [brokenPages, setBrokenPages] = useState<Set<number>>(() => new Set());

  const page = pages.find((p) => p.page === pageNo);
  const pageRegions = page ? regions.filter((r) => r.page === page.page && regionInPage(r, page)) : [];
  const hasAnyRegion = regions.length > 0;

  const fallback = (
    <div className="card fallback">
      <strong>미리보기를 표시할 수 없습니다</strong>
      <p className="muted">
        의심 영역 데이터가 없거나 미리보기를 만들 수 없어도 판별 결과와 설명은 그대로 확인할 수 있습니다.
      </p>
    </div>
  );

  if (!page) return fallback;

  return (
    <>
      {brokenPages.has(page.page) ? fallback : (
      <div className="preview-frame">
        <div className="preview-canvas">
          <img src={page.url} alt={`미리보기 ${page.page}페이지`}
            onError={() => setBrokenPages((s) => new Set(s).add(page.page))} />
          {pageRegions.map((r, i) => (
            // 원본 픽셀 좌표를 비율로 바꿔 확대·축소된 미리보기에 맞춘다 (SPEC-003).
            <div key={i} className="region" title={r.label}
              style={{
                left: `${(r.x / page.width) * 100}%`,
                top: `${(r.y / page.height) * 100}%`,
                width: `${(r.width / page.width) * 100}%`,
                height: `${(r.height / page.height) * 100}%`,
              }}>
              {r.label && <span className="region-label">{r.label}</span>}
            </div>
          ))}
        </div>
      </div>
      )}

      {pages.length > 1 && (
        <div className="pager">
          {pages.map((p) => {
            const flagged = regions.some((r) => r.page === p.page);
            return (
              <button key={p.page} className={`chip${p.page === pageNo ? ' chip-active' : ''}`}
                onClick={() => setPageNo(p.page)}>
                {p.page}페이지{flagged ? ' ●' : ''}
              </button>
            );
          })}
        </div>
      )}

      <p className="muted small">
        {hasAnyRegion
          ? '붉은 테두리로 표시된 부분이 분석기가 지목한 의심 위치입니다.'
          : '이 파일에서 분석기가 지목한 의심 위치가 없습니다.'}
      </p>
    </>
  );
}
