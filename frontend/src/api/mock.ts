// 백엔드 없이 화면을 시연하기 위한 가짜 데이터 (VITE_USE_MOCK=true)
// 오류 화면 시연: 주소 뒤에 ?mock=list-fail | detail-fail | delete-fail | empty | denied
import type { InspectionFile, InspectionResult, PreviewPage } from '../types/api';
import { ApiError } from './errors';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mockFlag(name: string): boolean {
  return new URLSearchParams(window.location.search).getAll('mock').includes(name);
}

/** 문서처럼 보이는 미리보기 SVG */
function docPreview(title: string, lines: string[], page: number, total: number): PreviewPage {
  const width = 800;
  const height = 1100;
  const body = lines
    .map((l, i) => `<text x="80" y="${330 + i * 56}" font-size="26" fill="#444">${l}</text>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#fff"/>
    <rect x="30" y="30" width="740" height="1040" fill="none" stroke="#ccc" stroke-width="3"/>
    <text x="400" y="200" font-size="52" font-weight="700" text-anchor="middle" fill="#222">${title}</text>
    ${body}
    <text x="520" y="880" font-size="26" fill="#444">발급기관장</text>
    <circle cx="690" cy="870" r="48" fill="none" stroke="#c33" stroke-width="5"/>
    <text x="690" y="880" font-size="24" text-anchor="middle" fill="#c33">직인</text>
    <line x1="460" y1="960" x2="720" y2="960" stroke="#888" stroke-width="2"/>
    <text x="470" y="950" font-size="34" font-style="italic" fill="#333">Kim</text>
    <text x="400" y="1040" font-size="20" text-anchor="middle" fill="#999">${page} / ${total}</text>
  </svg>`;
  return { page, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width, height };
}

const today = new Date().toISOString();
const startedAt = Date.now();
/** 검사 중 파일이 완료로 바뀌기까지 걸리는 시간 (폴링 시연용) */
const PROCESSING_MS = 20_000;

const results: InspectionResult[] = [
  {
    fileId: 'f-001',
    fileName: '학위증명서.pdf',
    fileKind: 'pdf',
    fileSize: 1_240_000,
    uploadedAt: today,
    status: 'completed',
    verdict: 'suspected_forgery',
    confidence: 87,
    explanations: [
      '서명란 주변의 글자 간격과 배경 질감이 문서의 다른 영역과 다르게 나타났습니다.',
      '인장 위치의 픽셀 패턴이 편집된 흔적과 유사합니다.',
      '발급 기관에 원본 여부를 확인하는 것을 권장합니다.',
    ],
    previewPages: [
      docPreview('학 위 증 명 서', ['성명: 홍길동', '학위: 공학사', '전공: 컴퓨터공학'], 1, 2),
      docPreview('학 위 증 명 서', ['위 사람은 본교 소정의 과정을', '이수하였으므로 이를 증명함.'], 2, 2),
    ],
    // 2페이지에 의심 영역이 있으므로 상세 화면은 2페이지를 먼저 연다.
    regions: [
      { page: 2, x: 620, y: 800, width: 140, height: 140, label: '인장' },
      { page: 2, x: 440, y: 900, width: 300, height: 80, label: '서명란' },
    ],
    isMock: true,
  },
  {
    fileId: 'f-002',
    fileName: '자격증_사본.jpg',
    fileKind: 'image',
    fileSize: 830_000,
    uploadedAt: today,
    status: 'completed',
    verdict: 'likely_authentic',
    confidence: 92,
    explanations: [
      '이미지 전반의 압축 흔적이 고르게 분포되어 있습니다.',
      '글자와 배경 경계에서 편집 흔적이 발견되지 않았습니다.',
    ],
    previewPages: [docPreview('자 격 증', ['종목: 정보처리기사', '성명: 홍길동'], 1, 1)],
    regions: [],
    isMock: true,
  },
  {
    fileId: 'f-003',
    fileName: '경력증명서.docx',
    fileKind: 'document',
    fileSize: 52_000,
    uploadedAt: today,
    status: 'processing',
    explanations: [],
    previewPages: [],
    regions: [],
    isMock: true,
  },
  {
    fileId: 'f-004',
    fileName: '재직확인서.pdf',
    fileKind: 'pdf',
    fileSize: 2_100_000,
    uploadedAt: today,
    status: 'failed',
    failureReason: '분석 시간이 60초를 넘어 검사에 실패했습니다. 파일을 다시 업로드해 주세요.',
    explanations: [],
    previewPages: [],
    regions: [],
    isMock: true,
  },
];

/** 시간이 지나면 검사 중 파일을 완료로 바꾼다. 완료 후에는 미리보기 없는 결과를 보여준다. */
function tick(): void {
  const f = results.find((r) => r.fileId === 'f-003');
  if (f && f.status === 'processing' && Date.now() - startedAt > PROCESSING_MS) {
    Object.assign(f, {
      status: 'completed',
      verdict: 'likely_authentic',
      confidence: 74,
      explanations: ['문서 서식과 글꼴이 발급 양식과 일치합니다.'],
    } satisfies Partial<InspectionResult>);
  }
}

function toListItem(r: InspectionResult): InspectionFile {
  const { fileId, fileName, fileKind, fileSize, uploadedAt, status, verdict, confidence, failureReason } = r;
  return { fileId, fileName, fileKind, fileSize, uploadedAt, status, verdict, confidence, failureReason };
}

export async function listFiles(): Promise<InspectionFile[]> {
  await delay(300);
  if (mockFlag('list-fail')) throw new ApiError('NETWORK', '서버에 연결하지 못했습니다.');
  if (mockFlag('empty')) return [];
  tick();
  return results.map(toListItem);
}

export async function getResult(fileId: string): Promise<InspectionResult> {
  await delay(300);
  if (mockFlag('detail-fail')) throw new ApiError('NETWORK', '서버에 연결하지 못했습니다.');
  tick();
  const r = results.find((x) => x.fileId === fileId);
  if (!r || mockFlag('denied')) throw new ApiError('NOT_FOUND', '결과를 찾을 수 없습니다.', 404);
  if (r.status !== 'completed') throw new ApiError('NOT_COMPLETED', '아직 검사가 끝나지 않았습니다.', 409);
  return structuredClone(r);
}

export async function deleteFile(fileId: string): Promise<void> {
  await delay(400);
  if (mockFlag('delete-fail')) throw new ApiError('NETWORK', '서버에 연결하지 못했습니다.');
  const i = results.findIndex((x) => x.fileId === fileId);
  if (i === -1) throw new ApiError('NOT_FOUND', '결과를 찾을 수 없습니다.', 404);
  results.splice(i, 1);
}
