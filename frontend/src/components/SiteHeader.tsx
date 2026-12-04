// 메인·안쪽 화면 공통 머리글 (브랜드 · 메뉴 · 시안 전환 · 검사 시작)
import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { currentTheme, setTheme, type Theme } from '../theme';

const NAV = [
  { to: '/upload', label: '업로드' },
  { to: '/progress', label: '검사진행' },
  { to: '/results', label: '결과목록' },
  { to: '/docs', label: '개발문서' },
];

export function SiteHeader() {
  const [theme, setLocal] = useState<Theme>(currentTheme);
  const pick = (t: Theme) => { setTheme(t); setLocal(t); };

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
        <div className="theme-switch" role="group" aria-label="디자인 시안">
          <button type="button" aria-pressed={theme === 'a'} onClick={() => pick('a')}>1안</button>
          <button type="button" aria-pressed={theme === 'b'} onClick={() => pick('b')}>2안</button>
        </div>
        <Link to="/upload" className="site-header-cta">검사 시작 <span aria-hidden="true">↗</span></Link>
      </div>
    </header>
  );
}
