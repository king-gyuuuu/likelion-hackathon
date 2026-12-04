// 안쪽 화면 공통 틀: 메인과 같은 머리글 + 화면 머리(라벨·제목·설명·메인으로) + 본문 + 바닥글
import { Link, Outlet, useLocation } from 'react-router-dom';
import { USE_MOCK } from '../api/client';
import { SiteHeader } from './SiteHeader';
import { TooltipProvider } from './viz/Tooltip';

const HEADS: [RegExp, string, string, string][] = [
  [/^\/results\/.+/, '03 / REVIEW DETAIL', '검사 결과 상세', '파일 한 장의 위험 점수와 근거, 의심 위치를 확인합니다.'],
  [/^\/results/, '03 / REVIEW ARCHIVE', '결과목록', '이번 검사 흐름의 전체 결과를 한눈에 확인합니다.'],
  [/^\/batches\//, '03 / CROSS CHECK', '1차 교차검증', '지원자의 서류끼리 이름·날짜·성적을 맞춰 본 결과입니다.'],
  [/^\/upload/, '01 / DOCUMENT INTAKE', '문서 업로드', '검토할 파일을 등록해 주세요. 한 번에 최대 5개까지 선택할 수 있습니다.'],
  [/^\/progress/, '02 / ANALYSIS STATUS', '검사진행', '접수된 문서마다 2차·3차 검사가 진행되는 상황입니다.'],
  [/^\/docs/, 'DEV / DOCUMENTS', '개발 문서', '제품 요구사항 · 기능 명세서 · 와이어프레임'],
  [/^\/access-denied/, 'ACCESS / BLOCKED', '접근 차단', '지금 브라우저에서 올린 파일의 결과만 볼 수 있습니다.'],
];

export function AppLayout() {
  const { pathname } = useLocation();
  const [, label, title, desc] = HEADS.find(([re]) => re.test(pathname)) ?? [null, '', '위조서류 탐지소', ''];

  return (
    <TooltipProvider>
      <div className="site">
        <SiteHeader />
        <main className="subview">
          <div className="subview-head">
            <div>
              <span className="mono-label">{label}</span>
              <h1>{title}</h1>
              {desc && <p>{desc}</p>}
            </div>
            <div className="subview-head-right">
              {USE_MOCK && <span className="pill pill-warn">예시 데이터 모드</span>}
              <Link className="back-home" to="/">← 메인으로</Link>
            </div>
          </div>
          <div className="subview-body">
            <Outlet />
          </div>
        </main>
        <footer className="site-footer">
          <Link to="/" className="site-footer-brand">위조서류 탐지소<span>FORGERY DETECTION</span></Link>
          <p>분석 결과는 법적 진위 판정이 아닌 참고 정보입니다. 업로드한 자료는 24시간 후 자동 삭제됩니다.</p>
        </footer>
      </div>
    </TooltipProvider>
  );
}
