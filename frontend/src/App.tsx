import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { listFiles, reanalyzeFile, uploadFiles, deleteFile } from './api/client';
import { ApiError } from './api/errors';
import { ErrorModal } from './components/ErrorModal';
import { ErrorPanel } from './components/ErrorPanel';
import { AppLayout } from './components/Layout';
import { formatDate, isInProgress, STATUS_LABEL } from './format';
import AccessDeniedPage from './pages/AccessDeniedPage';
import BatchDetailPage from './pages/BatchDetailPage';
import DocsPage from './pages/DocsPage';
import { ProgressPage } from './pages/ProgressPage';
import ResultDetailPage from './pages/ResultDetailPage';
import ResultListPage from './pages/ResultListPage';
import { UploadPage } from './pages/UploadPage';
import { detectFileCategory, formatKoreanDate, isPdfEncrypted } from './services/api';
import type { FileItem, FileKind } from './types/api';
import type { ActiveModalInfo, FileCategory, InspectionFileItem } from './types/inspection';

const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** 검사 진행 화면에서 상태를 다시 조회하는 간격 (docs/api.md: 1~2초) */
const POLL_MS = 1500;

const KIND_TO_CATEGORY: Record<FileKind, FileCategory> = { image: '이미지', pdf: 'PDF', document: '문서' };

