// 메인(랜딩) 화면 — 히어로 · 특징 · 검사 과정 · 시작 안내
// 디자인 원안: Manus 시안(문서감정실). 흰 배경, 강조색 빨강, 오른쪽 문서 위 스캔 라인이 위아래로 계속 움직인다.
import { Link, NavLink } from 'react-router-dom';
import './home.css';

/** 오른쪽 문서 그림 (가상 증명서 모양. 실제 기관·인물 정보 없음) */
function DocumentArt() {
  const lines = [0, 1, 2, 3, 4];
  return (
    <svg className="home-doc" viewBox="0 0 420 560" role="presentation" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f3f2ee" />
        </linearGradient>
        <pattern id="fiber" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 6 6 0" stroke="#000" strokeOpacity="0.025" strokeWidth="1" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="420" height="560" rx="4" fill="url(#paper)" />
      <rect x="0" y="0" width="420" height="560" rx="4" fill="url(#fiber)" />
      <rect x="26" y="26" width="368" height="508" fill="none" stroke="#1f2120" strokeOpacity="0.55" strokeWidth="1.4" />
      <rect x="32" y="32" width="356" height="496" fill="none" stroke="#1f2120" strokeOpacity="0.18" strokeWidth="0.8" />
      <text x="210" y="112" textAnchor="middle" fontSize="26" letterSpacing="14" fill="#1f2120" fillOpacity="0.85" fontWeight="600">증 명 서</text>
      <rect x="300" y="58" width="70" height="7" rx="2" fill="#1f2120" fillOpacity="0.18" />
      {lines.map((i) => (
        <g key={i} transform={`translate(0 ${170 + i * 44})`}>
          <rect x="62" y="0" width="56" height="8" rx="2" fill="#1f2120" fillOpacity="0.28" />
          <rect x="140" y="0" width={i === 2 ? 170 : 120 + (i % 3) * 30} height="8" rx="2" fill="#1f2120" fillOpacity={i === 2 ? 0.5 : 0.36} />
        </g>
      ))}
      <rect x="110" y="410" width="200" height="8" rx="2" fill="#1f2120" fillOpacity="0.32" />
      <rect x="150" y="440" width="120" height="7" rx="2" fill="#1f2120" fillOpacity="0.22" />
      <rect x="96" y="474" width="170" height="14" rx="2" fill="#1f2120" fillOpacity="0.62" />
      <g transform="translate(278 452) rotate(-4)">
        <rect x="0" y="0" width="58" height="58" fill="none" stroke="#d6312e" strokeOpacity="0.8" strokeWidth="3" />
        <rect x="6" y="6" width="46" height="46" fill="none" stroke="#d6312e" strokeOpacity="0.55" strokeWidth="1" />
        <path d="M16 20h26M16 29h26M16 38h18" stroke="#d6312e" strokeOpacity="0.6" strokeWidth="3" />
      </g>
    </svg>
  );
}

