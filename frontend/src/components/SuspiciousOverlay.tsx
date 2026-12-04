import React from 'react';
import { FileText } from 'lucide-react';
import { InspectionFileItem } from '../types/inspection';

interface SuspiciousOverlayProps {
  file: InspectionFileItem;
  selectedPage: number;
  onChangePage: (page: number) => void;
}

export const SuspiciousOverlay: React.FC<SuspiciousOverlayProps> = ({
  file,
  selectedPage,
  onChangePage,
}) => {
  const regions = file.result?.suspiciousRegions || [];
  const validRegions = regions.filter(
    (r) =>
      r.page === selectedPage &&
      r.x >= 0 &&
      r.y >= 0 &&
      r.width > 0 &&
      r.height > 0 &&
      r.x + r.width <= 1 &&
      r.y + r.height <= 1
  );

  const pages = Array.from(new Set([1, ...regions.map((r) => r.page)])).sort((a, b) => a - b);

  return (
    <div className="preview-wrapper">
      <div className="preview-toolbar">
        <span className="preview-filename">{file.fileName} 미리보기</span>
        {pages.length > 1 && (
          <div className="page-switcher">
            {pages.map((p) => (
              <button
                key={p}
                type="button"
                className={`page-btn ${selectedPage === p ? 'active' : ''}`}
                onClick={() => onChangePage(p)}
              >
                {p}페이지
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="preview-stage">
        {file.category === '이미지' && file.previewUrl ? (
          <img src={file.previewUrl} alt={file.fileName} className="preview-image" />
        ) : file.category === 'PDF' && file.previewUrl ? (
          <iframe
            src={`${file.previewUrl}#page=${selectedPage}&toolbar=0&navpanes=0`}
            title={file.fileName}
            className="preview-iframe"
          />
        ) : (
          <div className="preview-fallback">
            <FileText size={40} color="#6b7280" />
            <p className="fallback-title">{file.fileName}</p>
            <p className="fallback-sub">
              문서 형식({file.category})은 브라우저 직접 렌더링 대신 추출된 메타데이터와 구조 영역 기준으로 표시됩니다.
            </p>
          </div>
        )}

        {validRegions.map((region) => (
          <div
            key={region.id}
            className="suspicious-box"
            style={{
              left: `${region.x * 100}%`,
              top: `${region.y * 100}%`,
              width: `${region.width * 100}%`,
              height: `${region.height * 100}%`,
            }}
          >
            <span className="suspicious-tag">{region.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
