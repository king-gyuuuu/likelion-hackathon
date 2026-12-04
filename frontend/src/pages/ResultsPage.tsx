import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, Info, Trash2, RefreshCw } from 'lucide-react';
import { InspectionFileItem } from '../types/inspection';
import { SuspiciousOverlay } from '../components/SuspiciousOverlay';

interface ResultsPageProps {
  files: InspectionFileItem[];
  selectedFileId: string | null;
  onSelectFile: (fileId: string) => void;
  onRemoveFile: (fileId: string) => void;
  onRetryInspection: (fileId: string) => void;
  onGoToUpload: () => void;
}

export const ResultsPage: React.FC<ResultsPageProps> = ({
  files,
  selectedFileId,
  onSelectFile,
  onRemoveFile,
  onRetryInspection,
  onGoToUpload,
}) => {
  const [selectedPage, setSelectedPage] = useState<number>(1);

  const selectedFile =
    files.find((f) => f.fileId === selectedFileId) ||
    files.find((f) => f.status === '완료') ||
    files[0] ||
    null;

  useEffect(() => {
    if (selectedFile?.result?.suspiciousRegions?.length) {
      setSelectedPage(selectedFile.result.suspiciousRegions[0].page);
    } else {
      setSelectedPage(1);
    }
  }, [selectedFile?.fileId]);

  if (files.length === 0) {
    return (
      <div className="page-container">
        <div className="page-header">
          <h1>결과 목록</h1>
          <p className="page-subtitle">완료된 파일의 위조 의심 여부, 신뢰도 점수 및 근거를 확인합니다.</p>
        </div>
        <div className="empty-box">
          <p>표시할 검사 결과가 없습니다.</p>
          <button type="button" className="btn-primary-small" onClick={onGoToUpload}>
            파일 업로드로 이동
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>결과 목록</h1>
        <p className="page-subtitle">
          파일을 선택하면 위조 가능성 판별 결과, 신뢰도 점수, 자연어 설명 및 의심 영역을 확인할 수 있습니다.
        </p>
      </div>

      <div className="results-split">
        <div className="results-list-panel">
          <div className="panel-heading">검사 파일 목록 ({files.length}건)</div>
          <div className="file-list-box">
            {files.map((item) => {
              const isSelected = selectedFile?.fileId === item.fileId;
              const isCompleted = item.status === '완료' && item.result;
              const isSuspect = item.result?.verdict === '위조 의심';

              return (
                <div
                  key={item.fileId}
                  className={`result-list-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => onSelectFile(item.fileId)}
                >
                  <div className="result-item-top">
                    <span className="file-name">{item.fileName}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      title="검사 자료 목록에서 제거"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveFile(item.fileId);
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  <div className="result-item-bottom">
                    {isCompleted ? (
                      <>
                        <span className={`verdict-pill ${isSuspect ? 'pill-suspect' : 'pill-safe'}`}>
                          {item.result!.verdict}
                        </span>
                        <span className="score-text">신뢰도 {item.result!.confidenceScore}점</span>
                      </>
                    ) : (
                      <span
                        className={`status-badge ${
                          item.status === '실패' ? 'badge-fail' : 'badge-progress'
                        }`}
                      >
                        {item.status}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="results-detail-panel">
          {!selectedFile ? (
            <div className="empty-box">좌측 목록에서 파일을 선택해 주세요.</div>
          ) : selectedFile.status === '실패' ? (
            <div className="detail-card">
              <h3>{selectedFile.fileName}</h3>
              <p className="modal-desc">
                {selectedFile.errorMessage || '해당 파일의 분석이 실패하여 판별 결과를 불러올 수 없습니다.'}
              </p>
              <button
                type="button"
                className="btn-primary-small"
                onClick={() => onRetryInspection(selectedFile.fileId)}
              >
                <RefreshCw size={14} /> 다시 조회 및 재검사
              </button>
            </div>
          ) : selectedFile.status !== '완료' || !selectedFile.result ? (
            <div className="detail-card">
              <h3>{selectedFile.fileName}</h3>
              <p className="modal-desc">현재 검사가 진행 중입니다. 완료 후 상세 결과가 표시됩니다.</p>
            </div>
          ) : (
            <div className="detail-card">
              <div className="legal-notice-box">
                <Info size={16} />
                <span>
                  본 판별 결과는 담당자의 추가 검토를 돕기 위한 참고 정보이며, 최종적인 법적 진위 판정이나 채용 합격 여부를 결정하지 않습니다. 발급기관의 문서확인번호 등을 통해 추가 확인이 필요할 수 있습니다.
                </span>
              </div>

              <div className="verdict-header-box">
                <div className="verdict-title-group">
                  {selectedFile.result.verdict === '위조 의심' ? (
                    <ShieldAlert size={26} color="#b91c1c" />
                  ) : (
                    <ShieldCheck size={26} color="#15803d" />
                  )}
                  <div>
                    <div className="verdict-label">판별 결과</div>
                    <div
                      className={`verdict-main-text ${
                        selectedFile.result.verdict === '위조 의심' ? 'text-danger' : 'text-safe'
                      }`}
                    >
                      {selectedFile.result.verdict}
                    </div>
                  </div>
                </div>

                <div className="confidence-box">
                  <div className="confidence-label">신뢰도 점수</div>
                  <div className="confidence-value">{selectedFile.result.confidenceScore} / 100</div>
                </div>
              </div>

              <div className="detail-section">
                <h4>판별 근거 설명</h4>
                <ul className="explanation-list">
                  {selectedFile.result.explanations.map((exp, idx) => (
                    <li key={idx}>{exp}</li>
                  ))}
                </ul>
              </div>

              <div className="detail-section">
                <h4>의심 영역 미리보기</h4>
                {selectedFile.result.suspiciousRegions.length === 0 && (
                  <p className="no-region-note">
                    특정 위치 좌표로 강조된 의심 영역 데이터가 없습니다. 위 판별 설명을 참고해 주세요.
                  </p>
                )}
                <SuspiciousOverlay
                  file={selectedFile}
                  selectedPage={selectedPage}
                  onChangePage={setSelectedPage}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
