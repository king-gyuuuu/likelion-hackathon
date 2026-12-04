import type { FileStatus, Verdict } from '../types/api';
import { STATUS_LABEL, VERDICT_LABEL } from '../format';

export function StatusBadge({ status }: { status: FileStatus }) {
  return <span className={`badge badge-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return <span className={`badge badge-verdict-${verdict}`}>{VERDICT_LABEL[verdict]}</span>;
}
