import React from 'react';
import { NavTab } from '../types/inspection';

interface LayoutProps {
  activeTab: NavTab;
  onChangeTab: (tab: NavTab) => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ activeTab, onChangeTab, children }) => {
  const menuItems: { key: NavTab; label: string }[] = [
    { key: 'upload', label: '업로드' },
    { key: 'progress', label: '검사 진행' },
    { key: 'results', label: '결과 목록' },
    { key: 'docs', label: '개발 문서' },
  ];

  return (
    <div className="app-shell">
      <header className="top-header">
        <button type="button" className="brand-title" onClick={() => onChangeTab('upload')}>
          위조 검사
        </button>
        <button type="button" className="top-doc-link" onClick={() => onChangeTab('docs')}>
          개발 문서
        </button>
      </header>

      <div className="main-body">
        <aside className="sidebar">
          <div className="sidebar-caption">메뉴</div>
          <nav className="sidebar-nav">
            {menuItems.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`sidebar-item ${activeTab === item.key ? 'active' : ''}`}
                onClick={() => onChangeTab(item.key)}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>

        <main className="content-area">{children}</main>
      </div>
    </div>
  );
};
