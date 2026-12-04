// 개발 문서 화면에 보여줄 문서 내용 (FEAT-009, SPEC-006, SPEC-007)
// 원본: docs/ 폴더의 마크다운 파일. 내용이 바뀌면 이 파일도 함께 고친다.

export type Block =
  | { type: 'p'; text: string }
  | { type: 'list'; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'pre'; text: string };

export interface DocSection {
  id: string;
  title: string;
  blocks: Block[];
  children?: DocSection[];
}

export interface DevDoc {
  key: 'prd' | 'spec' | 'wireframe';
  tab: string;
  title: string;
  description: string;
  fileName: string;
  updatedAt: string;
  sections: DocSection[];
}

const p = (text: string): Block => ({ type: 'p', text });
const list = (...items: string[]): Block => ({ type: 'list', items });

const API_TABLE: Block = {
  type: 'table',
  head: ['구분', '요청', '응답'],
  rows: [
    ['업로드', '파일 목록', '파일 식별자, 시작 상태'],
    ['상태 조회', '파일 식별자', '파일별 검사 상태'],
    ['결과 조회', '파일 식별자', '결과 유형, 위험도, 설명'],
  ],
};

const prd: DevDoc = {
  key: 'prd',
  tab: '제품 요구사항',
  title: '제품 요구사항 문서',
  description: '채용 자료 위조 검사 서비스의 목표와 구현 범위를 정리한 문서',
  fileName: 'docs/제품_요구사항.md',
  updatedAt: '2026.12.04',
  sections: [
    {
      id: 'prd-goal',
      title: '1. 제품 목표',
      blocks: [
        p('채용 공고자가 제출받은 이미지와 문서의 위조 가능성을 로그인 없이 빠르게 확인하도록 돕는다.'),
        p('결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있다.'),
      ],
      children: [
        {
          id: 'prd-users',
          title: '1.1 대상 사용자',
          blocks: [list('채용 공고자', '채용 담당자', '사업 담당자')],
        },
        {
          id: 'prd-value',
          title: '1.2 핵심 가치',
          blocks: [
            list(
              '수작업으로 자료를 하나씩 확인하는 부담을 줄인다.',
              '담당자 경험과 무관하게 일관된 참고 결과를 제공한다.',
              '로그인 없이 첫 업로드부터 결과 확인까지 3분 이내에 끝낸다.',
            ),
          ],
        },
      ],
    },
    {
      id: 'prd-scope',
      title: '2. 필수 구현 범위 (4시간 해커톤)',
      blocks: [
        list(
          '파일 업로드: 이미지·PDF·문서, 한 번에 5개 이하, 파일당 20MB 이하',
          '파일별 검사 상태 조회: 대기, 검사 중, 완료, 실패',
          '결과 조회: 위조 의심 여부, 위험도 점수, 판별 설명',
          '의심 영역 미리보기 강조와 연결 오류 재시도 안내',
        ),
      ],
    },
    {
      id: 'prd-api',
      title: '3. API 계약',
      blocks: [API_TABLE, p('프론트엔드와 백엔드는 동일한 TypeScript 요청·응답 및 오류 형식을 사용한다.')],
    },
    {
      id: 'prd-screens',
      title: '4. 화면 구성 (와이어프레임)',
      blocks: [
        p('업로드 → 검사 진행 → 결과 목록 → 결과 상세 순서로 구성한다.'),
        p('완성된 시각 디자인 체계는 필수 범위에서 제외한다.'),
      ],
    },
    {
      id: 'prd-out',
      title: '5. 제외 범위',
      blocks: [
        list(
          '계정 생성, 계정별 이력, 영구 보관함',
          '파일 간 진위 비교, 결과 내보내기, 운영 배포 가이드',
          '정교한 분석 모델 학습',
        ),
        p('업로드 자료는 24시간 후 자동 삭제한다.'),
      ],
    },
  ],
};

