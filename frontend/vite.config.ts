import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 백엔드 개발 서버로 /api 요청을 넘긴다. 백엔드 포트가 다르면 VITE_API_PROXY로 바꾼다.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.VITE_API_PROXY ?? 'http://localhost:4000',
    },
  },
});
