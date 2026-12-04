# 위조 검사 API 계약

프론트엔드와 백엔드가 같이 보는 문서예요. 타입은 [`shared/api-types.ts`](../shared/api-types.ts)를 그대로 import 해서 쓰세요. 필드를 바꿀 땐 그 파일과 이 문서를 같이 고쳐요.

- 기본 주소: 로컬 `http://localhost:4000`, 배포 Render 주소 ([deploy.md](deploy.md) 참고). 프론트에서는 환경 변수로 받아 쓰세요.
- 모든 응답은 JSON (원본 미리보기 제외)
- 에러는 항상 `{ "error": { "code": "...", "message": "..." } }` 형태. `message`는 화면에 그대로 띄워도 되는 한국어 문장이에요.

## 흐름 한눈에

검사는 세 단계예요. 지원자 한 명의 서류를 **묶음(batch)** 으로 올리면 모두 동시에 돌아요.

| 단계 | 내용 | 결과 위치 |
|---|---|---|
| **1차 교차검증** | AI(Gemini)가 서류에서 이름·날짜·성적을 읽고, 코드가 서류끼리 맞춰 봐요. 이력서 졸업일 vs 졸업증명서, 평점 재계산 등 | `GET /api/batches/:batchId` → `crossCheck` |
| **2차 편집 흔적** | 파일 한 장씩 포토샵 등 편집 프로그램으로 고친 흔적을 찾아요 | `GET /api/files/:fileId` → `result.stages.editing` |
| **3차 AI 흔적** | 파일 한 장씩 AI로 만들거나 고친 흔적을 찾아요 | `GET /api/files/:fileId` → `result.stages.ai` |

```
POST /api/sessions                → sessionToken 받기 (로그인 대신)
POST /api/files (최대 5개)         → batchId, 파일별 fileId, status: "queued"
POST /api/files + batchId         → 같은 지원자 묶음에 서류 추가
GET  /api/batches/:batchId (폴링)  → 1차 교차검증 결과 + 파일별 2차 상태
GET  /api/batches                 → 지원자 묶음 목록 (불일치·위조 의심 개수)
GET  /api/files  (1~2초마다)       → 파일별 status: queued → analyzing → completed | failed
                                     (completed 는 서버 검사와 Gemini AI 판독이 모두 끝난 뒤. 보통 5~10초)
GET  /api/files/:fileId           → 2차 판별 상세 (판별, 신뢰도, 설명, 의심 영역)
GET  /api/files/:fileId/content   → 미리보기용 원본
DELETE /api/files/:fileId         → 원본·결과 즉시 삭제
```

서버에 `GEMINI_API_KEY`가 없으면 1차 교차검증만 꺼지고 `crossCheck.status`가 `"unavailable"`로 와요. 2차 판별은 그대로 동작해요.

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

| form-data 필드 | 필수 | 설명 |
|---|---|---|
| `files` | O | 파일 (여러 개면 같은 이름으로 여러 번) |
| `batchId` | | 이미 있는 지원자 묶음에 추가할 때. 없으면 새 묶음을 만들어요 |
| `label` | | 새 묶음 이름 (예: "지원자 김민수"). 최대 100자 |

