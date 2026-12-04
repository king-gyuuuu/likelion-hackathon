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
  | "EXTRACTION_FAILED"
  | "EXTRACTION_TIMEOUT"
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
  | "ela" // 픽셀 분석: 압축 흔적(보조 지표), 직인 복제, 덧붙인 검정 글자
  | "exif" // 사진 촬영·편집 정보
  | "ai_vision"; // 3차: AI(Gemini)가 서류 이미지를 보고 판독. 틀릴 수 있어 사람 확인 필요

export type Severity = "info" | "low" | "medium" | "high";

/**
 * 파일 한 장을 검사하는 단계
 * editing: 2차, 포토샵 등 편집 프로그램으로 고친 흔적
 * ai: 3차, AI로 만들거나 고친 흔적
 * (1차는 서류끼리 대조하는 교차검증이라 /api/batches 에 있다)
 */
export type InspectionStage = "editing" | "ai";

export interface Finding {
  code: string;
  message: string;
  severity: Severity;
  source: EvidenceSource;
  stage: InspectionStage;
}

/**
 * 위험도 구간. 화면 표시용
 * low: 0~39 (위조 가능성 낮음), suspicious: 40~69 (위조 의심), high: 70~100 (강한 위조 의심)
 */
export type RiskLevel = "low" | "suspicious" | "high";

export interface StageResult {
  verdict: Verdict;
  /** 0~100. 높을수록 위험. 찾은 근거의 점수 합 (40 이상이면 위조 의심) */
  riskScore: number;
  riskLevel: RiskLevel;
  /** @deprecated 표시된 판정에 대한 확신도라 헷갈린다. 화면에는 riskScore 를 쓰세요 */
  confidence: number;
  /** 항상 1개 이상 */
  explanations: Finding[];
  regions: SuspiciousRegion[];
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
  /** 2차·3차를 합친 종합 결과. 둘 중 하나라도 위조 의심이면 위조 의심 */
  verdict: Verdict;
  /** 0~100. 높을수록 위험. 2차·3차 중 더 위험한 쪽의 점수 */
  riskScore: number;
  riskLevel: RiskLevel;
  /** @deprecated 표시된 판정에 대한 확신도라 헷갈린다. 화면에는 riskScore 를 쓰세요 */
  confidence: number;
  /** 항상 1개 이상. 2차·3차 근거를 모두 담는다 (각 근거의 stage 로 구분) */
  explanations: Finding[];
  regions: SuspiciousRegion[];
  /** 단계별 결과. 화면에서 2차·3차를 나눠 보여 줄 때 쓴다 */
  stages: Record<InspectionStage, StageResult>;
  /** 모의 결과면 true. 화면에 "모의 결과" 표시 필요 */
  isMock: boolean;
  analyzedAt: string;
  /** 결과 화면에 항상 보여 줄 안내 문구 */
  notice: string;
}

export interface FileItem {
  fileId: string;
  /** 같은 지원자 서류 묶음. 교차검증은 묶음 단위로 한다 */
  batchId: string;
  originalName: string;
  kind: FileKind;
  mimeType: string;
  size: number;
  uploadedAt: string;
  /** 이 시각이 지나면 자동 삭제된다 */
  expiresAt: string;
  status: FileStatus;
  /** status 가 completed 일 때만 있다 */
  summary: {
    verdict: Verdict;
    /** 0~100. 높을수록 위험 */
    riskScore: number;
    riskLevel: RiskLevel;
    /** @deprecated 화면에는 riskScore 를 쓰세요 */
    confidence: number;
    /** 단계별 판별 (2차 editing, 3차 ai) */
    stages: Record<InspectionStage, Verdict>;
  } | null;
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
  /** 이번에 올린 파일이 들어간 묶음. 모두 거부되고 새 묶음이었으면 null */
  batchId: string | null;
  files: FileItem[];
  rejected: RejectedFile[];
}

/* ───────────── 교차검증 (1차) ───────────── */

export type DocType =
  | "resume" // 이력서
  | "graduation" // 졸업증명서
  | "transcript" // 성적증명서
  | "career" // 경력증명서
  | "license" // 자격증
  | "language" // 어학성적
  | "other";

/** 날짜는 "YYYY-MM-DD" 또는 일을 모르면 "YYYY-MM" */
export type DateText = string | null;

/** AI가 서류에서 읽어 낸 값. 서류에 적힌 그대로이며, 사람이 원본과 대조해야 한다 */
export interface ExtractedFields {
  docType: DocType;
  name: string | null;
  birthDate: DateText;
  documentNumber: string | null;
  issueDate: DateText;
  education: {
    school: string | null;
    major: string | null;
    admissionDate: DateText;
    graduationDate: DateText;
    status: string | null;
  }[];
  careers: {
    company: string | null;
    startDate: DateText;
    endDate: DateText;
    employmentType: "full_time" | "part_time" | "intern" | "contract" | "unknown";
  }[];
  licenses: { name: string | null; acquiredDate: DateText; number: string | null }[];
  languageTests: { testName: string | null; score: string | null; testDate: DateText }[];
  transcript: {
    gpa: number | null;
    gpaScale: number | null;
    totalCredits: number | null;
    courses: {
      year: number | null;
      term: string | null;
      name: string;
      credits: number | null;
      grade: string | null;
    }[];
  } | null;
}

export type ExtractionStatus = "unavailable" | "pending" | "running" | "completed" | "failed";

export interface ExtractedDocument {
  fileId: string;
  originalName: string;
  status: ExtractionStatus;
  fields: ExtractedFields | null;
  error: ApiError | null;
}

/**
 * match: 서류끼리 일치
 * mismatch: 서류끼리 값이 다름 → 지원자에게 소명 요청
 * review: 모순은 아니지만 사람이 확인할 것 (예: 재학 중 정규직 근무)
 * skipped: 비교할 서류가 부족해 확인하지 못함
 * 어느 경우도 "위조"라고 판정하지 않는다.
 */
export type CheckOutcome = "match" | "mismatch" | "review" | "skipped";

export interface CrossCheckItem {
  code: string;
  title: string;
  outcome: CheckOutcome;
  message: string;
  /** 비교에 쓴 값. 화면에서 표로 보여 준다 */
  evidence: { fileId: string; originalName: string; label: string; value: string }[];
  /** comparison: 서류끼리 대조, calculation: 코드로 다시 계산 */
  method: "comparison" | "calculation";
}

export interface CrossCheckResult {
  /** unavailable: 서류 읽기 기능 꺼짐(API 키 없음), waiting: 아직 읽는 중, completed: 완료 */
  status: "unavailable" | "waiting" | "completed";
  message: string | null;
  documents: ExtractedDocument[];
  checks: CrossCheckItem[];
  summary: Record<CheckOutcome, number>;
  notice: string;
}

export interface BatchSummary {
  batchId: string;
  label: string | null;
  createdAt: string;
  fileCount: number;
  /** 2차·3차 종합에서 위조 의심이 나온 파일 수 */
  suspectedCount: number;
  /** 2차(편집 프로그램)에서 위조 의심인 파일 수 */
  editingSuspectedCount: number;
  /** 3차(AI 생성·수정)에서 위조 의심인 파일 수 */
  aiSuspectedCount: number;
  crossCheckStatus: CrossCheckResult["status"];
  mismatchCount: number;
  reviewCount: number;
}

/** GET /api/batches */
export interface BatchListResponse {
  batches: BatchSummary[];
}

/** GET /api/batches/:batchId */
export interface BatchDetailResponse {
  batch: BatchSummary;
  files: FileItem[];
  crossCheck: CrossCheckResult;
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
