import type { ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { USE_MOCK } from '../api/client';
import { ChartIcon, ClockIcon, DocIcon, LockIcon, PulseIcon, ShieldIcon, UploadIcon } from './Icons';
import { TooltipProvider } from './viz/Tooltip';

interface MenuItem { to: string; label: string; icon: ReactNode; hint: string }

const MENU: { caption: string; items: MenuItem[] }[] = [
  {
    caption: '검사',
    items: [
      { to: '/upload', label: '업로드', icon: <UploadIcon />, hint: '서류 올리기' },
      { to: '/progress', label: '검사 진행', icon: <PulseIcon />, hint: '실시간 상태' },
      { to: '/results', label: '결과 대시보드', icon: <ChartIcon />, hint: '위험도·근거' },
    ],
  },
  {
    caption: '자료',
    items: [{ to: '/docs', label: '개발 문서', icon: <DocIcon />, hint: '요구사항·API' }],
  },
];

const TITLES: [RegExp, string, string][] = [
  [/^\/results\/.+/, '검사 결과 상세', '파일 한 장의 위험 점수와 근거'],
  [/^\/results/, '결과 대시보드', '이번 검사 흐름의 전체 결과'],
  [/^\/batches\//, '1차 교차검증', '지원자 서류끼리 맞춰 본 결과'],
  [/^\/upload/, '서류 업로드', '이미지·PDF·Word를 올리면 바로 검사가 시작돼요'],
  [/^\/progress/, '검사 진행', '파일마다 2차·3차 검사가 진행되는 상황'],
  [/^\/docs/, '개발 문서', '제품 요구사항 · 기능 명세 · 와이어프레임'],
  [/^\/access-denied/, '접근 차단', ''],
];

export function AppLayout() {
  const { pathname } = useLocation();
  const [, title, subtitle] = TITLES.find(([re]) => re.test(pathname)) ?? [null, '서류 위조 검사', ''];

  return (
    <TooltipProvider>
      <div className="shell">
        <nav className="side" aria-label="메뉴">
          <NavLink to="/" className="brand" end>
            <span className="brand-mark"><ShieldIcon size={20} /></span>
            <span className="brand-text">
              <strong>위조서류 탐지소</strong>
              <small>FORGERY DETECTION</small>
            </span>
          </NavLink>

          {MENU.map((s) => (
            <div key={s.caption} className="side-section">
              <div className="side-caption">{s.caption}</div>
              {s.items.map((m) => (
                <NavLink key={m.to} to={m.to} className="side-link">
                  <span className="side-icon">{m.icon}</span>
                  <span className="side-text">{m.label}<small>{m.hint}</small></span>
                </NavLink>
              ))}
            </div>
          ))}

          <div className="side-pipeline" aria-label="검토 단계">
            <div className="side-caption">검토 단계</div>
            <ol>
              <li><b>1차</b>서류끼리 대조 <small>AI가 읽고 코드가 비교</small></li>
              <li><b>2차</b>편집 프로그램 흔적 <small>구조·글꼴·기록·픽셀</small></li>
              <li><b>3차</b>AI 생성 표시 <small>기본 검사</small></li>
            </ol>
          </div>

          <div className="side-foot">
            <span><LockIcon size={14} /> 내 세션의 파일만 볼 수 있어요</span>
            <span><ClockIcon size={14} /> 업로드 24시간 뒤 자동 삭제</span>
          </div>
        </nav>

        <div className="content">
          <header className="topbar">
            <div>
              <h1>{title}</h1>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <div className="topbar-right">
              {USE_MOCK && <span className="pill pill-warn">예시 데이터 모드</span>}
              <span className="pill">법적 진위 판정이 아닌 참고 정보</span>
            </div>
          </header>
          <main className="main">
            <Outlet />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