```ts
const form = new FormData();
for (const f of selectedFiles) form.append("files", f);
form.append("label", "지원자 김민수");          // 새 묶음일 때
// form.append("batchId", batchId);            // 기존 묶음에 추가할 때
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
  "batchId": "9b1f0c4e-2a7d-4c55-9a51-0d3c5f7e8a21",
  "files": [
    {
      "fileId": "44cbace3-ffda-4432-9561-11e300c60c65",
      "batchId": "9b1f0c4e-2a7d-4c55-9a51-0d3c5f7e8a21",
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

네트워크 오류로 업로드 자체가 실패하면 (fetch 예외) 그 파일만 실패로 표시하고 같은 요청을 다시 보내면 돼요 (FEAT-002). 다시 보낼 때 `batchId`를 같이 보내야 같은 묶음에 들어가요. 없는 묶음이나 남의 묶음 `batchId`면 `404 NOT_FOUND`.

## 1차 교차검증 (지원자 묶음)

### `GET /api/batches/:batchId`

`crossCheck.status`가 `"waiting"`이면 1~2초마다 다시 불러요. `"completed"`나 `"unavailable"`이 되면 멈추세요.

```json
{
  "batch": {
    "batchId": "9b1f...",
    "label": "지원자 김민수",
    "createdAt": "2026-12-04T04:40:00.000Z",
    "fileCount": 2,
    "suspectedCount": 1,
    "crossCheckStatus": "completed",
    "mismatchCount": 2,
    "reviewCount": 0
  },
  "files": [ /* FileItem[]: 2차 판별 상태 */ ],
  "crossCheck": {
    "status": "completed",
    "message": null,
    "documents": [
      {
        "fileId": "...", "originalName": "성적증명서.pdf", "status": "completed", "error": null,
        "fields": { "docType": "transcript", "name": "김민수", "education": [ ... ], "transcript": { "gpa": 4.3, "courses": [ ... ] }, ... }
      }
    ],
    "checks": [
      {
        "code": "GRADUATION_DATE",
        "title": "이력서 졸업일과 증명서 졸업일",
        "outcome": "mismatch",
        "method": "comparison",
        "message": "이력서에는 2026-02 졸업, 성적증명서에는 2026-08 졸업으로 적혀 있어요. 단순 오기재인지 지원자에게 확인해 주세요.",
        "evidence": [
          { "fileId": "...", "originalName": "성적증명서.pdf", "label": "성적증명서 졸업일", "value": "멋사대학교 2026-08" },
          { "fileId": "...", "originalName": "이력서.pdf", "label": "이력서 졸업일", "value": "멋사대학교 2026-02" }
        ]
      },
      {
        "code": "GPA_RECALC",
        "title": "성적증명서 평점 다시 계산",
        "outcome": "mismatch",
        "method": "calculation",
        "message": "표기된 평점은 4.30인데, 과목 2개의 성적으로 다시 계산하면 3.75예요. ...",
        "evidence": [ ... ]
      }
    ],
    "summary": { "match": 3, "mismatch": 2, "review": 0, "skipped": 4 },
    "notice": "AI가 서류에서 읽은 값을 코드로 맞춰 본 결과예요. 불일치는 위조 판정이 아니라 ..."
  }
}
```

| `outcome` | 화면 표시 예 | 뜻 |
|---|---|---|
| `mismatch` | 🟡 불일치 · 소명 요청 | 서류끼리 값이 달라요 |
| `review` | 🟠 확인 필요 | 모순은 아니지만 사람이 봐야 해요 (재학 중 정규직 근무, 어학 유효기간 지남) |
| `match` | 🟢 일치 | |
| `skipped` | 회색 · 확인 못함 | 비교할 서류가 부족해요. 접어 두거나 아래에 작게 보여 주세요 |

**어느 것도 "위조"가 아니에요.** 화면에서 "위조"라는 말은 2차·3차 판별에만 쓰세요.

`method`로 근거 태그를 붙여 주세요: `comparison` → "서류 대조", `calculation` → "계산". `documents[].fields`는 **AI가 읽은 값**이라, 화면에 "AI가 읽은 값 · 원본과 확인 필요"로 보여 주면 심사표 AI 활용 항목에 좋아요.

검사 항목 (`code`)

| code | 내용 |
|---|---|
| `NAME_MATCH`, `BIRTH_DATE_MATCH` | 서류마다 이름·생년월일이 같은지 |
| `GRADUATION_DATE`, `GRADUATION_SCHOOL_MISSING` | 이력서 졸업일 vs 졸업·성적증명서 |
| `CAREER_PERIOD`, `CAREER_COMPANY_MISSING` | 이력서 경력 vs 경력증명서 입사·퇴사일 |
| `STUDY_WORK_OVERLAP` | 재학 기간과 정규직 근무가 겹치는지 (review) |
| `LICENSE_DATE`, `LICENSE_MISSING` | 이력서 자격증 취득일 vs 자격증 사본 |
| `LANGUAGE_SCORE`, `LANGUAGE_VALIDITY` | 어학 점수 일치, 응시 2년 지남 (review) |
| `GPA_RECALC` | 과목별 성적으로 평점을 다시 계산해 표기 평점과 비교 |
| `CREDITS_SUM` | 과목 학점 합계 vs 표기 총 학점 (review) |
| `TERM_AFTER_GRADUATION` | 졸업일 뒤 학기 성적이 있는지 |

`documents[].status`가 `failed`면 그 서류는 비교에서 빠지고 `crossCheck.message`에 이유가 나와요. `POST /api/files/:fileId/reanalyze`로 다시 읽을 수 있어요.

### `GET /api/batches`

```json
{ "batches": [ /* batch 요약 (위 batch 와 같은 모양) */ ] }
```

지원자 목록 화면에 `label`, `mismatchCount`(1차), `suspectedCount`(2차)를 같이 보여 주면 돼요.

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
| `completed` | 완료 | `summary: { verdict, riskScore, riskLevel, stages }` |
| `failed` | 실패 | `error: { code, message }` (`ANALYSIS_FAILED`, `ANALYSIS_TIMEOUT`) |

## 결과

### `GET /api/files/:fileId`

```json
{
  "file": { /* FileItem */ },
  "result": {
    "verdict": "suspected",
    "riskScore": 95,
    "riskLevel": "high",
    "confidence": 95,
    "explanations": [
      { "code": "PDF_IMAGE_EDITOR", "stage": "editing", "severity": "high", "source": "metadata", "message": "이미지 편집 프로그램(Adobe Photoshop 25.0)으로 만든 PDF예요. ..." },
      { "code": "PDF_MODIFIED_LATER", "stage": "editing", "severity": "medium", "source": "metadata", "message": "처음 만든 날(2026.02.20 09:00)보다 283일 뒤(...)에 다시 수정됐어요." },
      { "code": "PDF_FONT_MIXED_IN_LINE", "stage": "editing", "severity": "medium", "source": "font", "message": "1쪽의 \"4.30\" 부분만 같은 줄의 다른 글자와 글꼴이 달라요. ..." },
      { "code": "NO_AI_TRACE", "stage": "ai", "severity": "info", "source": "metadata", "message": "AI로 만들었다는 표시를 찾지 못했어요. ..." },
      { "code": "VERIFY_WITH_ISSUER", "stage": "editing", "severity": "info", "source": "metadata", "message": "서류에 발급번호(문서확인번호)가 있으면 ..." }
    ],
    "regions": [
      { "page": 1, "x": 0.3405, "y": 0.2476, "width": 0.0404, "height": 0.0191, "reason": "이 부분만 글꼴(Times-Roman)이 같은 줄의 다른 글자(Helvetica)와 달라요." }
    ],
    "stages": {
      "editing": { "verdict": "suspected", "riskScore": 95, "riskLevel": "high", "confidence": 95, "explanations": [ /* stage: editing 근거만 */ ], "regions": [ /* 의심 영역 */ ] },
      "ai":      { "verdict": "low_risk",  "riskScore": 0,  "riskLevel": "low",  "confidence": 90, "explanations": [ /* stage: ai 근거만 */ ],      "regions": [] }
    },
    "isMock": false,
    "analyzedAt": "2026-12-04T04:30:51.448Z",
    "notice": "이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있어요. 채용 결정은 담당자가 직접 판단해 주세요."
  }
}
```

`result`는 `status`가 `completed`일 때만 있고 나머지는 `null`이에요.

- `verdict`: `"suspected"` → **위조 의심**, `"low_risk"` → **위조 가능성 낮음**. 2차·3차 **종합**이라, 둘 중 하나라도 위조 의심이면 위조 의심이에요.
- **`riskScore`: 위험도 0~100, 높을수록 위험.** 화면에는 이 숫자를 쓰세요. 근거마다 점수를 더한 값이에요 (강한 근거 45, 중간 25, 약한 10, 참고 0). 40 이상이면 위조 의심이라 `verdict` 와 항상 맞아요.
- `riskLevel`: `low`(0~39, 위조 가능성 낮음) · `suspicious`(40~69, 위조 의심) · `high`(70~100, 강한 위조 의심). 색·배지에 쓰세요.
- `confidence`: **쓰지 마세요 (호환용으로만 남김).** "표시된 판정에 대한 확신"이라, 위조 의심 95(가장 위험)와 위조 가능성 낮음 90(가장 안전)이 둘 다 높게 나와 헷갈려요.
- `stages.editing` / `stages.ai`: **2차·3차 단계별 결과.** 화면에서 단계를 나눠 보여 줄 때 쓰세요. 기존 `verdict`·`explanations`·`regions`는 그대로 있어서, 단계 구분 없이 써도 동작해요.
- `explanations`: 항상 1개 이상, 중요한 순서. `stage`로 2차(`editing`)·3차(`ai`)를 구분하고, `severity`로 색을 나누고 `source`로 근거 태그를 붙여 주세요.
  - `source`: `metadata`(생성·수정 기록) · `structure`(파일 내부 구조) · `font`(글꼴) · `exif`(사진 정보) · `ela`(픽셀 분석: 압축 흔적, 복제 영역, 순수 검정 글자) · `ai_vision`(3차 AI 판독, **"AI 판독" 태그로 사람 확인이 필요하다고 표시해 주세요**)
- `notice`: 결과 화면에 항상 보여 주세요 (REQ-003 수용 기준 4)
- `isMock`: 지금은 항상 `false` (실제 분석)
- 목록(`FileItem.summary`)에도 `stages: { editing, ai }`로 단계별 판별이 들어 있어요. 묶음 요약에는 `editingSuspectedCount`, `aiSuspectedCount`가 있어요.

2차·3차 근거 코드

| 단계 | code | 내용 |
|---|---|---|
| 2차 | `PDF_IMAGE_EDITOR`, `PDF_EDITOR_TOOL`, `IMG_EDITOR` | 편집 프로그램(Photoshop, PDF 편집기 등) 기록. 이미지는 XMP 편집 이력까지 봐요 |
| 2차 | `PDF_MODIFIED_LATER`, `PDF_MODIFIED`, `PDF_DATE_INCONSISTENT`, `IMG_MODIFIED_AFTER_CAPTURE` | 생성일과 수정일이 다름 |
| 2차 | `PDF_INCREMENTAL_UPDATE` | 저장 뒤 덧붙여 수정한 이력 |
| 2차 | `PDF_FONT_MIXED_IN_LINE` | 같은 줄에서 일부만 다른 글꼴 (영역 표시) |
| 2차 | `PDF_TEXT_OVERLAP` | 같은 자리에 서로 다른 글자가 겹침. 원래 글자를 가리고 덮어쓴 흔적 (영역 표시) |
| 2차 | `IMG_THUMBNAIL_MISMATCH` | 사진 속 미리보기(썸네일)가 본 이미지와 다름 |
| 2차 | `IMG_ELA_ANOMALY` | JPEG 압축 흔적이 주변과 다른 영역 (보조 지표, 영역 표시). PNG는 `IMG_ELA_SKIPPED` |
| 2차 | `IMG_COPY_MOVE` | 같은 이미지 안에 똑같은 덩어리 두 개 (직인·숫자 복제, 영역 2개 표시). 스캔형 PDF 는 페이지 그림을 꺼내 검사하고 PDF 페이지 좌표로 표시 |
| 2차 | `IMG_PURE_BLACK_TEXT` | 스캔본인데 일부 글자만 노이즈 없는 완전한 검정 (영역 표시). 스캔형 PDF 도 같음 |
| 2차 | `DOCX_TRACKED_CHANGES`, `DOCX_DIFFERENT_EDITOR` 등 | Word 변경 추적, 작성자 ≠ 수정자 |
| 2차 참고 | `IMG_NO_METADATA`, `IMG_DEVICE_INFO`, `PDF_SIGNED`, `PDF_PERMISSION_LOCKED`, `PDF_SCAN_IMAGE_CHECKED` | 메타데이터 없음(메신저 전송 등), 카메라·스캐너 정보, 전자서명, 편집·복사 제한(대학 증명서에 흔함), 스캔 그림 검사 완료. 위조 근거 아님 |
| 3차 | `AI_VISION`, `AI_VISION_TRACE` | **Gemini 가 서류 이미지를 보고 판독한 AI 생성·수정 흔적** (뭉개진 글자, 일부만 다른 글꼴·선명도, 깨진 직인 등). 위치는 `stages.ai.regions` 에 있어요. AI 판단이라 "원본과 직접 확인" 문구가 붙어요 |
| 3차 | `PDF_AI_TOOL`, `IMG_AI_TOOL`, `IMG_AI_MARK` | 파일에 남은 AI 도구 기록, AI 생성 표시(C2PA, SynthID 등) |
| 3차 참고 | `AI_VISION_CLEAR`, `AI_VISION_OFF`, `AI_VISION_FAILED`, `AI_VISION_SKIPPED` | AI 판독 결과 흔적 없음 / 기능 꺼짐(키 없음) / 판독 실패 / Word 라 판독 안 함 |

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

실패한 단계만 다시 돌려요: 2차 판별이 `failed`면 판별을, 1차용 서류 읽기가 `failed`면 읽기를 다시 해요. `202 { file, result: null }` 뒤로 폴링을 다시 시작하세요. 다시 돌릴 게 없으면 `409 NOT_RETRYABLE`.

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
| `EXTRACTION_FAILED`, `EXTRACTION_TIMEOUT` | AI 서류 읽기 실패·시간 초과 (`crossCheck.documents[].error`) |
| `INTERNAL` | 그 밖의 서버 오류 (500) |

서버가 꺼져 있으면 fetch 자체가 예외를 던져요. 이때는 "서버에 연결하지 못했습니다" 화면을 띄우세요 (FEAT-008).
