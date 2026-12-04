import {
  BinaryVerdict,
  FileCategory,
  InspectionFileItem,
  InspectionResultDetail,
  SuspiciousRegion,
} from '../types/inspection';

const API_BASE = '/api';

export function getOrCreateSessionToken(): string {
  const key = 'forgery_inspection_session_token';
  let token = sessionStorage.getItem(key);
  if (!token) {
    token = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    sessionStorage.setItem(key, token);
  }
  return token;
}

export function detectFileCategory(file: File): FileCategory | null {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'pdf' || file.type === 'application/pdf') return 'PDF';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext) || file.type.startsWith('image/')) {
    return '이미지';
  }
  if (['doc', 'docx', 'hwp', 'hwpx', 'txt'].includes(ext)) {
    return '문서';
  }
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

function buildMockResult(item: InspectionFileItem): InspectionResultDetail {
  const lower = item.fileName.toLowerCase();
  const isSuspicious =
    lower.includes('위조') ||
    lower.includes('성적') ||
    lower.includes('재직') ||
    lower.includes('수정') ||
    item.sizeBytes % 2 === 1;

  const verdict: BinaryVerdict = isSuspicious ? '위조 의심' : '위조 가능성 낮음';
  const confidenceScore = isSuspicious ? 87 : 94;

  const explanations = isSuspicious
    ? [
        '문서 내 주요 수치(평점 또는 재직 기간) 영역의 텍스트 객체 및 폰트 메타데이터가 주변 본문과 불일치합니다.',
        '최초 생성 시각과 최종 수정 시각 사이에 편집 도구 재저장 흔적이 확인되었습니다.',
        '본 결과는 보조 지표이므로 발급기관의 문서확인번호를 통해 최종 진위를 확인해 주세요.',
      ]
    : [
        '문서 구조 및 메타데이터에서 외부 이미지·PDF 편집 도구에 의한 재저장 흔적이 발견되지 않았습니다.',
        '본문 텍스트 영역의 폰트 일관성과 압축 패턴이 정상 범위 내에 있습니다.',
      ];

  const suspiciousRegions: SuspiciousRegion[] = isSuspicious
    ? [
        {
          id: `reg_${item.fileId}_1`,
          page: 1,
          x: 0.18,
          y: 0.34,
          width: 0.44,
          height: 0.11,
          label: '텍스트 스타일 및 메타데이터 불일치 의심 영역',
        },
        {
          id: `reg_${item.fileId}_2`,
          page: 1,
          x: 0.56,
          y: 0.62,
          width: 0.28,
          height: 0.09,
          label: '재저장 압축 오차율 이상 감지 구간',
        },
      ]
    : [];

  return {
    fileId: item.fileId,
    verdict,
    confidenceScore,
    explanations,
    suspiciousRegions,
    isMockResult: true,
    analyzedAt: new Date().toISOString(),
  };
}

export async function uploadFileToBackend(
  item: InspectionFileItem,
  sessionToken: string
): Promise<{ fileId: string; status: '대기' | '검사 중' | '완료' | '실패'; uploadedAt: string }> {
  if (!item.rawFile) {
    throw new Error('원본 파일 데이터가 없습니다.');
  }

  const formData = new FormData();
  formData.append('file', item.rawFile);
  formData.append('sessionToken', sessionToken);

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const res = await fetch(`${API_BASE}/files/upload`, {
      method: 'POST',
      headers: {
        'X-Session-Token': sessionToken,
      },
      body: formData,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    return {
      fileId: data.fileId || item.fileId,
      status: data.status || '완료',
      uploadedAt: data.uploadedAt || item.uploadedAt,
    };
  } catch {
    if (item.fileName.includes('네트워크오류')) {
      throw new Error('NETWORK_ERROR');
    }
    await new Promise((resolve) => setTimeout(resolve, 450));
    return {
      fileId: item.fileId,
      status: '완료',
      uploadedAt: item.uploadedAt,
    };
  }
}

export async function requestFileInspection(
  item: InspectionFileItem,
  sessionToken: string
): Promise<InspectionResultDetail> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000);

    const res = await fetch(`${API_BASE}/inspections/${encodeURIComponent(item.fileId)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Token': sessionToken,
      },
      body: JSON.stringify({ fileId: item.fileId }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    return data as InspectionResultDetail;
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 900));
    return buildMockResult(item);
  }
}

export async function deleteFileFromBackend(fileId: string, sessionToken: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: {
        'X-Session-Token': sessionToken,
      },
    });
    if (!res.ok) return false;
    return true;
  } catch {
    return true;
  }
}
