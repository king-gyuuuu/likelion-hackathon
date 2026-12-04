// 로그인 없는 검사 흐름의 세션 토큰과 현재 지원자 묶음 (FEAT-011)
// 토큰은 서버가 POST /api/sessions 로 발급한 값만 쓴다. sessionStorage라 탭을 닫으면 사라진다.

const TOKEN_KEY = 'inspection-session-token';
const BATCH_KEY = 'inspection-batch-id';

export function getSessionToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setSessionToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

/** 현재 업로드가 들어가는 지원자 묶음. 첫 업로드 응답으로 정해진다. */
export function getBatchId(): string | null {
  return sessionStorage.getItem(BATCH_KEY);
}

export function setBatchId(batchId: string): void {
  sessionStorage.setItem(BATCH_KEY, batchId);
}

/** 세션이 만료됐을 때 토큰과 묶음을 함께 버린다. */
export function clearSession(): void {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(BATCH_KEY);
}
