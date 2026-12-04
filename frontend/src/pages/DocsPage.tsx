import React, { useState } from 'react';
import { DEV_DOCS } from '../data/docsContent';

export const DocsPage: React.FC = () => {
  const [activeDocId, setActiveDocId] = useState<string>(DEV_DOCS[0].id);
  const currentDoc = DEV_DOCS.find((d) => d.id === activeDocId) || DEV_DOCS[0];

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>개발 문서</h1>
        <p className="page-subtitle">
          제품 요구사항 문서(PRD), 기능 명세 및 API 계약서, 와이어프레임 설계 도식을 확인할 수 있습니다.
        </p>
      </div>

      <div className="doc-tabs">
        {DEV_DOCS.map((doc) => (
          <button
            key={doc.id}
            type="button"
            className={`doc-tab-btn ${doc.id === currentDoc.id ? 'active' : ''}`}
            onClick={() => setActiveDocId(doc.id)}
          >
            {doc.title}
          </button>
        ))}
      </div>

      <div className="doc-viewer-card">
        <div className="doc-viewer-meta">
          <span className="doc-filename">{currentDoc.fileName}</span>
          <span className="doc-summary">{currentDoc.summary}</span>
        </div>
        <pre className="doc-markdown-pre">{currentDoc.content}</pre>
      </div>
    </div>
  );
};
