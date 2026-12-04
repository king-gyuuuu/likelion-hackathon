import { STATUS_LABEL } from '../format';
import type { FileStatus } from '../types/api';

/** 파일 처리 상태 (대기·검사 중·완료·실패). 점 + 글자 */
export function StatusBadge({ status }: { status: FileStatus }) {
  return (
    <span className={`status status-${status}`}>
      <i aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}
