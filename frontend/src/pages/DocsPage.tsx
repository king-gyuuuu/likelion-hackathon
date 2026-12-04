// 개발 문서 뷰어 (FEAT-009 / 와이어프레임 10)
import { useState } from 'react';
import { DEV_DOCS, type Block, type DevDoc, type DocSection } from '../docs/content';

export default function DocsPage() {
  const [key, setKey] = useState<DevDoc['key']>('prd');
  const doc = DEV_DOCS.find((d) => d.key === key) ?? DEV_DOCS[0];

  return (
    <div className="docs">
      <h1 className="page-title">개발 문서</h1>

      <div className="tabs" role="tablist">
        {DEV_DOCS.map((d) => (
          <button key={d.key} role="tab" aria-selected={d.key === key}
            className={`tab${d.key === key ? ' tab-active' : ''}`}
            onClick={() => setKey(d.key)}>
            {d.tab}
          </button>
        ))}
      </div>

      <div className="card doc-meta">
        <div>
          <strong className="doc-meta-title">{doc.title}</strong>
          <p className="muted">{doc.description}</p>
          <div className="doc-meta-row">
            <span>문서 유형: 마크다운(.md)</span>
            <span>언어: 한국어</span>
            <span>최종 수정일: {doc.updatedAt}</span>
            <span>파일: {doc.fileName}</span>
          </div>
        </div>
        <div className="doc-meta-type">
          <span className="muted small">문서 유형</span>
          <span className="badge">{doc.tab}</span>
        </div>
      </div>

      {/* 탭을 바꾸면 목차 펼침 상태도 새로 시작한다. */}
      <DocBody key={doc.key} doc={doc} />
    </div>
  );
}

function DocBody({ doc }: { doc: DevDoc }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set([doc.sections[0]?.id]));
  const [active, setActive] = useState(doc.sections[0]?.id);

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function jump(id: string) {
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <div className="doc-layout">
      <nav className="toc" aria-label="목차">
        <div className="muted small toc-caption">목차</div>
        {doc.sections.map((s) => {
          const expandable = !!s.children?.length;
          const isOpen = open.has(s.id);
          return (
            <div key={s.id}>
              <div className={`toc-item${active === s.id ? ' toc-active' : ''}`}>
                <button className="toc-toggle" aria-label={isOpen ? '접기' : '펼치기'}
                  aria-expanded={expandable ? isOpen : undefined}
                  disabled={!expandable} onClick={() => toggle(s.id)}>
                  {expandable ? (isOpen ? '−' : '+') : '·'}
                </button>
                <button className="toc-link" onClick={() => jump(s.id)}>{s.title}</button>
              </div>
              {expandable && isOpen && (
                <div className="toc-children">
                  {s.children!.map((c) => (
                    <button key={c.id} className={`toc-child${active === c.id ? ' toc-active' : ''}`}
                      onClick={() => jump(c.id)}>
                      {c.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="doc-sections">
        {doc.sections.map((s) => (
          <section key={s.id} id={s.id} className="card doc-section">
            <h2>{s.title}</h2>
            <Blocks blocks={s.blocks} />
            {s.children?.map((c) => <SubSection key={c.id} section={c} />)}
          </section>
        ))}
      </div>
    </div>
  );
}

function SubSection({ section }: { section: DocSection }) {
  return (
    <div id={section.id} className="doc-sub">
      <h3>{section.title}</h3>
      <Blocks blocks={section.blocks} />
    </div>
  );
}

function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'p':
            return <p key={i}>{b.text}</p>;
          case 'list':
            return <ul key={i} className="doc-list">{b.items.map((t, j) => <li key={j}>{t}</li>)}</ul>;
          case 'pre':
            return <pre key={i} className="doc-pre">{b.text}</pre>;
          case 'table':
            return (
              <div key={i} className="doc-table-wrap">
                <table className="doc-table">
                  <thead><tr>{b.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                  <tbody>
                    {b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}
