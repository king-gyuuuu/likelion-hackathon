import { Link, NavLink, Outlet } from 'react-router-dom';

const MENU = [
  { to: '/upload', label: '업로드' },
  { to: '/progress', label: '검사 진행' },
  { to: '/results', label: '결과 목록' },
  { to: '/docs', label: '개발 문서' },
];

export function Header() {
  return (
    <header className="header">
      <Link to="/upload" className="header-title">위조 검사</Link>
      <NavLink to="/docs" className="header-link">개발 문서</NavLink>
    </header>
  );
}

/** 헤더 + 왼쪽 메뉴 레이아웃 (모든 화면 공통) */
export function AppLayout() {
  return (
    <div className="app">
      <Header />
      <div className="app-body">
        <nav className="sidebar" aria-label="메뉴">
          <div className="sidebar-caption">메뉴</div>
          {MENU.map((m) => (
            <NavLink key={m.to} to={m.to} className="sidebar-link">{m.label}</NavLink>
          ))}
        </nav>
        <main className="main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
