# 위조 검사 API 계약

프론트엔드와 백엔드가 같이 보는 문서예요. 타입은 [`shared/api-types.ts`](../shared/api-types.ts)를 그대로 import 해서 쓰세요. 필드를 바꿀 땐 그 파일과 이 문서를 같이 고쳐요.

- 기본 주소: `http://localhost:4000`
- 모든 응답은 JSON (원본 미리보기 제외)
- 에러는 항상 `{ "error": { "code": "...", "message": "..." } }` 형태. `message`는 화면에 그대로 띄워도 되는 한국어 문장이에요.

## 흐름 한눈에

```
POST /api/sessions                → sessionToken 받기 (로그인 대신)
POST /api/files (최대 5개)         → 파일별 fileId, status: "queued"
GET  /api/files  (1~2초마다)       → 파일별 status: queued → analyzing → completed | failed
GET  /api/files/:fileId           → 결과 상세 (판별, 신뢰도, 설명, 의심 영역)
GET  /api/files/:fileId/content   → 미리보기용 원본
DELETE /api/files/:fileId         → 원본·결과 즉시 삭제
```

## 세션

로그인이 없어서 세션 토큰으로 "내가 올린 파일"을 구분해요.

1. 화면을 처음 열 때 `POST /api/sessions`를 한 번 부르고 토큰을 `sessionStorage`에 저장해요.
2. 그 뒤 모든 `/api/files` 요청에 `X-Session-Token: <토큰>` 헤더를 붙여요.
3. `401 SESSION_REQUIRED`가 오면 세션이 만료된 거예요. 새 세션을 만들고 "파일을 다시 올려 주세요"를 안내해요.

세션과 파일은 24시간 뒤 만료돼요. 서버를 재시작해도 사라져요 (메모리 저장).

### `POST /api/sessions`

```json
// 201
{ "sessionToken": "q3Jx...", "expiresAt": "2026-12-05T04:30:51.325Z" }
```

## 업로드

### `POST /api/files`

`multipart/form-data`, 필드 이름은 **`files`** (여러 개면 같은 이름으로 여러 번).

```ts
const form = new FormData();
for (const f of selectedFiles) form.append("files", f);
const res = await fetch(`${API}/api/files`, {
  method: "POST",
  headers: { "X-Session-Token": token }, // Content-Type 은 넣지 마세요 (브라우저가 자동으로)
  body: form,
});
```

규칙
- 한 번에 최대 5개, 파일당 20MB
- 허용: PDF, JPG, PNG, WEBP, Word(.docx). 확장자가 아니라 파일 내용으로 판단해요.
- 빈 파일, 비밀번호 걸린 PDF, 손상된 파일, 같은 세션에서 이미 올린 파일은 **그 파일만** 거부하고 나머지는 검사해요.

| 상태 코드 | 뜻 |
|---|---|
| 201 | 1개 이상 접수. `rejected`에 거부된 파일이 있을 수 있음 |
| 422 | 전부 거부됨. `rejected` 확인 |
| 400 `TOO_MANY_FILES` | 6개 이상. 아무것도 접수 안 됨 |
| 413 `FILE_TOO_LARGE` | 20MB 초과 파일 포함. 아무것도 접수 안 됨 |
| 400 `NO_FILES` / `INVALID_FIELD` | 파일 없음 / 필드 이름이 `files`가 아님 |

```json
// 201
{
  "files": [
    {
      "fileId": "44cbace3-ffda-4432-9561-11e300c60c65",
      "originalName": "성적증명서.pdf",
      "kind": "pdf",
      "mimeType": "application/pdf",
      "size": 1838,
      "uploadedAt": "2026-12-04T04:30:51.325Z",
      "expiresAt": "2026-12-05T04:30:51.325Z",
      "status": "queued",
      "summary": null,
      "error": null
    }
  ],
  "rejected": [
    { "originalName": "잠긴파일.pdf", "error": { "code": "ENCRYPTED_PDF", "message": "비밀번호로 보호된 PDF라 내용을 읽을 수 없어요. 보호를 해제한 파일로 교체해 주세요." } }
  ]
}
```

네트워크 오류로 업로드 자체가 실패하면 (fetch 예외) 그 파일만 실패로 표시하고 같은 요청을 다시 보내면 돼요 (FEAT-002).

## 상태·목록

### `GET /api/files`

현재 세션 파일을 업로드 순서대로 돌려줘요. 검사 진행 화면에서 1~2초마다 부르다가 `queued`/`analyzing`이 없으면 멈추세요.

```json
{ "files": [ /* FileItem[] (위와 같은 모양) */ ] }
```

| `status` | 화면 표시 | 같이 오는 값 |
|---|---|---|
| `queued` | 대기 | |
| `analyzing` | 검사 중 | |
| `completed` | 완료 | `summary: { verdict, confidence }` |
| `failed` | 실패 | `error: { code, message }` (`ANALYSIS_FAILED`, `ANALYSIS_TIMEOUT`) |

## 결과

### `GET /api/files/:fileId`