const spec: DevDoc = {
  key: 'spec',
  tab: '기능 명세서',
  title: '기능 명세서',
  description: '기능별 입력·출력·예외 조건과 프론트엔드·백엔드 API 계약',
  fileName: 'docs/기능_명세서.md',
  updatedAt: '2026.12.04',
  sections: [
    {
      id: 'spec-upload',
      title: 'REQ-001 파일 업로드와 입력 검증',
      blocks: [
        list(
          '파일 선택 또는 끌어 놓기로 업로드하고 파일 이름과 파일별 업로드 상태를 표시한다.',
          '지원하지 않는 형식·개수 초과·빈 파일·암호화된 PDF는 검사를 시작하지 않고 수정 방법을 안내한다.',
          '업로드 응답에는 파일별 식별자와 처리 시작 상태가 포함된다.',
          '네트워크 오류가 난 파일만 실패로 표시하고 그 파일만 다시 시도할 수 있다.',
        ),
      ],
    },
    {
      id: 'spec-analyze',
      title: 'REQ-002 위조 판별 처리',
      blocks: [
        list(
          '파일별 상태: 처리 중 · 완료 · 실패',
          "완료 결과: '위조 의심' 또는 '위조 가능성 낮음' + 0~100 위험도 + 설명 1개 이상",
          '60초 안에 끝나지 않으면 실패로 처리하고 재시도 또는 파일 교체를 안내한다.',
          '실제 분석 연동이 불가능하면 모의 결과를 쓰고 모의 결과임을 표시한다.',
        ),
      ],
    },
    {
      id: 'spec-result',
      title: 'REQ-003 검사 결과와 근거 표시',
      blocks: [
        list(
          '결과 상세에서 2차 편집 프로그램 흔적과 3차 AI 생성·수정 흔적을 나누어 각각 판별·위험도·설명을 표시한다.',
          '의심 영역 좌표가 있으면 미리보기 위에 강조한다. 여러 페이지 문서는 해당 페이지를 연다.',
          '의심 영역이 없거나 미리보기를 만들 수 없어도 결과 유형과 설명은 표시한다.',
          '법적 진위 판정이 아니라는 안내를 결과 화면에 표시한다.',
        ),
      ],
    },
    {
      id: 'spec-list',
      title: 'REQ-004 일괄 검사와 결과 목록',
      blocks: [
        list(
          '파일은 각각 독립적으로 처리하며 한 파일의 실패가 다른 파일에 영향을 주지 않는다.',
          '목록은 업로드 순서대로 대기·검사 중·완료·실패를 구분해 표시한다.',
          '완료된 파일에는 파일명·이진 결과·위험도를 표시하고, 선택하면 상세 결과로 이동한다.',
        ),
      ],
    },
    {
      id: 'spec-error',
      title: 'REQ-005 연결 오류 처리',
      blocks: [
        list(
          '백엔드가 응답하지 않으면 빈 화면 대신 연결 실패 안내와 재시도 버튼을 표시한다.',
          '프론트엔드는 처리 중인 파일의 상태를 주기적으로(3초) 다시 조회한다.',
        ),
      ],
    },
    {
      id: 'spec-privacy',
      title: 'REQ-007 검사 자료 정리와 접근 보호',
      blocks: [
        list(
          '목록에서 삭제하면 서버 원본과 결과를 즉시 삭제하고, 검사 중이면 중단한다.',
          '삭제가 실패하면 성공처럼 보이지 않게 실패 안내를 표시한다.',
          '로그인 없는 검사 흐름은 검사 세션 토큰으로 구분한다.',
          '다른 흐름의 결과를 조회하면 존재 여부를 숨기고 접근 차단 안내를 표시한다.',
        ),
      ],
    },
    {
      id: 'spec-api',
      title: 'API 계약 상세',
      blocks: [
        p('원문은 docs/api.md, 공통 타입은 shared/api-types.ts 하나를 프론트·백엔드가 같이 쓴다.'),
        p('세션 발급(POST /api/sessions)을 제외한 모든 요청은 X-Session-Token 헤더에 서버가 발급한 토큰을 담는다.'),
        {
          type: 'table',
          head: ['HTTP', 'URL', '성공 응답'],
          rows: [
            ['POST', '/api/sessions', '201 { sessionToken, expiresAt }'],
            ['POST', '/api/files', '201 { batchId, files: FileItem[], rejected } (업로드 즉시 검사 시작)'],
            ['GET', '/api/files', '200 { files: FileItem[] } (1~2초마다 폴링)'],
            ['GET', '/api/files/:fileId', '200 { file, result }'],
            ['GET', '/api/files/:fileId/content', '200 원본 파일 (미리보기)'],
            ['POST', '/api/files/:fileId/reanalyze', '202 (실패한 검사 다시 실행)'],
            ['DELETE', '/api/files/:fileId', '204 (본문 없음)'],
            ['GET', '/api/batches/:batchId', '200 { batch, files, crossCheck } (1차 교차검증)'],
          ],
        },
        {
          type: 'table',
          head: ['오류 코드', 'HTTP', '프론트엔드 처리'],
          rows: [
            ['NOT_FOUND', '404', '접근 차단 안내 화면'],
            ['SESSION_REQUIRED', '401', '결과 화면은 접근 차단, 업로드는 새 세션으로 다시 시도'],
            ['DELETE_FAILED', '500', '삭제 실패 모달 (성공처럼 보이지 않게)'],
            ['서버 연결 실패', '-', '연결 실패 안내와 재시도 버튼'],
          ],
        },
        { type: 'pre', text: '// 오류 응답 형식\n{ "error": { "code": "NOT_FOUND", "message": "결과가 없거나 이미 삭제됐어요." } }' },
      ],
    },
  ],
};

