import type { ApiErrorCode } from '../types/api';

/** API 호출 실패. code가 없으면 서버에 연결하지 못한 경우다. */
export class ApiError extends Error {
  readonly code: ApiErrorCode | 'NETWORK';
  readonly status: number;

  constructor(code: ApiErrorCode | 'NETWORK', message: string, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }

  /** 접근 차단 안내 화면으로 보내야 하는 오류인지 */
  get isAccessDenied(): boolean {
    return this.code === 'NOT_FOUND' || this.code === 'SESSION_MISSING';
  }
}
