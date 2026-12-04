// 업로드 화면용 보조 함수. 실제 API 호출은 src/api/client.ts 에 있다.
import { FileCategory } from '../types/inspection';

/** 백엔드가 받는 형식과 같게 맞춘다: PDF, JPG, PNG, WEBP, Word(.docx) */
export const ACCEPT_ATTR = '.pdf,.jpg,.jpeg,.png,.webp,.docx';

export function detectFileCategory(file: File): FileCategory | null {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf' || file.type === 'application/pdf') return 'PDF';
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext) || ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return '이미지';
  }
  if (ext === 'docx') return '문서';
  return null;
}

export async function isPdfEncrypted(file: File): Promise<boolean> {
  if (detectFileCategory(file) !== 'PDF') return false;
  try {
    const slice = file.slice(0, Math.min(file.size, 65536));
    const buffer = await slice.arrayBuffer();
    const text = new TextDecoder('latin1').decode(buffer);
    return /\/Encrypt\b/.test(text);
  } catch {
    return false;
  }
}

export function formatKoreanDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}
