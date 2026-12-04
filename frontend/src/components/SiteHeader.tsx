// 메인·안쪽 화면 공통 머리글 (브랜드 · 메뉴 · 검사 시작)
import { Link, NavLink } from 'react-router-dom';

const NAV = [
  { to: '/upload', label: '업로드' },
  { to: '/progress', label: '검사진행' },
  { to: '/results', label: '결과목록' },
];

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link to="/" className="site-brand" aria-label="위조서류 탐지소 메인으로">
        <span className="site-brand-mark" aria-hidden="true"><span /><i /></span>
        <span className="site-brand-type">
          <strong>위조서류 탐지소</strong>
          <small>FORGERY DETECTION</small>
        </span>
      </Link>
      <nav className="site-nav" aria-label="주요 메뉴">
        {NAV.map((n) => <NavLink key={n.to} to={n.to}>{n.label}</NavLink>)}
      </nav>
      <div className="site-header-right">
        <Link to="/upload" className="site-header-cta">검사 시작 <span aria-hidden="true">↗</span></Link>
      </div>
    </header>
  );
}
