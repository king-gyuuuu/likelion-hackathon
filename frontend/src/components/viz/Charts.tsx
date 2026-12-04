// 대시보드 차트 (SVG/HTML 직접 그림). 표 보기를 함께 제공한다.
import { useState, type ReactNode } from 'react';
import { RISK_LABEL, RISK_THRESHOLD } from '../../format';
import type { RiskLevel } from '../../types/api';
import { TableIcon } from '../Icons';
import { RiskIcon } from './Risk';
import { useTip } from './Tooltip';

/* ───────── 한 덩어리를 나눈 막대 (구성비) ───────── */
export interface Segment { key: string; label: string; value: number; tone: string }

export function SegmentedBar({ segments, total, ariaLabel }: { segments: Segment[]; total: number; ariaLabel: string }) {
  const tip = useTip();
  const parts = segments.filter((s) => s.value > 0);
  return (
    <div className="seg">
      <div className="seg-bar" role="img" aria-label={`${ariaLabel}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}`}>
        {total === 0 && <span className="seg-empty" />}
        {parts.map((s) => {
          const pct = (s.value / total) * 100;
          return (
            <span key={s.key} className={`seg-part tone-${s.tone}`} style={{ flexGrow: s.value }}
              {...tip(<><b>{s.label}</b> {s.value}개 · {Math.round(pct)}%</>)}>
              {pct >= 12 && <em>{s.value}</em>}
            </span>
          );
        })}
      </div>
      <ul className="legend">
        {segments.map((s) => (
          <li key={s.key}><i className={`tone-${s.tone}`} />{s.label}<b>{s.value}</b></li>
        ))}
      </ul>
    </div>
  );
}

/* ───────── 가로 막대 목록 (개수 비교, 한 계열) ───────── */
export interface BarItem { key: string; label: string; value: number; hint?: string }

export function BarList({ items, unit = '건', empty }: { items: BarItem[]; unit?: string; empty: string }) {
  const tip = useTip();
  const max = Math.max(1, ...items.map((i) => i.value));
  if (items.every((i) => i.value === 0)) return <p className="viz-empty">{empty}</p>;
  return (
    <ul className="barlist">
      {items.map((i) => (
        <li key={i.key}>
          <span className="barlist-label">{i.label}</span>
          <span className="barlist-track">
            <span className="barlist-fill" style={{ width: `${(i.value / max) * 100}%` }}
              {...tip(<><b>{i.label}</b> {i.value}{unit}{i.hint ? <><br />{i.hint}</> : null}</>)} />
          </span>
          <span className="barlist-value">{i.value}</span>
        </li>
      ))}
    </ul>
  );
}

/* ───────── 파일별 위험 점수 (경계선 40·70) ───────── */
export interface RiskRow { id: string; label: string; score: number; level: RiskLevel; sub?: string }

export function RiskChart({ rows, onSelect }: { rows: RiskRow[]; onSelect?: (id: string) => void }) {
  const tip = useTip();
  if (rows.length === 0) return <p className="viz-empty">검사가 끝난 파일이 아직 없습니다.</p>;
  return (
    <div className="riskchart" role="list" aria-label="파일별 위험 점수">
      <div className="riskchart-guides" aria-hidden="true">
        <span style={{ left: `${RISK_THRESHOLD.suspicious}%` }}><em>40</em></span>
        <span style={{ left: `${RISK_THRESHOLD.high}%` }}><em>70</em></span>
      </div>
      {rows.map((r) => (
        <button key={r.id} type="button" role="listitem" className="riskchart-row" onClick={() => onSelect?.(r.id)}
          {...tip(<><b>{r.label}</b><br />위험 점수 {r.score} · {RISK_LABEL[r.level]}{r.sub ? <><br />{r.sub}</> : null}</>)}>
          <span className="riskchart-label">{r.label}</span>
          <span className="riskchart-track">
            <span className={`riskchart-bar meter-fill-${r.level}`} style={{ width: `${Math.max(r.score, 1)}%` }} />
          </span>
          <span className="riskchart-value"><RiskIcon level={r.level} size={11} />{r.score}</span>
        </button>
      ))}
    </div>
  );
}

/* ───────── 차트 카드 + 표 보기 전환 ───────── */
export function ChartCard({ title, subtitle, table, children, action }: {
  title: string; subtitle?: string; table?: ReactNode; children: ReactNode; action?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card chart-card">
      <header className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="card-head-actions">
          {action}
          {table && (
            <button type="button" className={`icon-toggle${asTable ? ' on' : ''}`} aria-pressed={asTable}
              onClick={() => setAsTable((v) => !v)} title={asTable ? '차트로 보기' : '표로 보기'}>
              <TableIcon />
              <span className="sr-only">{asTable ? '차트로 보기' : '표로 보기'}</span>
            </button>
          )}
        </div>
      </header>
      {asTable && table ? <div className="chart-table">{table}</div> : children}
    </section>
  );
}
