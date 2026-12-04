import { useEffect, useRef, useState } from 'react';
import {
  ActiveModalInfo,
  InspectionFileItem,
} from './types/inspection';
import {
  deleteFileFromBackend,
  detectFileCategory,
  formatKoreanDate,
  getOrCreateSessionToken,
  isPdfEncrypted,
  requestFileInspection,
  uploadFileToBackend,
} from './services/api';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { AppLayout } from './components/Layout';
import { ErrorModal } from './components/ErrorModal';
import { UploadPage } from './pages/UploadPage';
import { ProgressPage } from './pages/ProgressPage';
import AccessDeniedPage from './pages/AccessDeniedPage';
import DocsPage from './pages/DocsPage';
import ResultDetailPage from './pages/ResultDetailPage';
import ResultListPage from './pages/ResultListPage';
import { getSessionToken, setSessionToken } from './session';

const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const AUTO_EXPIRE_MS = 24 * 60 * 60 * 1000;

export function App() {
  const navigate = useNavigate();
  const [sessionToken] = useState<string>(() => {
    const existingToken = getSessionToken();
    if (existingToken) return existingToken;
    const token = getOrCreateSessionToken();
    setSessionToken(token);
    return token;
  });
  const [files, setFiles] = useState<InspectionFileItem[]>([]);
  const [modal, setModal] = useState<ActiveModalInfo | null>(null);
  const [inlineErrorBanner, setInlineErrorBanner] = useState<string | null>(null);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const createdTimestamps = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setFiles((prev) =>
        prev.filter((item) => {
          const created = createdTimestamps.current.get(item.fileId) || now;
          if (now - created >= AUTO_EXPIRE_MS) {
            if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
            createdTimestamps.current.delete(item.fileId);
            return false;
          }
          return true;
        })
      );
    }, 60000);
    return () => clearInterval(interval);
  }, []);

  const performUpload = async (item: InspectionFileItem) => {
    try {
      const res = await uploadFileToBackend(item, sessionToken);
      setFiles((prev) =>
        prev.map((f) =>
          f.fileId === item.fileId
            ? {
                ...f,
                fileId: res.fileId,
                status: '완료',
                errorType: undefined,
                errorMessage: undefined,
              }
            : f
        )
      );
    } catch {
      setFiles((prev) =>
        prev.map((f) =>
          f.fileId === item.fileId
            ? {
                ...f,
                status: '실패',
                errorType: 'NETWORK_ERROR',
                errorMessage: '네트워크 오류로 업로드에 실패했습니다.',
              }
            : f
        )
      );
      setModal({
        type: 'NETWORK_ERROR',
        title: `${item.fileName} 업로드에 실패했습니다`,
        description:
          '네트워크 연결이 불안정해 파일을 서버로 전송하지 못했습니다. 연결을 확인한 뒤 다시 시도하거나 파일을 교체해 주세요.',
        targetFileId: item.fileId,
        targetFileName: item.fileName,
      });
    }
  };

  const handleSelectFiles = async (incomingList: FileList | File[]) => {
    setInlineErrorBanner(null);
    const incoming = Array.from(incomingList);

    if (files.length + incoming.length > MAX_FILES) {
      setInlineErrorBanner(
        `한 번에 최대 ${MAX_FILES}개까지만 업로드할 수 있습니다. 기존 파일을 일부 제거한 뒤 다시 선택해 주세요.`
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
      if (existingSignatures.has(signature)) {
        continue;
      }
      existingSignatures.add(signature);

      const category = detectFileCategory(rawFile);
      if (!category) {
        setInlineErrorBanner(
          `${rawFile.name}: 지원하지 않는 파일 형식입니다. 이미지, PDF, 문서 파일로 교체해 주세요.`
        );
        setModal({
          type: 'INPUT_ERROR',
          title: '지원하지 않는 파일 형식입니다',
          description: `${rawFile.name} 파일은 검사할 수 없는 형식입니다. 이미지(JPG, PNG), PDF, 문서(DOCX, HWP) 파일로 교체해 주세요.`,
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

      const encrypted = await isPdfEncrypted(rawFile);
      const fileId = `file_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
      const uploadedAt = formatKoreanDate();
      createdTimestamps.current.set(fileId, Date.now());

      if (encrypted) {
        const failedItem: InspectionFileItem = {
          fileId,
          sessionToken,
          fileName: rawFile.name,
          category: 'PDF',
          mimeType: rawFile.type || 'application/pdf',
          sizeBytes: rawFile.size,
          uploadedAt,
          status: '실패',
          errorType: 'ENCRYPTED_PDF',
          errorMessage: '비밀번호로 보호된 암호화 PDF입니다.',
          rawFile,
        };
        setFiles((prev) => [...prev, failedItem]);
        setModal({
          type: 'ENCRYPTED_PDF',
          title: '암호화된 PDF는 검사할 수 없습니다',
          description: `${rawFile.name} 파일이 비밀번호로 보호되어 있어 내용을 읽을 수 없습니다. 보호를 해제한 파일로 교체해 주세요.`,
          targetFileId: fileId,
          targetFileName: rawFile.name,
        });
        continue;
      }

      const previewUrl =
        category === '이미지' || category === 'PDF' ? URL.createObjectURL(rawFile) : undefined;

      const newItem: InspectionFileItem = {
        fileId,
        sessionToken,
        fileName: rawFile.name,
        category,
        mimeType: rawFile.type,
        sizeBytes: rawFile.size,
        uploadedAt,
        status: '검사 중',
        previewUrl,
        rawFile,
      };
      validToUpload.push(newItem);
    }

    if (validToUpload.length > 0) {
      setFiles((prev) => [...prev, ...validToUpload]);
      for (const item of validToUpload) {
        void performUpload(item);
      }
    }
  };

  const handleRetryUpload = async (fileId: string) => {
    if (retryingIds.has(fileId)) return;
    const target = files.find((f) => f.fileId === fileId);
    if (!target) return;

    if (target.errorType === 'ENCRYPTED_PDF') {
      setReplaceTargetId(fileId);
      replaceInputRef.current?.click();
      return;
    }

    setRetryingIds((prev) => new Set(prev).add(fileId));
    setFiles((prev) =>
      prev.map((f) =>
        f.fileId === fileId
          ? { ...f, status: '검사 중', errorType: undefined, errorMessage: undefined }
          : f
      )
    );

    await performUpload(target);

    setRetryingIds((prev) => {
      const next = new Set(prev);
      next.delete(fileId);
      return next;
    });
  };

  const handleReplaceFile = async (targetFileId: string, newFile: File) => {
    setFiles((prev) =>
      prev.filter((f) => {
        if (f.fileId === targetFileId) {
          if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
          return false;
        }
        return true;
      })
    );
    setReplaceTargetId(null);
    await handleSelectFiles([newFile]);
  };

  const handleRemoveFile = async (fileId: string) => {
    const ok = await deleteFileFromBackend(fileId, sessionToken);
    if (!ok) {
      setModal({
        type: 'INPUT_ERROR',
        title: '파일 제거에 실패했습니다',
        description: '서버에서 자료를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }

    setFiles((prev) =>
      prev.filter((f) => {
        if (f.fileId === fileId) {
          if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
          createdTimestamps.current.delete(fileId);
          return false;
        }
        return true;
      })
    );
  };

  const runInspectionForFile = async (item: InspectionFileItem) => {
    setFiles((prev) =>
      prev.map((f) =>
        f.fileId === item.fileId
          ? { ...f, status: '검사 중', errorType: undefined, errorMessage: undefined }
          : f
      )
    );

    try {
      const result = await requestFileInspection(item, sessionToken);
      setFiles((prev) =>
        prev.map((f) =>
          f.fileId === item.fileId
            ? {
                ...f,
                status: '완료',
                result,
              }
            : f
        )
      );
    } catch {
      setFiles((prev) =>
        prev.map((f) =>
          f.fileId === item.fileId
            ? {
                ...f,
                status: '실패',
                errorType: 'ANALYSIS_ERROR',
                errorMessage: '분석 중 연결이 끊겨 검사를 마치지 못했습니다. 다른 파일의 검사에는 영향이 없습니다.',
              }
            : f
        )
      );
    }
  };

  const handleStartInspection = () => {
    const targets = files.filter((f) => f.status === '완료' || f.status === '대기');
    if (targets.length === 0) return;

    setFiles((prev) =>
      prev.map((f) =>
        f.status === '완료' || f.status === '대기' ? { ...f, status: '대기' } : f
      )
    );
    navigate('/progress');

    targets.forEach((item, index) => {
      setTimeout(() => {
        void runInspectionForFile(item);
      }, index * 350);
    });
  };

  const handleRetryInspection = (fileId: string) => {
    const target = files.find((f) => f.fileId === fileId);
    if (!target) return;
    if (target.errorType === 'ENCRYPTED_PDF') {
      navigate('/upload');
      setReplaceTargetId(fileId);
      replaceInputRef.current?.click();
      return;
    }
    void runInspectionForFile(target);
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
                onStartInspection={handleStartInspection}
                replaceInputRef={replaceInputRef}
                replaceTargetId={replaceTargetId}
                variant={
                  modal?.type === 'NETWORK_ERROR'
                    ? 'upload-failure'
                    : modal
                    ? 'input-error'
                    : 'default'
                }
              />
            }
          />
          <Route
            path="/progress"
            element={
              <ProgressPage
                files={files}
                onRetryInspection={handleRetryInspection}
                onRefreshStatus={() => setFiles((prev) => [...prev])}
                onGoToResults={() => navigate('/results')}
              />
            }
          />
          <Route path="/results" element={<ResultListPage />} />
          <Route path="/results/:fileId" element={<ResultDetailPage />} />
          <Route path="/access-denied" element={<AccessDeniedPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="*" element={<Navigate to="/upload" replace />} />
        </Route>
      </Routes>
      <ErrorModal
        modal={modal}
        onClose={() => setModal(null)}
        onPrimaryAction={handleModalPrimaryAction}
      />
    </>
  );
}

export default App;
