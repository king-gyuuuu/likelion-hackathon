# 위조 검사 백엔드

Node.js 22 + TypeScript + Express. API 계약은 [`docs/api.md`](../docs/api.md), 공통 타입은 [`shared/api-types.ts`](../shared/api-types.ts).

## 실행

```bash
cd backend
npm install
npm run dev      # http://localhost:4000 (코드 바꾸면 자동 재시작)
```

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (watch) |
| `npm start` | 서버 실행 |
| `npm test` | 통합 테스트 (샘플 서류를 코드로 만들어 업로드→판별→삭제까지 확인) |
| `npm run typecheck` | 타입 검사 |

환경 변수: `PORT` (기본 4000), `UPLOAD_DIR` (기본 `data/uploads`, 서버 시작 때 비움)

## 구조

```
src/
  server.ts          서버 시작, 24시간 지난 파일 10분마다 정리
  app.ts             라우트 (세션, 업로드, 목록, 결과, 미리보기, 재검사, 삭제)
  store.ts           메모리 저장소 (세션·파일 상태)
  service.ts         백그라운드 분석 실행 (60초 제한), 삭제, 만료 정리
  validation.ts      파일 형식 판별(내용 기준), 빈 파일·암호 PDF·손상 파일 거부
  analysis/
    index.ts         근거 → 위험 점수 → 판별·신뢰도
    pdf.ts           생성 프로그램, 생성·수정 날짜, 덧붙인 수정 이력, 같은 줄 글꼴 섞임(의심 영역 좌표)
    image.ts         AI 생성 표시, 편집 프로그램 기록(EXIF), ELA 압축 흔적(보조 지표, 의심 영역)
    docx.ts          변경 추적, 작성자≠수정자, 수정 날짜
test/
  fixtures.ts        가상의 "멋사대학교" 성적증명서·자격증·경력증명서 (정상/위조 버전)
  api.test.ts
```

## 판별 방식

AI 모델이 "위조다"라고 찍는 방식이 아니라, **근거를 찾고 근거마다 점수를 더하는 방식**이에요.

| 근거 강도 | 점수 | 예시 |
|---|---|---|
| high | 45 | Photoshop으로 만든 PDF, AI 생성 표시 |
| medium | 25 | 생성 후 며칠 뒤 수정, 같은 줄에 다른 글꼴, 변경 추적 기록 |
| low | 10 | 생성 정보 비어 있음, ELA 압축 흔적 |
| info | 0 | 전자서명 있음, Word 형식 안내 |

합계 40점 이상이면 `위조 의심`. 신뢰도는 점수가 기준선(40)에서 멀수록 높아요.

### 못 잡는 것 (발표 때 솔직하게)

- 출력해서 다시 스캔하거나, 메타데이터를 지우고 "PDF로 인쇄"로 다시 저장한 위조
- 원본과 같은 글꼴로 정교하게 고친 위조
- 그래서 결과마다 "발급번호로 발급기관 진위확인" 안내를 붙여요. 최종 판단은 사람이 해요.