export function App() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<InspectionFileItem[]>([]);
  const [modal, setModal] = useState<ActiveModalInfo | null>(null);
  const [inlineErrorBanner, setInlineErrorBanner] = useState<string | null>(null);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const patch = (fileId: string, change: Partial<InspectionFileItem>) =>
    setFiles((prev) => prev.map((f) => (f.fileId === fileId ? { ...f, ...change } : f)));

  /** 파일 하나를 서버에 올린다. 파일별 상태와 재시도를 위해 한 개씩 보낸다 (FEAT-002). */
  const performUpload = async (item: InspectionFileItem) => {
    if (!item.rawFile) return;
    patch(item.fileId, { status: '업로드 중', errorType: undefined, errorMessage: undefined });
    try {
      const res = await uploadFiles([item.rawFile]);
      const accepted = res.files[0];
      const rejected = res.rejected[0];
      if (accepted) {
        // 서버가 준 fileId로 바꾼다. 이후 삭제·조회는 이 id를 쓴다.
        patch(item.fileId, { fileId: accepted.fileId, uploaded: true, status: '완료', rawFile: undefined });
        return;
      }
      const message = rejected?.error.message ?? '서버가 이 파일을 받지 않았습니다. 다른 파일로 교체해 주세요.';
      patch(item.fileId, {
        status: '실패',
        errorType: rejected?.error.code === 'ENCRYPTED_PDF' ? 'ENCRYPTED_PDF' : 'SERVER_REJECTED',
        errorMessage: message,
      });
      setModal({ type: 'INPUT_ERROR', title: `${item.fileName}을(를) 검사할 수 없습니다`, description: message });
    } catch (e) {
      const network = e instanceof ApiError && e.code === 'NETWORK';
      const message = e instanceof ApiError ? e.message : '업로드에 실패했습니다.';
      patch(item.fileId, {
        status: '실패',
        errorType: network ? 'NETWORK_ERROR' : 'SERVER_REJECTED',
        errorMessage: message,
      });
      setModal(
        network
          ? {
              type: 'NETWORK_ERROR',
              title: `${item.fileName} 업로드에 실패했습니다`,
              description: '네트워크 연결이 불안정해 파일을 서버로 전송하지 못했습니다. 연결을 확인한 뒤 다시 시도하거나 파일을 교체해 주세요.',
              targetFileId: item.fileId,
              targetFileName: item.fileName,
            }
          : { type: 'INPUT_ERROR', title: `${item.fileName} 업로드에 실패했습니다`, description: message },
      );
    }
  };

  const handleSelectFiles = async (incomingList: FileList | File[]) => {
    setInlineErrorBanner(null);
    const incoming = Array.from(incomingList);

    if (files.length + incoming.length > MAX_FILES) {
      setInlineErrorBanner(
        `한 번에 최대 ${MAX_FILES}개까지만 업로드할 수 있습니다. 기존 파일을 일부 제거한 뒤 다시 선택해 주세요.`,
      );
      setModal({
        type: 'INPUT_ERROR',
        title: '업로드 가능 개수를 초과했습니다',
        description: `한 번에 최대 ${MAX_FILES}개의 파일만 올릴 수 있습니다. 파일을 5개 이하로 줄여서 다시 선택해 주세요.`,
      });
      return;
    }

    const existingSignatures = new Set(files.map((f) => `${f.fileName}_${f.sizeBytes}`));
    const validToUpload: InspectionFileItem[] = [];

    for (const rawFile of incoming) {
      const signature = `${rawFile.name}_${rawFile.size}`;
      if (existingSignatures.has(signature)) continue; // 같은 파일을 두 번 고르면 한 번만 검사
      existingSignatures.add(signature);

      const category = detectFileCategory(rawFile);
      if (!category) {
        setInlineErrorBanner(`${rawFile.name}: 지원하지 않는 파일 형식입니다. PDF, JPG, PNG, WEBP, Word(.docx) 파일로 교체해 주세요.`);
        setModal({
          type: 'INPUT_ERROR',
          title: '지원하지 않는 파일 형식입니다',
          description: `${rawFile.name} 파일은 검사할 수 없는 형식입니다. PDF, 이미지(JPG, PNG, WEBP), Word(.docx) 파일로 교체해 주세요.`,
        });
        continue;
      }

      if (rawFile.size === 0) {
        setInlineErrorBanner(`${rawFile.name}: 내용이 비어 있는 파일(0바이트)은 검사할 수 없습니다.`);
        setModal({
          type: 'INPUT_ERROR',
          title: '빈 파일은 검사할 수 없습니다',
          description: `${rawFile.name} 파일의 크기가 0바이트입니다. 정상적인 파일로 교체해 주세요.`,
        });
        continue;
      }

      if (rawFile.size > MAX_FILE_BYTES) {
        setInlineErrorBanner(`${rawFile.name}: 파일당 최대 크기(20MB)를 초과했습니다.`);
        setModal({
          type: 'INPUT_ERROR',
          title: '파일 크기가 20MB를 초과했습니다',
          description: `${rawFile.name} 파일이 20MB를 넘습니다. 용량을 줄이거나 20MB 이하 파일로 교체해 주세요.`,
        });
        continue;
      }

      const localId = `local_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const base: InspectionFileItem = {
        fileId: localId,
        fileName: rawFile.name,
        category,
        sizeBytes: rawFile.size,
        uploadedAt: formatKoreanDate(),
        status: '업로드 중',
        rawFile,
      };

      if (await isPdfEncrypted(rawFile)) {
        setFiles((prev) => [
          ...prev,
          { ...base, status: '실패', errorType: 'ENCRYPTED_PDF', errorMessage: '비밀번호로 보호된 암호화 PDF입니다.' },
        ]);
        setModal({
          type: 'ENCRYPTED_PDF',
          title: '암호화된 PDF는 검사할 수 없습니다',
          description: `${rawFile.name} 파일이 비밀번호로 보호되어 있어 내용을 읽을 수 없습니다. 보호를 해제한 파일로 교체해 주세요.`,
          targetFileId: localId,
          targetFileName: rawFile.name,
        });
        continue;
      }

      validToUpload.push(base);
    }

    if (validToUpload.length > 0) {
      setFiles((prev) => [...prev, ...validToUpload]);
      // 묶음(batchId)이 첫 응답으로 정해지므로 순서대로 올린다.
      for (const item of validToUpload) await performUpload(item);
    }
  };

  const handleRetryUpload = async (fileId: string) => {
    if (retryingIds.has(fileId)) return; // 재시도 중 중복 클릭 무시
    const target = files.find((f) => f.fileId === fileId);
    if (!target) return;

    if (target.errorType === 'ENCRYPTED_PDF' || target.errorType === 'SERVER_REJECTED') {
      setReplaceTargetId(fileId);
      replaceInputRef.current?.click();
      return;
    }

    setRetryingIds((prev) => new Set(prev).add(fileId));
    await performUpload(target);
    setRetryingIds((prev) => {
      const next = new Set(prev);
      next.delete(fileId);
      return next;
    });
  };

  const handleReplaceFile = async (targetFileId: string, newFile: File) => {
    setFiles((prev) => prev.filter((f) => f.fileId !== targetFileId));
    setReplaceTargetId(null);
    await handleSelectFiles([newFile]);
  };

  const handleRemoveFile = async (fileId: string) => {
    const target = files.find((f) => f.fileId === fileId);
    if (!target) return;
    if (target.uploaded) {
      try {
        await deleteFile(fileId);
      } catch (e) {
        // 이미 지워진 파일은 목록에서도 지운다. 그 밖의 실패는 성공처럼 보이지 않게 안내한다 (FEAT-010).
        if (!(e instanceof ApiError && e.code === 'NOT_FOUND')) {
          setModal({
            type: 'INPUT_ERROR',
            title: '파일 제거에 실패했습니다',
            description: e instanceof ApiError ? e.message : '서버에서 자료를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
          });
          return;
        }
      }
    }
    setFiles((prev) => prev.filter((f) => f.fileId !== fileId));
  };

  const handleModalPrimaryAction = (activeModal: ActiveModalInfo) => {
    setModal(null);
    if (activeModal.type === 'NETWORK_ERROR' && activeModal.targetFileId) {
      void handleRetryUpload(activeModal.targetFileId);
    } else if (activeModal.type === 'ENCRYPTED_PDF' && activeModal.targetFileId) {
      navigate('/upload');
      setReplaceTargetId(activeModal.targetFileId);
      replaceInputRef.current?.click();
    }
  };

  return (
    <>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<Navigate to="/upload" replace />} />
          <Route
            path="/upload"
            element={
              <UploadPage
                files={files}
                retryingIds={retryingIds}
                inlineErrorBanner={inlineErrorBanner}
                onSelectFiles={handleSelectFiles}
                onRetryFile={handleRetryUpload}
                onReplaceFile={handleReplaceFile}
                onRemoveFile={handleRemoveFile}
                onStartInspection={() => navigate('/progress')}
                replaceInputRef={replaceInputRef}
                replaceTargetId={replaceTargetId}
                variant={modal?.type === 'NETWORK_ERROR' ? 'upload-failure' : modal ? 'input-error' : 'default'}
              />
            }
          />
          <Route path="/progress" element={<ProgressRoute />} />
          <Route path="/results" element={<ResultListPage />} />
          <Route path="/results/:fileId" element={<ResultDetailPage />} />
          <Route path="/batches/:batchId" element={<BatchDetailPage />} />
          <Route path="/access-denied" element={<AccessDeniedPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="*" element={<Navigate to="/upload" replace />} />
        </Route>
      </Routes>
      <ErrorModal modal={modal} onClose={() => setModal(null)} onPrimaryAction={handleModalPrimaryAction} />
    </>
  );
}

/** 검사 진행 화면: 서버의 파일 상태를 주기적으로 조회해 보여준다 (FEAT-006, FEAT-008). */
function ProgressRoute() {
  const navigate = useNavigate();
  const [serverFiles, setServerFiles] = useState<FileItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setServerFiles(await listFiles());
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SESSION_REQUIRED') {
        setServerFiles([]); // 아직 업로드하지 않았거나 세션이 만료됨
        setLoadError(null);
      } else {
        setLoadError(e instanceof ApiError ? e.message : '검사 상태를 불러오지 못했습니다.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const running = serverFiles.some((f) => isInProgress(f.status));
  useEffect(() => {
    if (!running || loadError) return;
    const id = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(id);
  }, [running, loadError, refresh]);

  const items: InspectionFileItem[] = serverFiles.map((f) => ({
    fileId: f.fileId,
    uploaded: true,
    fileName: f.originalName,
    category: KIND_TO_CATEGORY[f.kind],
    sizeBytes: f.size,
    uploadedAt: formatDate(f.uploadedAt),
    status: STATUS_LABEL[f.status] as InspectionFileItem['status'],
    errorType: f.error ? 'ANALYSIS_ERROR' : undefined,
    errorMessage: f.error?.message,
  }));

  const retry = async (fileId: string) => {
    try {
      await reanalyzeFile(fileId);
    } catch (e) {
      setLoadError(e instanceof ApiError ? e.message : '다시 검사를 요청하지 못했습니다.');
    }
    await refresh();
  };

  return (
    <>
      {loadError && (
        <div className="page-container" style={{ paddingBottom: 0 }}>
          <ErrorPanel
            title="서버에 연결하지 못했습니다"
            message={`${loadError} 계속 실패하면 업로드 화면으로 돌아가 파일을 다시 선택하세요.`}
            retryLabel="연결 재시도"
            onRetry={() => void refresh()}
            retrying={loading}
          />
        </div>
      )}
      <ProgressPage
        files={items}
        onRetryInspection={(id) => void retry(id)}
        onRefreshStatus={() => void refresh()}
        onGoToResults={() => navigate('/results')}
      />
    </>
  );
}

export default App;
