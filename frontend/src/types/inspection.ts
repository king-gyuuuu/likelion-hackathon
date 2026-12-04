export type FileCategory = 'PDF' | '이미지' | '문서';

export type FileProcessStatus = '대기' | '검사 중' | '완료' | '실패';

export type BinaryVerdict = '위조 의심' | '위조 가능성 낮음';

export type NavTab = 'upload' | 'progress' | 'results' | 'docs';

export interface SuspiciousRegion {
  id: string;
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
}

export interface InspectionResultDetail {
  fileId: string;
  verdict: BinaryVerdict;
  confidenceScore: number;
  explanations: string[];
  suspiciousRegions: SuspiciousRegion[];
  isMockResult?: boolean;
  analyzedAt: string;
}

export interface InspectionFileItem {
  fileId: string;
  sessionToken: string;
  fileName: string;
  category: FileCategory;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  status: FileProcessStatus;
  errorType?: 'UNSUPPORTED_FORMAT' | 'EMPTY_FILE' | 'ENCRYPTED_PDF' | 'NETWORK_ERROR' | 'ANALYSIS_TIMEOUT' | 'ANALYSIS_ERROR';
  errorMessage?: string;
  previewUrl?: string;
  rawFile?: File;
  result?: InspectionResultDetail;
}

export interface UploadResponseItem {
  fileId: string;
  fileName: string;
  status: FileProcessStatus;
  uploadedAt: string;
}

export interface ApiErrorResponse {
  code: string;
  message: string;
  retryable: boolean;
}

export interface ActiveModalInfo {
  type: 'ENCRYPTED_PDF' | 'NETWORK_ERROR' | 'INPUT_ERROR' | 'ACCESS_DENIED';
  title: string;
  description: string;
  targetFileId?: string;
  targetFileName?: string;
}
