// 백엔드 API 호출 (계약: docs/api.md, 타입: shared/api-types.ts)
import type {
  BatchDetailResponse,
  BatchListResponse,
  BatchSummary,
  ErrorResponse,
  FileDetailResponse,
  FileItem,
  FileListResponse,
  SessionResponse,
  UploadResponse,
} from '../types/api';
import { clearSession, getBatchId, getSessionToken, setBatchId, setSessionToken } from '../session';
import { ApiError } from './errors';
import * as mock from './mock';

/**
 * 백엔드 주소. 비어 있으면 같은 출처의 /api로 요청한다 (개발 서버는 vite.config.ts 프록시로 넘김).
 * 배포(Vercel)에서는 VITE_API_URL=https://백엔드주소 로 지정한다.
 */
const API_BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');

/**
 * 가짜 데이터 사용 여부. VITE_USE_MOCK을 지정하면 그 값을 따르고,
 * 없으면 개발 서버에서는 실제 백엔드(프록시), 배포에서는 VITE_API_URL 유무로 정한다.
 */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK
  ? import.meta.env.VITE_USE_MOCK === 'true'
  : !import.meta.env.DEV && !API_BASE;

const SESSION_HEADER = 'X-Session-Token';

async function send(path: string, init: RequestInit = {}, withSession = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (withSession) {
    const token = getSessionToken();
    if (!token) throw new ApiError('SESSION_REQUIRED', '검사 세션이 없습니다. 파일을 다시 올려 주세요.', 401);
    headers.set(SESSION_HEADER, token);
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError('NETWORK', '서버에 연결하지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.');
  }
  return res;
}

async function toError(res: Response): Promise<ApiError> {
  // 오류 본문이 약속한 형식이 아니어도(HTML 오류 페이지 등) 죽지 않게 한다.
  const body = (await res.json().catch(() => null)) as Partial<ErrorResponse> | null;
  return new ApiError(
    body?.error?.code ?? 'INTERNAL',
    body?.error?.message ?? '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    res.status,
  );
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await send(path, init);
  if (!res.ok) throw await toError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/* ───────── 세션 ───────── */

/** POST /api/sessions — 새 세션을 발급받아 저장한다. 이전 묶음은 버린다. */
export async function createSession(): Promise<string> {
  clearSession();
  if (USE_MOCK) {
    const { sessionToken } = await mock.createSession();
    setSessionToken(sessionToken);
    return sessionToken;
  }
  const res = await send('/sessions', { method: 'POST' }, false);
  if (!res.ok) throw await toError(res);
  const { sessionToken } = (await res.json()) as SessionResponse;
  setSessionToken(sessionToken);
  return sessionToken;
}

/** 세션이 없으면 만든다. */
export async function ensureSession(): Promise<void> {
  if (!getSessionToken()) await createSession();
}

/* ───────── 업로드 ───────── */

async function postFiles(files: File[]): Promise<UploadResponse> {
  const batchId = getBatchId();
  if (USE_MOCK) return mock.uploadFiles(getSessionToken(), files, batchId);
  const form = new FormData();
  for (const f of files) form.append('files', f);
  if (batchId) form.append('batchId', batchId);
  const res = await send('/files', { method: 'POST', body: form });
  // 422: 전부 거부됨 — 본문에 rejected가 있으므로 정상 응답처럼 다룬다.
  if (res.ok || res.status === 422) return (await res.json()) as UploadResponse;
  throw await toError(res);
}

/**
 * POST /api/files — 현재 지원자 묶음에 파일을 올린다. 업로드되면 서버가 바로 검사를 시작한다.
 * 세션이 만료됐으면 새 세션을 만들어 한 번 더 시도한다.
 */
export async function uploadFiles(files: File[]): Promise<UploadResponse> {
  await ensureSession();
  let data: UploadResponse;
  try {
    data = await postFiles(files);
  } catch (e) {
    const sessionLost =
      e instanceof ApiError && (e.code === 'SESSION_REQUIRED' || (e.code === 'NOT_FOUND' && !!getBatchId()));
    if (!sessionLost) throw e;
    await createSession();
    data = await postFiles(files);
  }
  if (data.batchId) setBatchId(data.batchId);
  return data;
}

/* ───────── 상태·결과 ───────── */

/** GET /api/files — 현재 세션 파일 (업로드 순) */
export async function listFiles(): Promise<FileItem[]> {
  if (USE_MOCK) return mock.listFiles(getSessionToken());
  return (await request<FileListResponse>('/files')).files;
}

/** GET /api/files/:fileId — 파일 정보와 2차 판별 결과 */
export async function getFileDetail(fileId: string): Promise<FileDetailResponse> {
  if (USE_MOCK) return mock.getFileDetail(getSessionToken(), fileId);
  return request<FileDetailResponse>(`/files/${encodeURIComponent(fileId)}`);
}

/** GET /api/files/:fileId/content — 미리보기용 원본 (헤더가 필요해 Blob으로 받는다) */
export async function getFileContent(fileId: string): Promise<Blob> {
  if (USE_MOCK) return mock.getFileContent(getSessionToken(), fileId);
  const res = await send(`/files/${encodeURIComponent(fileId)}/content`);
  if (!res.ok) throw await toError(res);
  return res.blob();
}

/** POST /api/files/:fileId/reanalyze — 실패한 검사를 다시 돌린다 */
export async function reanalyzeFile(fileId: string): Promise<void> {
  if (USE_MOCK) return mock.reanalyzeFile(getSessionToken(), fileId);
  await request(`/files/${encodeURIComponent(fileId)}/reanalyze`, { method: 'POST' });
}

/** DELETE /api/files/:fileId — 원본·결과 즉시 삭제, 검사 중이면 중단 (FEAT-010) */
export async function deleteFile(fileId: string): Promise<void> {
  if (USE_MOCK) return mock.deleteFile(getSessionToken(), fileId);
  await request<void>(`/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
}

/* ───────── 1차 교차검증 (지원자 묶음) ───────── */

/** GET /api/batches */
export async function listBatches(): Promise<BatchSummary[]> {
  if (USE_MOCK) return mock.listBatches(getSessionToken());
  return (await request<BatchListResponse>('/batches')).batches;
}

/** GET /api/batches/:batchId */
export async function getBatch(batchId: string): Promise<BatchDetailResponse> {
  if (USE_MOCK) return mock.getBatch(getSessionToken(), batchId);
  return request<BatchDetailResponse>(`/batches/${encodeURIComponent(batchId)}`);
}