export default function HomePage() {
  return (
    <div className="home">
      <header className="home-header">
        <Link to="/" className="home-brand" aria-label="위조서류 탐지소 홈">
          <span className="home-brand-mark" aria-hidden="true"><span /><i /></span>
          <span className="home-brand-type">
            <strong>위조서류 탐지소</strong>
            <small>FORGERY DETECTION</small>
          </span>
        </Link>
        <nav className="home-nav" aria-label="주요 메뉴">
          <NavLink to="/upload">업로드</NavLink>
          <NavLink to="/progress">검사진행</NavLink>
          <NavLink to="/results">결과목록</NavLink>
        </nav>
        <Link to="/upload" className="home-header-cta">검사 시작 <span aria-hidden="true">↗</span></Link>
      </header>

      <main>
        <section className="home-hero">
          <div className="home-hero-content">
            <div className="home-eyebrow">
              <span className="home-dot" /> DOCUMENT INTEGRITY LAB <span className="home-eyebrow-line" /> 01 / 03
            </div>
            <h1>문서의 진실을<br /><em>세밀하게</em> 살핍니다.</h1>
            <p className="home-copy">
              작은 흔적도 놓치지 않도록.<br />
              문서의 구조와 이미지 정보를 분석해 진위 판단을 돕습니다.
            </p>
            <div className="home-actions">
              <Link to="/upload" className="home-btn home-btn-accent">문서 검사 시작 <span aria-hidden="true">↗</span></Link>
              <a href="#process" className="home-text-link">검사 방식 보기 <span aria-hidden="true">↓</span></a>
            </div>
            <div className="home-footnote">
              <span className="home-footnote-mark" aria-hidden="true">i</span>
              분석 결과는 참고 정보이며, 최종 판단은 전문가의 검토가 필요합니다.
            </div>
          </div>

          <div className="home-visual" aria-hidden="true">
            <div className="home-doc-wrap"><DocumentArt /></div>
            <div className="home-scan-frame">
              <span className="home-corner tl" /><span className="home-corner tr" />
              <span className="home-corner bl" /><span className="home-corner br" />
              <span className="home-scan-line" />
            </div>
            <div className="home-visual-label"><span className="home-dot" /> MATERIAL ANALYSIS <b>ACTIVE</b></div>
            <div className="home-visual-stamp"><span className="home-stamp-ring">F·D</span><span>SECURE<br />REVIEW</span></div>
            <div className="home-readout">
              <span>REVIEW PROCESS</span>
              <strong>03<small> STAGES</small></strong>
            </div>
            <div className="home-visual-index">FIG. 01 <span>DOCUMENT REVIEW / INTAKE</span></div>
          </div>
          <div className="home-side-note" aria-hidden="true">PRECISION&nbsp; / &nbsp;PROVENANCE&nbsp; / &nbsp;TRUST</div>
        </section>

        <section className="home-trust" aria-label="서비스 특징">
          <div className="home-trust-intro">
            <span className="home-mono">AT A GLANCE</span>
            <strong>꼼꼼한 검토를<br />하나의 흐름으로.</strong>
          </div>
          <div className="home-stat"><span className="home-stat-number">03</span><span className="home-stat-label">단계 문서 검토</span></div>
          <div className="home-stat"><span className="home-stat-number">05</span><span className="home-stat-label">회차당 최대 등록</span></div>
          <div className="home-stat"><span className="home-stat-number">PDF<span className="home-stat-slash">/</span>IMG</span><span className="home-stat-label">주요 문서 형식 지원</span></div>
          <div className="home-seal"><span className="home-seal-icon" aria-hidden="true">✳</span><span>개인정보<br />업로드 전 확인</span></div>
        </section>

        <section className="home-process" id="process">
          <div className="home-section-heading">
            <div>
              <span className="home-mono">HOW IT WORKS · 03 STEPS</span>
              <h2>검토의 전 과정,<br /><em>투명하게</em> 확인하세요.</h2>
            </div>
            <p>접수부터 결과 확인까지,<br />각 단계의 진행 상황을 한눈에.</p>
          </div>
          <div className="home-steps">
            <Link to="/upload" className="home-step">
              <div className="home-step-top"><span>01</span><span className="home-step-icon">↑</span></div>
              <h3>문서 접수</h3>
              <p>검토할 문서를 안전하게 업로드합니다. PDF와 이미지 파일을 지원합니다.</p>
              <span className="home-step-rule" /><small>UPLOAD</small>
            </Link>
            <Link to="/progress" className="home-step">
              <div className="home-step-top"><span>02</span><span className="home-step-icon">◎</span></div>
              <h3>정밀 분석</h3>
              <p>서류끼리 대조하고, 편집 프로그램과 AI 생성 흔적을 살펴봅니다.</p>
              <span className="home-step-rule" /><small>ANALYSIS</small>
            </Link>
            <Link to="/results" className="home-step">
              <div className="home-step-top"><span>03</span><span className="home-step-icon">✓</span></div>
              <h3>결과 확인</h3>
              <p>위험 점수와 근거, 의심 위치를 결과 대시보드에서 확인합니다.</p>
              <span className="home-step-rule" /><small>REVIEW</small>
            </Link>
          </div>
        </section>

        <section className="home-cta">
          <div className="home-cta-symbol" aria-hidden="true"><span /><i /></div>
          <div>
            <span className="home-mono">READY WHEN YOU ARE</span>
            <h2>확인이 필요한 문서가 있나요?</h2>
            <p>파일을 등록하고 검토 흐름을 시작해 보세요.</p>
          </div>
          <Link to="/upload" className="home-btn home-btn-dark">문서 업로드 <span aria-hidden="true">↗</span></Link>
        </section>
      </main>

      <footer className="home-footer">
        <Link to="/" className="home-footer-brand">위조서류 탐지소<span>FORGERY DETECTION</span></Link>
        <p>분석 결과는 법적 진위 판정이 아닌 참고 정보입니다. 업로드한 자료는 24시간 후 자동 삭제됩니다.</p>
        <Link to="/docs" className="home-footer-link">개발 문서</Link>
      </footer>
    </div>
  );
}
