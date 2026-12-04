import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { createSession, USE_MOCK } from './api/client';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';
import './site.css';
import { initTheme } from './theme';

initTheme(); // 1안·2안 시안 (?theme=a|b)

// 가짜 데이터 모드: 서버 대신 메모리에 예시 데이터가 있는 세션을 매번 새로 만든다.
if (USE_MOCK) await createSession();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
