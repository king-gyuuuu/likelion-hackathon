import type { CheckOutcome, EvidenceSource, FileKind, FileStatus, Severity, Verdict } from './types/api';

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

export const OUTCOME_LABEL: Record<CheckOutcome, string> = {
  mismatch: '불일치 · 소명 요청',
  review: '확인 필요',
  match: '일치',
  skipped: '확인 못함',
};

export const isInProgress = (s: FileStatus) => s === 'queued' || s === 'analyzing';

/** 2025.07.10 형식 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}

export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1000))} KB`;
}
