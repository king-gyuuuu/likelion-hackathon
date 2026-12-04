// 검사 진행 (FEAT-006, FEAT-008)
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightIcon, FileIcon, ImageIcon, RefreshIcon, UploadIcon, WarnIcon } from '../components/Icons';
import { SegmentedBar } from '../components/viz/Charts';
import { RiskBadge } from '../components/viz/Risk';
import type { InspectionFileItem } from '../types/inspection';

interface ProgressPageProps {
  files: InspectionFileItem[];
  onRetryInspection: (fileId: string) => void;
  onRefreshStatus: () => void;
  onGoToResults: () => void;
}

const STEP_INDEX: Record<InspectionFileItem['status'], number> = { '업로드 중': 0, 대기: 0, '검사 중': 1, 완료: 2, 실패: 1 };

export const ProgressPage: React.FC<ProgressPageProps> = ({ files, onRetryInspection, onRefreshStatus, onGoToResults }) => {
  const count = (s: InspectionFileItem['status']) => files.filter((f) => f.status === s).length;
  const waiting = count('대기'), running = count('검사 중'), done = count('완료'), failed = count('실패');
  const total = files.length;
  const pct = total ? Math.round(((done + failed) / total) * 100) : 0;
  const live = waiting + running > 0;

  if (total === 0) {
    return (
      <div className="page">
        <section className="card empty-hero">
          <span className="empty-icon"><UploadIcon size={28} /></span>
          <h2>검사 중인 파일이 없어요</h2>
          <p>업로드 화면에서 서류를 올리면 여기에서 파일마다 검사가 진행되는 모습을 볼 수 있어요.</p>
          <Link to="/upload" className="btn btn-primary btn-lg">서류 올리기 <ArrowRightIcon /></Link>
        </section>
      </div>
    );
  }

  return (
    <div className="page">
      <section className="card progress-hero">
        <div className="progress-top">
          <div>
            <div className="hero-label">{live ? <span className="live"><i />검사 진행 중</span> : '모든 검사가 끝났어요'}</div>
            <div className="hero-figure">{pct}<span>% · {done + failed} / {total}개 처리</span></div>
          </div>
          <div className="progress-actions">
            <button type="button" className="btn btn-ghost" onClick={onRefreshStatus}><RefreshIcon /> 새로고침</button>
            <button type="button" className="btn btn-primary" disabled={done === 0} onClick={onGoToResults}>결과 대시보드 <ArrowRightIcon /></button>
          </div>
        </div>
        <SegmentedBar total={total} ariaLabel="검사 상태"
          segments={[
            { key: 'done', label: '완료', value: done, tone: 'done' },
            { key: 'running', label: '검사 중', value: running, tone: 'running' },
            { key: 'waiting', label: '대기', value: waiting, tone: 'waiting' },
            { key: 'failed', label: '실패', value: failed, tone: 'failed' },
          ]} />
      </section>

      <section className="card">
        <header className="card-head">
          <div><h2>파일별 진행</h2><p>파일마다 따로 검사해서, 하나가 실패해도 나머지는 계속돼요.</p></div>
        </header>
        <ul className="progress-list">
          {files.map((f) => {
            const step = STEP_INDEX[f.status];
            const isFail = f.status === '실패';
            return (
              <li key={f.fileId} className={isFail ? 'is-failed' : ''}>
                <span className="file-glyph">{f.category === '이미지' ? <ImageIcon /> : <FileIcon />}</span>
                <div className="progress-info">
                  <span className="file-name">{f.fileName}</span>
                  <span className="file-meta">{f.category} · 업로드 {f.uploadedAt}</span>
                </div>
                <ol className={`stepper${isFail ? ' failed' : ''}`} aria-label={`${f.fileName} 진행 단계: ${f.status}`}>
                  {['접수', '2·3차 검사', '완료'].map((label, i) => (
                    <li key={label} className={i < step || (i === step && f.status === '완료') ? 'done' : i === step ? (isFail ? 'fail' : 'now') : ''}>
                      <i aria-hidden="true" />{label}
                    </li>
                  ))}
                </ol>
                <div className="progress-result">
                  {f.status === '완료' && f.riskLevel ? (
                    <Link to={`/results/${encodeURIComponent(f.fileId)}`} className="result-link">
                      <RiskBadge level={f.riskLevel} score={f.riskScore} /> <ArrowRightIcon size={14} />
                    </Link>
                  ) : isFail ? (
                    <button type="button" className="btn btn-sm" onClick={() => onRetryInspection(f.fileId)}><RefreshIcon size={14} /> 다시 검사</button>
                  ) : (
                    <span className="muted">{f.status === '검사 중' ? 'AI 판독 포함 분석 중 · 보통 5~10초' : '차례를 기다리는 중'}</span>
                  )}
                </div>
                {isFail && (
                  <p className="progress-error"><WarnIcon size={16} /> {f.errorMessage ?? '검사를 마치지 못했어요. 다른 파일의 검사에는 영향이 없어요.'}</p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};
