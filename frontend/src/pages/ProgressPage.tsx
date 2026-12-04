import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { InspectionFileItem } from '../types/inspection';

interface ProgressPageProps {
  files: InspectionFileItem[];
  onRetryInspection: (fileId: string) => void;
  onRefreshStatus: () => void;
  onGoToResults: () => void;
}

export const ProgressPage: React.FC<ProgressPageProps> = ({
  files,
  onRetryInspection,
  onRefreshStatus,
  onGoToResults,
}) => {
  const waitingCount = files.filter((f) => f.status === '대기').length;
  const inspectingCount = files.filter((f) => f.status === '검사 중').length;
  const completedCount = files.filter((f) => f.status === '완료').length;
  const failedCount = files.filter((f) => f.status === '실패').length;

  const failedFiles = files.filter((f) => f.status === '실패');

  return (
    <div className="page-container progress-page">
      <div className="page-header-row">
        <div>
          <h1>검사 진행</h1>
          <p className="page-subtitle">
            파일은 한 번에 5개 이하, 파일당 20MB 이하로 검사하며 업로드 24시간 후 자동 삭제됩니다.
          </p>
        </div>

        <button
          type="button"
          className="btn-primary-large"
          disabled={completedCount === 0}
          onClick={onGoToResults}
        >
          결과 확인
        </button>
      </div>

      <div className="summary-grid">
        <div className="summary-card">
          <div className="summary-label">대기</div>
          <div className="summary-value">{waitingCount}건</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">검사 중</div>
          <div className="summary-value">{inspectingCount}건</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">완료</div>
          <div className="summary-value">{completedCount}건</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">실패</div>
          <div className="summary-value">{failedCount}건</div>
        </div>
      </div>

      <section className="section-block">
        <h2 className="section-title">파일별 검사 상태</h2>

        {files.length === 0 ? (
          <div className="empty-box">현재 검사 중인 파일이 없습니다. 업로드 화면에서 파일을 먼저 올려주세요.</div>
        ) : (
          <div className="file-list-box">
            {files.map((item) => (
              <div key={item.fileId} className="file-row">
                <div className="file-info">
                  <div className="file-name">{item.fileName}</div>
                  <div className="file-meta">
                    {item.category} · 업로드 {item.uploadedAt}
                  </div>
                  {item.status === '검사 중' && (
                    <div className="file-ai-status">AI 판독 포함 검사 중 · 보통 5~10초 걸릴 수 있습니다.</div>
                  )}
                </div>

                <div className="file-actions">
                  <span
                    className={`status-badge ${
                      item.status === '완료'
                        ? 'badge-done'
                        : item.status === '검사 중' || item.status === '대기'
                        ? 'badge-progress'
                        : 'badge-fail'
                    }`}
                  >
                    {item.status}
                  </span>

                  {item.status === '실패' && (
                    <button
                      type="button"
                      className="btn-primary-small"
                      onClick={() => onRetryInspection(item.fileId)}
                    >
                      다시 검사
                    </button>
                  )}
                </div>
              </div>
            ))}

            {failedFiles.map((failed) => (
              <div key={`err_${failed.fileId}`} className="inline-fail-row">
                <div className="inline-fail-left">
                  <AlertTriangle size={20} color="#374151" />
                  <div>
                    <div className="inline-fail-title">{failed.fileName} 검사에 실패했습니다</div>
                    <div className="inline-fail-desc">
                      {failed.errorMessage ||
                        '분석 중 연결이 끊겨 검사를 마치지 못했습니다. 다른 파일의 검사에는 영향이 없습니다.'}
                    </div>
                  </div>
                </div>
                <button type="button" className="btn-outline" onClick={onRefreshStatus}>
                  새로고침
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};