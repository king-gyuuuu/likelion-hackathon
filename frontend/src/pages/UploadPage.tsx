// 서류 업로드 (FEAT-001, FEAT-002, FEAT-006)
import React, { useRef, useState } from 'react';
import { ArrowRightIcon, CompareIcon, FileIcon, ImageIcon, LayersIcon, RefreshIcon, SparkIcon, TrashIcon, UploadIcon } from '../components/Icons';
import { ACCEPT_ATTR } from '../services/api';
import type { InspectionFileItem } from '../types/inspection';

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

const STATUS_CLASS: Record<InspectionFileItem['status'], string> = {
  '업로드 중': 'analyzing',
  대기: 'queued',
  '검사 중': 'analyzing',
  완료: 'completed',
  실패: 'failed',
};

const STEPS = [
  { no: '1차', icon: <CompareIcon />, title: '서류끼리 대조', desc: 'AI가 이름·날짜·성적을 읽고, 이력서와 증명서가 서로 맞는지 코드로 비교해요.' },
  { no: '2차', icon: <LayersIcon />, title: '편집 프로그램 흔적', desc: '가려진 글자, 한 칸만 다른 글꼴, 덧붙여 저장한 흔적, 편집 기록, 픽셀 이상을 찾아요.' },
  { no: '3차', icon: <SparkIcon />, title: 'AI 생성 표시', desc: '파일에 AI로 만들었다는 표시(C2PA·SynthID 등)가 남아 있는지 확인해요.' },
];

export const UploadPage: React.FC<UploadPageProps> = ({
  files, retryingIds, inlineErrorBanner, onSelectFiles, onRetryFile, onReplaceFile, onRemoveFile, onStartInspection,
  replaceInputRef, replaceTargetId,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) onSelectFiles(e.dataTransfer.files);
  };

  const uploaded = files.filter((f) => f.uploaded).length;
  const failed = files.filter((f) => f.status === '실패').length;
  const busy = files.some((f) => f.status === '업로드 중');

  return (
    <div className="page">
      <div className="upload-grid">
        <div className="upload-main">
          <div
            className={`dropzone${isDragging ? ' dragging' : ''}`}
            role="button" tabIndex={0} aria-label="파일 선택 또는 끌어 놓기"
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
          >
            <span className="dropzone-icon"><UploadIcon size={26} /></span>
            <strong>여기에 파일을 끌어 놓거나 눌러서 선택하세요</strong>
            <p>PDF · JPG · PNG · WEBP · Word(.docx) · 한 번에 최대 5개 · 파일당 20MB</p>
            <span className="btn btn-primary">파일 선택</span>
            <small>같은 지원자의 서류(이력서 + 증명서)를 함께 올리면 1차 서류 대조까지 해요</small>
            <input ref={fileInputRef} type="file" multiple accept={ACCEPT_ATTR} hidden
              onChange={(e) => { if (e.target.files?.length) { onSelectFiles(e.target.files); e.target.value = ''; } }} />
            <input ref={replaceInputRef} type="file" accept={ACCEPT_ATTR} hidden
              onChange={(e) => { if (e.target.files?.[0] && replaceTargetId) { onReplaceFile(replaceTargetId, e.target.files[0]); e.target.value = ''; } }} />
          </div>

          {inlineErrorBanner && (
            <div className="inline-alert" role="alert">
              <strong>교체가 필요한 파일이 있어요</strong>
              <p>{inlineErrorBanner}</p>
            </div>
          )}

          <section className="card">
            <header className="card-head">
              <div>
                <h2>올린 파일</h2>
                <p>{files.length === 0 ? '아직 없어요' : `${files.length}개 · 접수 ${uploaded}개${failed ? ` · 실패 ${failed}개` : ''}`}</p>
              </div>
              <button type="button" className="btn btn-primary" disabled={uploaded === 0 || busy} onClick={onStartInspection}>
                검사 진행 보기 <ArrowRightIcon />
              </button>
            </header>
            {files.length === 0 ? (
              <p className="viz-empty">파일을 올리면 바로 검사가 시작되고, 여기에서 접수 상태를 볼 수 있어요.</p>
            ) : (
              <ul className="upload-list">
                {files.map((item) => {
                  const retrying = retryingIds.has(item.fileId);
                  return (
                    <li key={item.fileId} className={item.status === '실패' ? 'is-failed' : ''}>
                      <span className="file-glyph">{item.category === '이미지' ? <ImageIcon /> : <FileIcon />}</span>
                      <div className="upload-info">
                        <span className="file-name">{item.fileName}</span>
                        <span className="file-meta">
                          {item.category} · {(item.sizeBytes / 1_000_000).toFixed(1)} MB
                          {item.status === '실패' && item.errorMessage ? <> · <em>{item.errorMessage}</em></> : null}
                        </span>
                      </div>
                      <span className={`status status-${STATUS_CLASS[item.status]}`}><i aria-hidden="true" />{item.status === '완료' ? '접수됨' : item.status}</span>
                      {item.status === '실패' && (
                        <button type="button" className="btn btn-sm" disabled={retrying} onClick={() => onRetryFile(item.fileId)}>
                          <RefreshIcon size={14} /> {retrying ? '재시도 중…' : item.errorType === 'NETWORK_ERROR' ? '다시 시도' : '파일 교체'}
                        </button>
                      )}
                      <button type="button" className="btn-icon danger" title={`${item.fileName} 제거`} onClick={() => onRemoveFile(item.fileId)}>
                        <TrashIcon /><span className="sr-only">제거</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="upload-side">
          <section className="card">
            <header className="card-head"><div><h2>이렇게 검사해요</h2><p>올리면 자동으로 세 단계를 거쳐요</p></div></header>
            <ol className="steps">
              {STEPS.map((s) => (
                <li key={s.no}>
                  <span className="step-icon">{s.icon}</span>
                  <div>
                    <strong><span className="stage-no">{s.no}</span>{s.title}</strong>
                    <p>{s.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <section className="card tips">
            <h3>정확도를 높이려면</h3>
            <ul>
              <li>메신저로 받은 사진보다 <b>원본 PDF·원본 파일</b>이 좋아요. 메신저는 파일 기록을 지워요.</li>
              <li>같은 지원자의 서류를 <b>한 번에</b> 올려야 서류끼리 비교할 수 있어요.</li>
              <li>결과는 법적 진위 판정이 아니에요. 발급번호가 있으면 발급기관에서 원본을 대조해 주세요.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
};
