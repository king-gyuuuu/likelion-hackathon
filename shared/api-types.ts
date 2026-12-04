/**
 * 프론트엔드·백엔드 공통 API 계약 (REQ-005)
 * 두 쪽 모두 이 파일의 타입을 그대로 사용한다. 필드를 바꾸면 docs/api.md 도 같이 고친다.
 */

/** 모든 파일 요청에 붙이는 세션 헤더 이름 */
export const SESSION_HEADER = "X-Session-Token";

export const UPLOAD_LIMITS = {
  /** 한 번에 올릴 수 있는 파일 수 */
  maxFiles: 5,
  /** 파일당 최대 크기 (바이트) */
  maxFileSize: 20 * 1024 * 1024,
  /** 업로드 후 자동 삭제까지 걸리는 시간 (밀리초) */
  retentionMs: 24 * 60 * 60 * 1000,
  /** 허용 형식 */
  acceptedMimeTypes: [
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
} as const;

export type FileKind = "image" | "pdf" | "document";

/** 대기 → 검사 중 → 완료 | 실패 */
export type FileStatus = "queued" | "analyzing" | "completed" | "failed";

/** 이진 판별 결과: 위조 의심 | 위조 가능성 낮음 */
export type Verdict = "suspected" | "low_risk";

export type ErrorCode =
  | "SESSION_REQUIRED"
  | "NO_FILES"
  | "INVALID_FIELD"
  | "TOO_MANY_FILES"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_TYPE"
  | "EMPTY_FILE"
  | "ENCRYPTED_PDF"
  | "UNREADABLE_FILE"
  | "DUPLICATE_FILE"
  | "STORAGE_FAILED"
  | "NOT_FOUND"
  | "NOT_READY"
  | "NOT_RETRYABLE"
  | "ANALYSIS_FAILED"
  | "ANALYSIS_TIMEOUT"
  | "DELETE_FAILED"
  | "INTERNAL";

export interface ApiError {
  code: ErrorCode;
  /** 사용자에게 그대로 보여 줄 수 있는 한국어 안내 */
  message: string;
}

export interface ErrorResponse {
  error: ApiError;
}

/** 근거가 어디서 나왔는지. 화면에서 태그로 보여 준다. */
export type EvidenceSource =
  | "metadata" // 파일 생성·수정 정보
  | "structure" // PDF·문서 내부 구조 (수정 이력 등)
  | "font" // 글꼴 분석
  | "ela" // 이미지 압축 흔적 분석 (보조 지표)
  | "exif"; // 사진 촬영·편집 정보

export type Severity = "info" | "low" | "medium" | "high";

export interface Finding {
  code: string;
  message: string;
  severity: Severity;
  source: EvidenceSource;
}

/**
 * 의심 영역. 좌표는 미리보기 크기와 무관한 0~1 비율이고 왼쪽 위가 원점이다.
 * 화면에서는 x * 미리보기너비, y * 미리보기높이 로 바꿔 그린다.
 */
export interface SuspiciousRegion {
  /** 1부터 시작. 이미지는 항상 1 */
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  reason: string;
}

export interface AnalysisResult {
  verdict: Verdict;
  /** 0~100. 표시된 판별 결과에 대한 분석기의 확신 정도 */
  confidence: number;
  /** 항상 1개 이상 */
  explanations: Finding[];
  regions: SuspiciousRegion[];
  /** 모의 결과면 true. 화면에 "모의 결과" 표시 필요 */
  isMock: boolean;
  analyzedAt: string;
  /** 결과 화면에 항상 보여 줄 안내 문구 */
  notice: string;
}

export interface FileItem {
  fileId: string;
  originalName: string;
  kind: FileKind;
  mimeType: string;
  size: number;
  uploadedAt: string;
  /** 이 시각이 지나면 자동 삭제된다 */
  expiresAt: string;
  status: FileStatus;
  /** status 가 completed 일 때만 있다 */
  summary: { verdict: Verdict; confidence: number } | null;
  /** status 가 failed 일 때만 있다 */
  error: ApiError | null;
}

export interface RejectedFile {
  originalName: string;
  error: ApiError;
}

/** POST /api/sessions */
export interface SessionResponse {
  sessionToken: string;
  expiresAt: string;
}

/** POST /api/files */
export interface UploadResponse {
  files: FileItem[];
  rejected: RejectedFile[];
}

/** GET /api/files */
export interface FileListResponse {
  files: FileItem[];
}

/** GET /api/files/:fileId */
export interface FileDetailResponse {
  file: FileItem;
  result: AnalysisResult | null;
}

/** GET /api/files/:fileId/result */
export interface ResultResponse {
  fileId: string;
  result: AnalysisResult;
}
