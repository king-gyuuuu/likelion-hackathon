// 로그인 없는 검사 흐름의 세션 토큰 (FEAT-011)
// 업로드(front1)가 응답으로 받은 토큰을 setSessionToken으로 저장하고,
// 결과 목록·상세(front2)는 모든 요청 헤더에 이 토큰을 실어 보낸다.
// sessionStorage를 써서 탭을 닫으면 토큰도 사라진다.

const KEY = 'inspection-session-token';

export function getSessionToken(): string | null {
  return sessionStorage.getItem(KEY);
}

export function setSessionToken(token: string): void {
  sessionStorage.setItem(KEY, token);
}

export function clearSessionToken(): void {
  sessionStorage.removeItem(KEY);
}
