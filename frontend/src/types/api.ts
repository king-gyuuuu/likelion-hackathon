// 프론트엔드·백엔드 공통 계약 (REQ-005)
// 백엔드도 이 파일과 같은 필드 이름과 자료형을 사용한다. 바뀌면 양쪽을 함께 고친다.

/** 파일별 검사 상태: 대기 · 검사 중 · 완료 · 실패 */
export type FileStatus = 'pending' | 'processing' | 'completed' | 'failed';

/** 이진 판별 결과: 위조 의심 · 위조 가능성 낮음 */
export type Verdict = 'suspected_forgery' | 'likely_authentic';

/** 파일 형식 분류 */
export type FileKind = 'image' | 'pdf' | 'document';

/** 검사 목록의 한 항목 (FEAT-007) */
export interface InspectionFile {
  fileId: string;
  fileName: string;
  fileKind: FileKind;
  /** 바이트 단위 */
  fileSize: number;
  /** ISO 8601 */
  uploadedAt: string;
  status: FileStatus;
  /** status === 'completed'일 때만 존재 */
  verdict?: Verdict;
  /** 0~100, status === 'completed'일 때만 존재 */
  confidence?: number;
  /** status === 'failed'일 때 사용자 안내 문구 */
  failureReason?: string;
}

/** 미리보기 한 페이지. 이미지는 page 1 하나만 갖는다. */
export interface PreviewPage {
  page: number;
  url: string;
  /** 원본 기준 픽셀 크기. 의심 영역 좌표의 기준이 된다. */
  width: number;
  height: number;
}

/** 의심 영역. 좌표는 해당 페이지 원본 크기 기준 픽셀 값이다. (SPEC-003) */
export interface SuspiciousRegion {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
}

/** 파일 하나의 상세 결과 (FEAT-004, FEAT-005) */
export interface InspectionResult extends InspectionFile {
  /** 판별 설명 한 개 이상 */
  explanations: string[];
  /** 의심 영역이 없으면 빈 배열 */
  regions: SuspiciousRegion[];
  /** 미리보기를 만들 수 없으면 빈 배열 */
  previewPages: PreviewPage[];
  /** 실제 분석 대신 모의 결과이면 true (FEAT-003) */
  isMock?: boolean;
}

/** POST /api/files (multipart, 필드 이름 files) 응답 — front1이 sessionToken을 저장한다 */
export interface UploadResponse {
  sessionToken: string;
  files: InspectionFile[];
}

/** GET /api/files 응답 */
export interface ListFilesResponse {
  files: InspectionFile[];
}

/** 모든 오류 응답의 공통 형식 */
export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}

export type ApiErrorCode =
  | 'NOT_FOUND' // 결과가 없거나 현재 검사 흐름에 속하지 않음 (FEAT-011: 존재 여부를 숨긴다)
  | 'SESSION_MISSING' // 검사 세션 토큰 없음/만료
  | 'NOT_COMPLETED' // 아직 완료되지 않은 파일의 결과 요청
  | 'INTERNAL'; // 그 외 서버 오류
