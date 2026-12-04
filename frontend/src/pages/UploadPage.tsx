import React, { useRef, useState } from 'react';
import { Upload, RotateCw, Trash2 } from 'lucide-react';
import { InspectionFileItem } from '../types/inspection';
import { ACCEPT_ATTR } from '../services/api';

interface UploadPageProps {
  variant: 'default' | 'input-error' | 'upload-failure';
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
  variant,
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
  // 서버에 접수된 파일이 하나라도 있으면 검사 진행 화면으로 갈 수 있다 (검사는 업로드 즉시 시작됨).
  const hasReadyFiles = files.some((f) => f.uploaded);
  const pageCopy = {
    default: {
      title: '검사할 파일 올리기',
      subtitle: '이미지·문서·PDF를 올리면 위조 가능성과 근거, 위험도를 확인할 수 있습니다.',
      dropzoneTitle: '파일을 여기로 끌어놓거나 선택하세요',
      dropzoneMeta: 'PDF·JPG·PNG·WEBP·Word(.docx) · 한 번에 최대 5개 · 파일당 20MB 이하',
      sectionTitle: '업로드한 파일',
    },
    'input-error': {
      title: '검사 파일 업로드',
      subtitle: '허용 형식은 이미지·PDF·문서이며 최대 5개, 파일당 20MB까지 가능합니다.',
      dropzoneTitle: '파일을 선택하거나 여기에 끌어 놓으세요',
      dropzoneMeta: '이미지·PDF·문서 · 최대 5개 · 파일당 20MB',
      sectionTitle: '선택한 파일',
    },
    'upload-failure': {
      title: '파일 업로드',
      subtitle:
        '한 번에 5개 이하, 파일당 20MB 이하의 이미지·문서·PDF를 올릴 수 있습니다. 업로드된 파일은 24시간 후 자동 삭제됩니다.',
      dropzoneTitle: '여기에 파일을 끌어 놓거나 클릭해 선택하세요',
      dropzoneMeta: '',
      sectionTitle: '업로드 목록',
    },
  }[variant];
  const orderedFiles =
    variant === 'upload-failure'
      ? [...files].sort((a, b) => Number(b.status === '실패') - Number(a.status === '실패'))
      : files;

  return (
    <div className={`page-container upload-page upload-page--${variant}`}>
      <div className="page-header">
        <h1>{pageCopy.title}</h1>
        <p className="page-subtitle">{pageCopy.subtitle}</p>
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
        {variant === 'default' && <Upload size={28} className="dropzone-icon" />}
        <div className="dropzone-title">{pageCopy.dropzoneTitle}</div>
        {pageCopy.dropzoneMeta && <div className="dropzone-meta">{pageCopy.dropzoneMeta}</div>}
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
        {variant === 'default' && (
          <div className="dropzone-notice">업로드한 자료는 24시간 후 자동 삭제됩니다.</div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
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
          accept={ACCEPT_ATTR}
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
        <h2 className="section-title">{pageCopy.sectionTitle}</h2>

        {files.length === 0 ? (
          <div className="empty-box">아직 업로드된 파일이 없습니다. 위 영역에 파일을 추가해 주세요.</div>
        ) : (
          <div className="file-list-box">
            {orderedFiles.map((item) => {
              const isRetrying = retryingIds.has(item.fileId);
              return (
                <div key={item.fileId} className="file-row">
                  <div className="file-info">
                    <div className="file-name">{item.fileName}</div>
                    <div className="file-meta">
                      {variant === 'default'
                        ? `${item.category} · ${item.uploadedAt}`
                        : `형식 ${item.category} · 업로드 ${item.uploadedAt}`}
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
                          : item.status === '검사 중' || item.status === '대기' || item.status === '업로드 중'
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

      {variant === 'input-error' && (
        <div className="upload-expiry-note">업로드 자료는 24시간 후 자동 삭제됩니다.</div>
      )}

      {variant === 'default' && (hasFailedFiles || inlineErrorBanner) && (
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

      {variant === 'default' && (
        <div className="bottom-action-bar">
          <button
            type="button"
            className="btn-primary-large"
            disabled={!hasReadyFiles}
            onClick={onStartInspection}
          >
            검사 진행 보기
          </button>
        </div>
      )}
    </div>
  );
};