```json
{
  "file": { /* FileItem */ },
  "result": {
    "verdict": "suspected",
    "confidence": 95,
    "explanations": [
      { "code": "PDF_IMAGE_EDITOR", "severity": "high", "source": "metadata", "message": "이미지 편집 프로그램(Adobe Photoshop 25.0)으로 만든 PDF예요. ..." },
      { "code": "PDF_MODIFIED_LATER", "severity": "medium", "source": "metadata", "message": "처음 만든 날(2026.02.20 09:00)보다 283일 뒤(...)에 다시 수정됐어요." },
      { "code": "PDF_FONT_MIXED_IN_LINE", "severity": "medium", "source": "font", "message": "1쪽의 \"4.30\" 부분만 같은 줄의 다른 글자와 글꼴이 달라요. ..." },
      { "code": "VERIFY_WITH_ISSUER", "severity": "info", "source": "metadata", "message": "서류에 발급번호(문서확인번호)가 있으면 ..." }
    ],
    "regions": [
      { "page": 1, "x": 0.3405, "y": 0.2476, "width": 0.0404, "height": 0.0191, "reason": "이 부분만 글꼴(Times-Roman)이 같은 줄의 다른 글자(Helvetica)와 달라요." }
    ],
    "isMock": false,
    "analyzedAt": "2026-12-04T04:30:51.448Z",
    "notice": "이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있어요. 채용 결정은 담당자가 직접 판단해 주세요."
  }
}
```

`result`는 `status`가 `completed`일 때만 있고 나머지는 `null`이에요.

- `verdict`: `"suspected"` → **위조 의심**, `"low_risk"` → **위조 가능성 낮음**
- `confidence`: 0~100. 표시된 판별에 대한 확신
- `explanations`: 항상 1개 이상, 중요한 순서. `severity`로 색을 나누고 `source`로 근거 태그를 붙여 주세요.
  - `source`: `metadata`(생성·수정 기록) · `structure`(파일 내부 구조) · `font`(글꼴) · `exif`(사진 정보) · `ela`(압축 흔적, **보조 지표**)
- `notice`: 결과 화면에 항상 보여 주세요 (REQ-003 수용 기준 4)
- `isMock`: 지금은 항상 `false` (실제 분석)

### 의심 영역 그리기 (FEAT-005)

좌표는 **0~1 비율, 왼쪽 위가 원점**이에요. 미리보기가 어떤 크기든 곱해서 쓰면 돼요.

```ts
const style = {
  left: `${r.x * 100}%`, top: `${r.y * 100}%`,
  width: `${r.width * 100}%`, height: `${r.height * 100}%`,
};
// 미리보기 이미지를 position: relative 컨테이너에 넣고, 이 박스를 position: absolute 로 겹쳐요
```

PDF는 `page`(1부터)에 해당하는 페이지에 그려요. PDF 미리보기는 `pdfjs-dist`로 해당 페이지를 canvas 에 렌더링하면 돼요. `regions`가 비어 있어도 판별과 설명은 그대로 보여 주세요.

### `GET /api/files/:fileId/result`

결과만 필요할 때. `200 { fileId, result }`, 검사 중이면 `409 NOT_READY`, 실패면 `422` + 실패 사유.

### `GET /api/files/:fileId/content`

미리보기용 원본 파일. **헤더가 필요해서 `<img src>`에 바로 못 넣어요.** 이렇게 쓰세요.

```ts
const res = await fetch(`${API}/api/files/${id}/content`, { headers: { "X-Session-Token": token } });
const url = URL.createObjectURL(await res.blob());
// <img src={url}> 또는 pdfjs.getDocument(url)
// 화면을 떠날 때 URL.revokeObjectURL(url)
```

## 재검사·삭제

### `POST /api/files/:fileId/reanalyze`

`failed` 파일만 다시 검사해요. `202 { file, result: null }` 뒤로 목록 폴링을 다시 시작하세요. 실패 상태가 아니면 `409 NOT_RETRYABLE`.

### `DELETE /api/files/:fileId`

원본과 결과를 즉시 지워요. 검사 중이면 중단해요. `204` 성공, 실패하면 `500 DELETE_FAILED` (성공처럼 보여 주면 안 돼요, FEAT-010). 업로드 24시간 뒤에는 서버가 자동으로 지워요.

## 접근 보호 (FEAT-011)

다른 세션의 `fileId`로 조회·삭제하면 파일이 있어도 `404 NOT_FOUND`("결과가 없거나 이미 삭제됐어요")를 돌려줘요. 접근 차단 화면에서 이 응답을 쓰면 돼요.

## 에러 코드 전체

| code | 언제 |
|---|---|
| `SESSION_REQUIRED` | 세션 헤더 없음·만료 (401) |
| `NO_FILES`, `INVALID_FIELD` | 업로드 요청 형식 오류 (400) |
| `TOO_MANY_FILES` | 6개 이상 (400) |
| `FILE_TOO_LARGE` | 20MB 초과 (413) |
| `UNSUPPORTED_TYPE`, `EMPTY_FILE`, `ENCRYPTED_PDF`, `UNREADABLE_FILE`, `DUPLICATE_FILE`, `STORAGE_FAILED` | 업로드 시 파일별 거부 (`rejected[]`) |
| `NOT_FOUND` | 없는 파일·남의 파일 (404) |
| `NOT_READY` | 아직 검사 중 (409) |
| `NOT_RETRYABLE` | 실패하지 않은 파일 재검사 (409) |
| `ANALYSIS_FAILED`, `ANALYSIS_TIMEOUT` | 분석 실패·60초 초과 (파일 `error` 또는 422) |
| `DELETE_FAILED` | 삭제 실패 (500) |
| `INTERNAL` | 그 밖의 서버 오류 (500) |

서버가 꺼져 있으면 fetch 자체가 예외를 던져요. 이때는 "서버에 연결하지 못했습니다" 화면을 띄우세요 (FEAT-008).
