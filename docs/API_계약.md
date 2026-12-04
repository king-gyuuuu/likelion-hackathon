# API 계약 (초안)

프론트엔드(front2)가 제안한 초안이다. 백엔드와 합의되면 이 문서와
[`frontend/src/types/api.ts`](../frontend/src/types/api.ts)를 함께 고친다.

## 공통

- 기본 경로: `/api`
- 모든 요청은 `X-Session-Token` 헤더에 검사 세션 토큰을 담는다 (업로드 요청 제외).
- 목록은 업로드한 순서대로 반환한다.

## 엔드포인트

| HTTP | URL | 요청 | 성공 응답 |
|---|---|---|---|
| POST | `/api/files` | multipart, 필드 이름 `files` (최대 5개, 파일당 20MB) | `201 UploadResponse` |
| GET | `/api/files` | – | `200 { files: InspectionFile[] }` |
| GET | `/api/files/:fileId/result` | – | `200 InspectionResult` |
| DELETE | `/api/files/:fileId` | – | `204` (검사 중이면 중단 후 원본·결과 삭제) |

## 타입

```ts
type FileStatus = 'pending' | 'processing' | 'completed' | 'failed';
type Verdict = 'suspected_forgery' | 'likely_authentic';
type FileKind = 'image' | 'pdf' | 'document';

interface InspectionFile {
  fileId: string;
  fileName: string;
  fileKind: FileKind;
  fileSize: number;        // 바이트
  uploadedAt: string;      // ISO 8601
  status: FileStatus;
  verdict?: Verdict;       // completed일 때만
  confidence?: number;     // 0~100, completed일 때만
  failureReason?: string;  // failed일 때 안내 문구
}

interface UploadResponse { sessionToken: string; files: InspectionFile[] }

interface PreviewPage { page: number; url: string; width: number; height: number }

// 좌표는 해당 페이지 원본 크기 기준 픽셀. 프론트가 비율로 바꿔 그린다.
interface SuspiciousRegion { page: number; x: number; y: number; width: number; height: number; label?: string }

interface InspectionResult extends InspectionFile {
  explanations: string[];      // 1개 이상
  regions: SuspiciousRegion[]; // 없으면 []
  previewPages: PreviewPage[]; // 만들 수 없으면 []
  isMock?: boolean;            // 모의 결과면 true
}
```

## 오류

```json
{ "error": { "code": "NOT_FOUND", "message": "결과를 찾을 수 없습니다." } }
```

| code | HTTP | 의미 | 프론트엔드 처리 |
|---|---|---|---|
| `NOT_FOUND` | 404 | 결과가 없거나 다른 검사 흐름의 결과 (존재 여부를 숨긴다) | 접근 차단 안내 화면 |
| `SESSION_MISSING` | 401 | 세션 토큰 없음·만료 | 접근 차단 안내 화면 |
| `NOT_COMPLETED` | 409 | 완료되지 않은 파일의 결과 요청 | 검사 미완료 안내 |
| `INTERNAL` | 500 | 그 외 서버 오류 | 오류 안내 + 다시 조회 |

서버에 연결하지 못하면(응답 없음) 프론트엔드는 연결 실패 안내와 재시도 버튼을 보여준다.
