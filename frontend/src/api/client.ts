import type { ApiErrorBody, InspectionFile, InspectionResult, ListFilesResponse } from '../types/api';
import { getSessionToken } from '../session';
import { ApiError } from './errors';
import * as mock from './mock';

/**
 * 백엔드 주소. 비어 있으면 같은 출처의 /api로 요청한다 (개발 서버는 vite.config.ts 프록시로 넘김).
 * 배포(Vercel)에서는 VITE_API_URL=https://백엔드주소 로 지정한다.
 */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

/**
 * 가짜 데이터 사용 여부.
 * VITE_USE_MOCK을 지정하면 그 값을 따르고, 없으면 백엔드 주소가 없을 때만 가짜 데이터를 쓴다.
 */
const USE_MOCK = import.meta.env.VITE_USE_MOCK
  ? import.meta.env.VITE_USE_MOCK === 'true'
  : !API_BASE;
const SESSION_HEADER = 'X-Session-Token';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getSessionToken();
  if (!token) throw new ApiError('SESSION_MISSING', '검사 세션이 없습니다.');

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      ...init,
      headers: { ...init.headers, [SESSION_HEADER]: token },
    });
  } catch {
    throw new ApiError('NETWORK', '서버에 연결하지 못했습니다.');
  }

  if (!res.ok) {
    // 오류 본문이 약속한 형식이 아니어도(HTML 오류 페이지 등) 죽지 않게 한다.
    const body = (await res.json().catch(() => null)) as Partial<ApiErrorBody> | null;
    throw new ApiError(
      body?.error?.code ?? 'INTERNAL',
      body?.error?.message ?? '요청을 처리하지 못했습니다.',
      res.status,
    );
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** GET /api/files — 현재 검사 흐름의 파일 목록 (업로드 순) */
export async function listFiles(): Promise<InspectionFile[]> {
  if (USE_MOCK) return mock.listFiles();
  const data = await request<ListFilesResponse>('/files');
  return data.files;
}

/** GET /api/files/:fileId/result — 완료된 파일의 상세 결과 */
export async function getResult(fileId: string): Promise<InspectionResult> {
  if (USE_MOCK) return mock.getResult(fileId);
  return request<InspectionResult>(`/files/${encodeURIComponent(fileId)}/result`);
}

/** DELETE /api/files/:fileId — 원본·결과 즉시 삭제, 검사 중이면 중단 (FEAT-010) */
export async function deleteFile(fileId: string): Promise<void> {
  if (USE_MOCK) return mock.deleteFile(fileId);
  await request<void>(`/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
}

export { USE_MOCK };
