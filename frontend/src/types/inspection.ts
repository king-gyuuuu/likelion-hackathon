// 업로드·검사 진행 화면(front1)에서 쓰는 화면용 타입.
// 서버와 주고받는 타입은 types/api.ts (shared/api-types.ts) 를 쓴다.

export type FileCategory = 'PDF' | '이미지' | '문서';

/** 업로드 화면: 업로드 중 · 완료(서버 접수) · 실패 / 검사 진행 화면: 대기 · 검사 중 · 완료 · 실패 */
export type FileProcessStatus = '업로드 중' | '대기' | '검사 중' | '완료' | '실패';

export type UploadErrorType =
  | 'UNSUPPORTED_FORMAT'
  | 'EMPTY_FILE'
  | 'ENCRYPTED_PDF'
  | 'NETWORK_ERROR'
  | 'SERVER_REJECTED'
  | 'ANALYSIS_ERROR';

export interface InspectionFileItem {
  /** 업로드 전에는 화면에서 만든 임시 id, 업로드 후에는 서버 fileId */
  fileId: string;
  /** 서버에 접수되면 true. 삭제할 때 서버에 요청할지 정한다. */
  uploaded?: boolean;
  fileName: string;
  category: FileCategory;
  sizeBytes: number;
  uploadedAt: string;
  status: FileProcessStatus;
  errorType?: UploadErrorType;
  errorMessage?: string;
  /** 실패했을 때 다시 보내기 위해 원본을 들고 있는다 */
  rawFile?: File;
  /** 검사 진행 화면: 완료된 파일의 위험 점수 */
  riskScore?: number;
  riskLevel?: import('./api').RiskLevel;
}

export interface ActiveModalInfo {
  type: 'ENCRYPTED_PDF' | 'NETWORK_ERROR' | 'INPUT_ERROR' | 'ACCESS_DENIED';
  title: string;
  description: string;
  targetFileId?: string;
  targetFileName?: string;
}
