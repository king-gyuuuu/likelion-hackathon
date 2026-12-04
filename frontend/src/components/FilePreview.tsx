// 원본 미리보기 + 의심 영역 강조 (FEAT-005, SPEC-003)
// 원본은 세션 헤더가 필요해 Blob으로 받고, PDF는 pdfjs로 해당 페이지를 그림으로 그린다.
import { useEffect, useState } from 'react';
import { getFileContent } from '../api/client';
import type { FileItem, SuspiciousRegion } from '../types/api';

/** tone 'ai' = 3차 AI 판독이 지목한 위치 (2차와 다른 색) */
export type ToneRegion = SuspiciousRegion & { tone?: 'ai' };

interface Props {
  file: FileItem;
  regions: ToneRegion[];
}

type Preview =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'image'; url: string }
  | { kind: 'pdf'; pages: string[] };

/** PDF 각 페이지를 이미지 주소로 그린다. 페이지가 많으면 앞쪽만. */
async function renderPdf(blob: Blob, maxPages = 10): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const pages: string[] = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    pages.push(canvas.toDataURL('image/png'));
  }
  await task.destroy();
  return pages;
}

/** 0~1 범위 안에 있는 영역만 강조한다 (미리보기 범위 밖은 표시하지 않음). */
const inRange = (r: SuspiciousRegion) =>
  r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 && r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001;

export function FilePreview({ file, regions }: Props) {
  const [preview, setPreview] = useState<Preview>({ kind: 'loading' });
  const [pageNo, setPageNo] = useState(() => regions.find(inRange)?.page ?? 1);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () => {
      if (file.kind === 'document') return setPreview({ kind: 'none' }); // Word는 미리보기를 만들지 않는다
      try {
        const blob = await getFileContent(file.fileId);
        if (file.kind === 'pdf') {
          const pages = await renderPdf(blob);
          if (!cancelled) setPreview(pages.length ? { kind: 'pdf', pages } : { kind: 'none' });
        } else {
          objectUrl = URL.createObjectURL(blob);
          if (!cancelled) setPreview({ kind: 'image', url: objectUrl });
        }
      } catch {
        if (!cancelled) setPreview({ kind: 'none' });
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl); // 화면을 떠날 때 메모리 해제
    };
  }, [file.fileId, file.kind]);

  if (preview.kind === 'loading') return <div className="card fallback"><p className="muted">미리보기를 불러오는 중…</p></div>;

  const fallback = (
    <div className="card fallback">
      <strong>미리보기를 표시할 수 없습니다</strong>
      <p className="muted">의심 영역 데이터가 없거나 미리보기를 만들 수 없어도 판별 결과와 설명은 그대로 확인할 수 있습니다.</p>
    </div>
  );
  if (preview.kind === 'none') return fallback;

  const pages = preview.kind === 'pdf' ? preview.pages : [preview.url];
  const current = Math.min(Math.max(pageNo, 1), pages.length);
  const pageRegions = regions.filter((r) => r.page === current && inRange(r));

  return (
    <>
      <div className="preview-frame">
        <div className="preview-canvas">
          <img src={pages[current - 1]} alt={`${file.originalName} 미리보기 ${current}페이지`}
            onError={() => setPreview({ kind: 'none' })} />
          {pageRegions.map((r, i) => (
            // 좌표는 0~1 비율이라 미리보기 크기에 그대로 맞는다. 번호는 아래 목록과 같다.
            <div key={i} className={`region${r.tone === 'ai' ? ' region-ai' : ''}`} title={r.reason}
              style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.width * 100}%`, height: `${r.height * 100}%` }}>
              <span className="region-no">{i + 1}</span>
            </div>
          ))}
        </div>
      </div>

      {pages.length > 1 && (
        <div className="pager">
          {pages.map((_, i) => {
            const flagged = regions.some((r) => r.page === i + 1);
            return (
              <button key={i} className={`chip${i + 1 === current ? ' chip-on' : ''}`} onClick={() => setPageNo(i + 1)}>
                {i + 1}쪽{flagged ? ' ●' : ''}
              </button>
            );
          })}
        </div>
      )}

      {pageRegions.length > 0 ? (
        <ol className="region-reasons">
          {pageRegions.map((r, i) => (
            <li key={i}>
              <span className={`region-no${r.tone === 'ai' ? ' region-no-ai' : ''}`}>{i + 1}</span>
              <span>{r.tone === 'ai' && <b className="region-tag">3차 AI 판독</b>}{r.reason}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted small preview-note">
          {regions.length > 0 ? '다른 쪽에 의심 위치가 있어요.' : '이 파일에서 위치를 특정한 의심 영역은 없어요. 근거는 오른쪽 목록에서 볼 수 있어요.'}
        </p>
      )}
    </>
  );
}
