import type { FileKind, FileStatus, Verdict } from './types/api';

export const STATUS_LABEL: Record<FileStatus, string> = {
  pending: '대기',
  processing: '검사 중',
  completed: '완료',
  failed: '실패',
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  suspected_forgery: '위조 의심',
  likely_authentic: '위조 가능성 낮음',
};

export const KIND_LABEL: Record<FileKind, string> = {
  image: '이미지',
  pdf: 'PDF',
  document: '문서',
};

/** 2025.07.10 형식 */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
}
