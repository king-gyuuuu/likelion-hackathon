# 멋사 해커톤

멋쟁이사자처럼 해커톤 프로젝트 레포지토리입니다.

## 프론트엔드 실행

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

- 기본은 가짜 데이터 모드(`VITE_USE_MOCK=true`)라서 백엔드 없이 화면을 볼 수 있다.
- 백엔드와 연동할 때는 `frontend/.env`에 `VITE_USE_MOCK=false`를 넣는다. `/api` 요청은 `http://localhost:4000`으로 넘어간다 (`VITE_API_PROXY`로 변경).
- 오류 화면 시연: 주소 뒤에 `?mock=list-fail`, `?mock=detail-fail`, `?mock=delete-fail`, `?mock=empty`, `?mock=denied`

## 문서

- [제품 요구사항](docs/제품_요구사항.md) · [기능 명세서](docs/기능_명세서.md) · [API 계약(초안)](docs/API_계약.md) · [와이어프레임](docs/와이어프레임.md)