const wireframe: DevDoc = {
  key: 'wireframe',
  tab: '와이어프레임',
  title: '와이어프레임',
  description: '업로드부터 결과 상세까지 핵심 화면의 배치',
  fileName: 'docs/와이어프레임.md',
  updatedAt: '2026.12.04',
  sections: [
    {
      id: 'wf-upload',
      title: '1. 업로드 화면',
      blocks: [
        {
          type: 'pre',
          text: `┌ 위조 검사 ─────────────────────────── 개발 문서 ┐
│ 메뉴     │ 파일 업로드                           │
│ 업로드   │ 이미지·문서·PDF 최대 5개, 파일당 20MB  │
│ 검사 진행│ ┌───────────────────────────────────┐ │
│ 결과 목록│ │ 파일을 선택하거나 끌어 놓으세요   │ │
│ 개발 문서│ │ [파일 선택]                       │ │
│          │ └───────────────────────────────────┘ │
│          │ 업로드 목록                           │
│          │ 학위증명서.pdf              [업로드됨]│
└──────────┴───────────────────────────────────────┘`,
        },
      ],
    },
    {
      id: 'wf-progress',
      title: '2. 검사 진행 화면',
      blocks: [
        {
          type: 'pre',
          text: `│ 검사 진행                                       │
│ 학위증명서.pdf        ▓▓▓▓▓▓░░░░     [검사 중]  │
│ 자격증_사본.jpg                       [완료]    │
│ 재직확인서.pdf   검사에 실패했습니다  [실패]    │
│                                 [결과 목록 보기]│`,
        },
      ],
    },
    {
      id: 'wf-list',
      title: '3. 결과 목록 화면',
      blocks: [
        {
          type: 'pre',
          text: `│ 검사 결과 목록                       [새로고침] │
│ ┌ 법적 진위 판정 아님 · 24시간 후 자동 삭제 ┐  │
│ [전체 4개] [위조 의심 1개] [검사 중 1개] [실패 1개]│
│ (전체) (완료) (검사 중) (실패)                  │
│ 학위증명서.pdf  2차 의심 · 3차 낮음  위험도 87 │
│ 경력증명서.docx  결과 대기 중       검사 중 [삭제]│`,
        },
      ],
    },
    {
      id: 'wf-detail',
      title: '4. 결과 상세 화면',
      blocks: [
        {
          type: 'pre',
          text: `│ 검사 결과 상세                                  │
│ 학위증명서.pdf · PDF · 2025.07.10          완료 │
│ 주의 안내: 법적 진위 판정이 아닙니다            │
│ ┌ 2차 편집 흔적 ──────┐ ┌ 3차 AI 흔적 ────────┐ │
│ │ 미리보기 · 붉은 테두리│ │ 위조 가능성 낮음     │ │
│ │ 위조 의심 · 위험도 87│ │ 위험도 0 / 100       │ │
│ │ 판별 설명 ...       │ │ 판별 설명 ...       │ │
│ └─────────────────────┘ └─────────────────────┘ │
│ 검사 자료 목록으로                              │`,
        },
      ],
    },
  ],
};

export const DEV_DOCS: DevDoc[] = [prd, spec, wireframe];
