import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/Layout';
import AccessDeniedPage from './pages/AccessDeniedPage';
import DocsPage from './pages/DocsPage';
import Placeholder from './pages/Placeholder';
import ResultDetailPage from './pages/ResultDetailPage';
import ResultListPage from './pages/ResultListPage';

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/upload" replace />} />
        {/* front1 담당 */}
        <Route path="/upload" element={<Placeholder title="파일 업로드" />} />
        <Route path="/progress" element={<Placeholder title="검사 진행" />} />
        {/* front2 담당 */}
        <Route path="/results" element={<ResultListPage />} />
        <Route path="/results/:fileId" element={<ResultDetailPage />} />
        <Route path="/access-denied" element={<AccessDeniedPage />} />
        <Route path="/docs" element={<DocsPage />} />
        <Route path="*" element={<Navigate to="/upload" replace />} />
      </Route>
    </Routes>
  );
}
