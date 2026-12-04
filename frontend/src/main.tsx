import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { USE_MOCK } from './api/client';
import { getSessionToken, setSessionToken } from './session';
import './styles.css';

// 가짜 데이터 모드에서는 업로드 없이도 결과 목록을 볼 수 있게 세션을 만들어 둔다.
if (USE_MOCK && !getSessionToken()) setSessionToken('mock-session');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
