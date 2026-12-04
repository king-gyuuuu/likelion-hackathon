import React, { useRef, useState } from 'react';
import { Upload, RotateCw, Trash2 } from 'lucide-react';
import { InspectionFileItem } from '../types/inspection';

interface UploadPageProps {
  files: InspectionFileItem[];
  retryingIds: Set<string>;
  inlineErrorBanner: string | null;
  onSelectFiles: (fileList: FileList | File[]) => void;
  onRetryFile: (fileId: string) => void;
  onReplaceFile: (targetFileId: string, newFile: File) => void;
  onRemoveFile: (fileId: string) => void;
  onStartInspection: () => void;
  replaceInputRef: React.RefObject<HTMLInputElement | null>;
  replaceTargetId: string | null;
}

export const UploadPage: React.FC<UploadPageProps> = ({
  files,
  retryingIds,
  inlineErrorBanner,
  onSelectFiles,
  onRetryFile,
  onReplaceFile,
  onRemoveFile,
  onStartInspection,
  replaceInputRef,
  replaceTargetId,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onSelectFiles(e.dataTransfer.files);
    }
  };

  const hasFailedFiles = files.some((f) => f.status === '실패');
  const hasReadyFiles = files.some((f) => f.status === '완료' || f.status === '대기');

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>검사할 파일 올리기</h1>
        <p className="page-subtitle">
          이미지·문서·PDF를 올리면 위조 가능성과 근거, 신뢰도를 확인할 수 있습니다.
        </p>
      </div>

      <div
        className={`dropzone ${isDragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload size={28} className="dropzone-icon" />
        <div className="dropzone-title">파일을 여기로 끌어놓거나 선택하세요</div>
        <div className="dropzone-meta">이미지·문서·PDF 형식 지원 · 한 번에 최대 5개 · 파일당 20MB 이하</div>
        <button
          type="button"
          className="btn-outline"
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
        >
          파일 선택
        </button>
        <div className="dropzone-notice">업로드한 자료는 24시간 후 자동 삭제됩니다.</div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.doc,.docx,.hwp,.hwpx,.txt"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onSelectFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={replaceInputRef}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.doc,.docx,.hwp,.hwpx,.txt"
          style={{ display: 'none' }}
          onChange={(e) => {
            if (e.target.files && e.target.files[0] && replaceTargetId) {
              onReplaceFile(replaceTargetId, e.target.files[0]);
              e.target.value = '';
            }
          }}
        />
      </div>

      <section className="section-block">
        <h2 className="section-title">업로드한 파일</h2>

        {files.length === 0 ? (
          <div className="empty-box">아직 업로드된 파일이 없습니다. 위 영역에 파일을 추가해 주세요.</div>
        ) : (
          <div className="file-list-box">
            {files.map((item) => {
              const isRetrying = retryingIds.has(item.fileId);
              return (
                <div key={item.fileId} className="file-row">
                  <div className="file-info">
                    <div className="file-name">{item.fileName}</div>
                    <div className="file-meta">
                      {item.category} · {item.uploadedAt}
                      {item.errorMessage ? ` · ${item.errorMessage}` : ''}
                    </div>
                  </div>

                  <div className="file-actions">
                    {item.status === '실패' && (
                      <button
                        type="button"
                        className="btn-mini"
                        disabled={isRetrying}
                        onClick={() => onRetryFile(item.fileId)}
                      >
                        <RotateCw size={13} />
                        {isRetrying ? '재시도 중...' : '다시 시도'}
                      </button>
                    )}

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

                    <button
                      type="button"
                      className="icon-btn"
                      title="목록에서 제거"
                      onClick={() => onRemoveFile(item.fileId)}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {(hasFailedFiles || inlineErrorBanner) && (
        <div className="warning-banner">
          <div className="warning-banner-title">교체가 필요한 파일이 있습니다</div>
          <div className="warning-banner-desc">
            {inlineErrorBanner ||
              '지원하지 않는 형식, 빈 파일, 암호화된 PDF는 검사할 수 없습니다. 다른 파일로 교체해 주세요.'}
          </div>
          <div className="warning-banner-links">
            <button type="button" className="text-link-btn" onClick={() => fileInputRef.current?.click()}>
              파일 수정
            </button>
            <button type="button" className="text-link-btn" onClick={() => fileInputRef.current?.click()}>
              다시 업로드
            </button>
            {hasFailedFiles && (
              <button
                type="button"
                className="text-link-btn"
                onClick={() => {
                  const firstFailed = files.find((f) => f.status === '실패');
                  if (firstFailed) onRetryFile(firstFailed.fileId);
                }}
              >
                다시 시도
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bottom-action-bar">
        <button
          type="button"
          className="btn-primary-large"
          disabled={!hasReadyFiles}
          onClick={onStartInspection}
        >
          검사 시작
        </button>
      </div>
    </div>
  );
};
