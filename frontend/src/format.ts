import type {
  CheckOutcome,
  EvidenceSource,
  FileKind,
  FileStatus,
  InspectionStage,
  RiskLevel,
  Severity,
  Verdict,
} from './types/api';

export const STATUS_LABEL: Record<FileStatus, string> = {
  queued: '대기',
  analyzing: '검사 중',
  completed: '완료',
  failed: '실패',
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  suspected: '위조 의심',
  low_risk: '위조 가능성 낮음',
};

export const RISK_LABEL: Record<RiskLevel, string> = {
  low: '낮음',
  suspicious: '위조 의심',
  high: '강한 위조 의심',
};

export const KIND_LABEL: Record<FileKind, string> = {
  image: '이미지',
  pdf: 'PDF',
  document: '문서',
};

export const SOURCE_LABEL: Record<EvidenceSource, string> = {
  metadata: '생성·수정 기록',
  structure: '파일 구조',
  font: '글꼴',
  ela: '픽셀 분석',
  exif: '사진 정보',
  ai_vision: 'AI 판독',
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  high: '높음',
  medium: '보통',
  low: '낮음',
  info: '참고',
};

/** 백엔드 analysis/index.ts 와 같은 점수표: 근거 하나가 위험 점수에 더하는 값 */
export const SEVERITY_POINTS: Record<Severity, number> = { info: 0, low: 10, medium: 25, high: 45 };
/** 위험 점수 구간 (백엔드 riskLevelOf 와 같음) */
export const RISK_THRESHOLD = { suspicious: 40, high: 70 } as const;

export const STAGE_LABEL: Record<InspectionStage, string> = {
  editing: '2차 · 편집 프로그램 흔적',
  ai: '3차 · AI 생성 표시',
};

export const OUTCOME_LABEL: Record<CheckOutcome, string> = {
  mismatch: '불일치 · 소명 요청',
  review: '확인 필요',
  match: '일치',
  skipped: '확인 못함',
};

export const isInProgress = (s: FileStatus) => s === 'queued' || s === 'analyzing';

export function riskLevelOf(score: number): RiskLevel {
  if (score >= RISK_THRESHOLD.high) return 'high';
  if (score >= RISK_THRESHOLD.suspicious) return 'suspicious';
  return 'low';
}

/** 2025.07.10 형식 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}

/** 남은 시간 "23시간 12분" */
export function formatRemaining(untilIso: string): string {
  const ms = new Date(untilIso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return '곧 삭제';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}시간 ${m}분` : `${m}분`;
}
