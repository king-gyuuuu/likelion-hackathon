// 백엔드 없이 화면을 시연하기 위한 가짜 서버 (VITE_USE_MOCK=true)
// 응답 모양은 실제 백엔드(docs/api.md)와 똑같다. 메모리에만 있어 새로고침하면 초기화된다.
// 오류 화면 시연: 주소 뒤에 ?mock=list-fail | detail-fail | delete-fail | upload-fail | empty | denied
import type {
  AnalysisResult,
  Finding,
  InspectionStage,
  StageResult,
  SuspiciousRegion,
  Verdict,
  BatchDetailResponse,
  BatchSummary,
  CrossCheckResult,
  FileDetailResponse,
  FileItem,
  FileKind,
  RiskLevel,
  SessionResponse,
  UploadResponse,
} from '../types/api';
import { ApiError } from './errors';

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flag = (name: string) => new URLSearchParams(window.location.search).getAll('mock').includes(name);
const uid = () => Math.random().toString(36).slice(2, 10);
const NOTICE = '이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있어요. 채용 결정은 담당자가 직접 판단해 주세요.';

interface StoredFile {
  item: FileItem;
  result: AnalysisResult | null;
  content: Blob;
}
interface Batch {
  summary: BatchSummary;
  crossCheck: CrossCheckResult;
}
interface Session {
  files: StoredFile[];
  batches: Batch[];
}

const sessions = new Map<string, Session>();

function session(token: string | null): Session {
  const s = token ? sessions.get(token) : undefined;
  if (!s) throw new ApiError('SESSION_REQUIRED', '검사 세션이 없거나 만료됐어요. 새로 시작해서 파일을 다시 올려 주세요.', 401);
  return s;
}

function find(token: string | null, fileId: string): StoredFile {
  const f = session(token).files.find((x) => x.item.fileId === fileId);
  if (!f || flag('denied')) throw new ApiError('NOT_FOUND', '결과가 없거나 이미 삭제됐어요.', 404);
  return f;
}

/** 문서처럼 보이는 미리보기 SVG */
function docSvg(title: string, lines: string[]): Blob {
  const body = lines.map((l, i) => `<text x="80" y="${330 + i * 56}" font-size="26" fill="#444">${l}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100" viewBox="0 0 800 1100">
    <rect width="100%" height="100%" fill="#fff"/>
    <rect x="30" y="30" width="740" height="1040" fill="none" stroke="#ccc" stroke-width="3"/>
    <text x="400" y="200" font-size="52" font-weight="700" text-anchor="middle" fill="#222">${title}</text>
    ${body}
    <text x="520" y="880" font-size="26" fill="#444">발급기관장</text>
    <circle cx="690" cy="870" r="48" fill="none" stroke="#c33" stroke-width="5"/>
    <text x="690" y="880" font-size="24" text-anchor="middle" fill="#c33">직인</text>
    <text x="400" y="1040" font-size="18" text-anchor="middle" fill="#999">예시 문서 (가짜 데이터)</text>
  </svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}

function fileItem(batchId: string, name: string, kind: FileKind, mimeType: string, size: number): FileItem {
  const now = new Date();
  return {
    fileId: uid(),
    batchId,
    originalName: name,
    kind,
    mimeType,
    size,
    uploadedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString(),
    status: 'queued',
    summary: null,
    error: null,
  };
}

/** 가짜 근거. stage를 안 적으면 2차(편집 흔적) 근거로 본다. */
type MockFinding = Omit<Finding, 'stage'> & { stage?: InspectionStage };
interface MockResult {
  /** 2차(편집 프로그램) 판별 */
  verdict: Verdict;
  confidence: number;
  riskScore: number;
  explanations: MockFinding[];
  regions: SuspiciousRegion[];
  /** 3차(AI) 판별. 없으면 위조 가능성 낮음 */
  ai?: {
    verdict: Verdict;
    confidence: number;
    riskScore: number;
    explanations: MockFinding[];
    regions?: SuspiciousRegion[];
  };
}

function riskLevelOf(score: number): RiskLevel {
  if (score >= 70) return 'high';
  if (score >= 40) return 'suspicious';
  return 'low';
}

/** 실제 서버처럼 2차·3차 단계별 결과와 종합 결과를 만든다. */
function complete(f: StoredFile, r: MockResult) {
  const editing: StageResult = {
    verdict: r.verdict,
    confidence: r.confidence,
    riskScore: r.riskScore,
    riskLevel: riskLevelOf(r.riskScore),
    explanations: r.explanations.map((e) => ({ ...e, stage: e.stage ?? 'editing' })),
    regions: r.regions,
  };
  const aiRiskScore = r.ai?.riskScore ?? 0;
  const ai: StageResult = {
    verdict: r.ai?.verdict ?? 'low_risk',
    confidence: r.ai?.confidence ?? 80,
    riskScore: aiRiskScore,
    riskLevel: riskLevelOf(aiRiskScore),
    explanations: (r.ai?.explanations ?? [
      { code: 'AI_NO_TRACE', severity: 'info', source: 'metadata', message: 'AI로 만들거나 고친 흔적을 찾지 못했어요.' },
    ]).map((e) => ({ ...e, stage: 'ai' as const })),
    regions: r.ai?.regions ?? [],
  };
  // 둘 중 하나라도 위조 의심이면 종합도 위조 의심 (shared/api-types.ts 설명과 같게)
  const suspected = editing.verdict === 'suspected' || ai.verdict === 'suspected';
  const verdict: Verdict = suspected ? 'suspected' : 'low_risk';
  const riskScore = Math.max(editing.riskScore, ai.riskScore);
  const confidence = suspected
    ? Math.max(...[editing, ai].filter((s) => s.verdict === 'suspected').map((s) => s.confidence))
    : Math.min(editing.confidence, ai.confidence);
  f.result = {
    verdict,
    riskScore,
    riskLevel: riskLevelOf(riskScore),
    confidence,
    explanations: [...editing.explanations, ...ai.explanations],
    regions: [...editing.regions, ...ai.regions],
    stages: { editing, ai },
    isMock: true,
    analyzedAt: new Date().toISOString(),
    notice: NOTICE,
  };
  f.item.status = 'completed';
  f.item.summary = {
    verdict,
    riskScore,
    riskLevel: riskLevelOf(riskScore),
    confidence,
    stages: { editing: editing.verdict, ai: ai.verdict },
  };
}

function summarize(s: Session, b: Batch): BatchSummary {
  const files = s.files.filter((f) => f.item.batchId === b.summary.batchId);
  return {
    ...b.summary,
    fileCount: files.length,
    suspectedCount: files.filter((f) => f.item.summary?.verdict === 'suspected').length,
    editingSuspectedCount: files.filter((f) => f.item.summary?.stages.editing === 'suspected').length,
    aiSuspectedCount: files.filter((f) => f.item.summary?.stages.ai === 'suspected').length,
    crossCheckStatus: b.crossCheck.status,
    mismatchCount: b.crossCheck.summary.mismatch,
    reviewCount: b.crossCheck.summary.review,
  };
}

/** 새 세션마다 넣어 두는 예시 지원자 묶음 */
function seed(s: Session) {
  const batchId = uid();
  const a = { item: fileItem(batchId, '학위증명서.jpg', 'image', 'image/svg+xml', 1_240_000), result: null, content: docSvg('학 위 증 명 서', ['성명: 홍길동', '학위: 공학사', '졸업일자: 2021년 02월 18일']) } as StoredFile;
  complete(a, {
    verdict: 'suspected',
    confidence: 87,
    riskScore: 87,
    explanations: [
      { code: 'EXIF_IMAGE_EDITOR', severity: 'high', source: 'exif', message: '이미지 편집 프로그램(Adobe Photoshop 25.0)으로 저장한 기록이 있어요.' },
      { code: 'ELA_REGION', severity: 'medium', source: 'ela', message: '졸업일자 부분만 압축 흔적이 주변과 달라요. 덧붙여 고쳤을 수 있어요.' },
      { code: 'VERIFY_WITH_ISSUER', severity: 'info', source: 'metadata', message: '발급번호가 있으면 발급기관 진위확인 페이지에서 원본과 대조해 주세요.' },
    ],
    regions: [{ page: 1, x: 0.09, y: 0.38, width: 0.6, height: 0.06, reason: '이 부분만 압축 흔적이 주변과 달라요.' }],
  });
  const b = { item: fileItem(batchId, '자격증_사본.jpg', 'image', 'image/svg+xml', 830_000), result: null, content: docSvg('자 격 증', ['종목: 정보처리기사', '성명: 홍길동']) } as StoredFile;
  complete(b, {
    verdict: 'low_risk',
    confidence: 90,
    riskScore: 0,
    explanations: [{ code: 'NO_TRACE', severity: 'info', source: 'metadata', message: '편집 흔적을 찾지 못했어요. 다만 메타데이터를 지우거나 출력 후 다시 스캔한 위조는 잡히지 않을 수 있어요.' }],
    regions: [],
  });
  const c = { item: fileItem(batchId, '재직확인서.pdf', 'pdf', 'application/pdf', 2_100_000), result: null, content: new Blob() } as StoredFile;
  c.item.status = 'failed';
  c.item.error = { code: 'ANALYSIS_TIMEOUT', message: '분석이 60초 안에 끝나지 않았어요. 다시 검사하거나 파일을 교체해 주세요.' };
  s.files.push(a, b, c);
  s.batches.push({
    summary: { batchId, label: '예시 지원자 (가짜 데이터)', createdAt: new Date().toISOString(), fileCount: 0, suspectedCount: 0, editingSuspectedCount: 0, aiSuspectedCount: 0, crossCheckStatus: 'completed', mismatchCount: 0, reviewCount: 0 },
    crossCheck: {
      status: 'completed',
      message: null,
      documents: [],
      checks: [
        {
          code: 'GRADUATION_DATE', title: '이력서 졸업일과 증명서 졸업일', outcome: 'mismatch', method: 'comparison',
          message: '이력서에는 2021-02 졸업, 학위증명서에는 2022-02 졸업으로 적혀 있어요. 단순 오기재인지 지원자에게 확인해 주세요.',
          evidence: [
            { fileId: a.item.fileId, originalName: '학위증명서.jpg', label: '증명서 졸업일', value: '멋사대학교 2022-02' },
            { fileId: '', originalName: '이력서.pdf', label: '이력서 졸업일', value: '멋사대학교 2021-02' },
          ],
        },
        {
          code: 'GPA_RECALC', title: '성적증명서 평점 다시 계산', outcome: 'review', method: 'calculation',
          message: '표기된 평점은 3.81인데 과목 성적으로 다시 계산하면 4.25예요. 서류를 확인해 주세요.',
          evidence: [{ fileId: '', originalName: '성적증명서.jpg', label: '표기 평점 / 재계산', value: '3.81 / 4.25' }],
        },
        {
          code: 'NAME_MATCH', title: '서류마다 이름이 같은지', outcome: 'match', method: 'comparison',
          message: '모든 서류의 이름이 홍길동으로 같아요.', evidence: [],
        },
        {
          code: 'LANGUAGE_SCORE', title: '어학 점수 일치', outcome: 'skipped', method: 'comparison',
          message: '어학 성적 서류가 없어 확인하지 못했어요.', evidence: [],
        },
      ],
      summary: { match: 1, mismatch: 1, review: 1, skipped: 1 },
      notice: 'AI가 서류에서 읽은 값을 코드로 맞춰 본 결과예요. 불일치는 위조 판정이 아니라 지원자에게 확인이 필요하다는 뜻이에요.',
    },
  });
}

/* ───────── API ───────── */

export async function createSession(): Promise<SessionResponse> {
  await delay(150);
  const token = 'mock-' + uid();
  const s: Session = { files: [], batches: [] };
  seed(s);
  sessions.set(token, s);
  return { sessionToken: token, expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() };
}

const kindOf = (f: File): FileKind | null =>
  f.type === 'application/pdf' ? 'pdf' : f.type.startsWith('image/') ? 'image' : /\.docx$/i.test(f.name) ? 'document' : null;

export async function uploadFiles(token: string | null, files: File[], batchId: string | null): Promise<UploadResponse> {
  await delay(500);
  if (flag('upload-fail')) throw new ApiError('NETWORK', '서버에 연결하지 못했습니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.');
  const s = session(token);
  let batch = batchId ? s.batches.find((b) => b.summary.batchId === batchId) : undefined;
  if (batchId && !batch) throw new ApiError('NOT_FOUND', '결과가 없거나 이미 삭제됐어요.', 404);
  if (!batch) {
    batch = {
      summary: { batchId: uid(), label: null, createdAt: new Date().toISOString(), fileCount: 0, suspectedCount: 0, editingSuspectedCount: 0, aiSuspectedCount: 0, crossCheckStatus: 'unavailable', mismatchCount: 0, reviewCount: 0 },
      crossCheck: { status: 'unavailable', message: '가짜 데이터 모드에서는 1차 교차검증을 하지 않아요.', documents: [], checks: [], summary: { match: 0, mismatch: 0, review: 0, skipped: 0 }, notice: '' },
    };
    s.batches.push(batch);
  }
  const res: UploadResponse = { batchId: batch.summary.batchId, files: [], rejected: [] };
  for (const f of files) {
    const kind = kindOf(f);
    if (!kind) {
      res.rejected.push({ originalName: f.name, error: { code: 'UNSUPPORTED_TYPE', message: '지원하지 않는 형식이에요. PDF, JPG, PNG, WEBP, Word(.docx) 파일로 교체해 주세요.' } });
      continue;
    }
    const stored: StoredFile = { item: fileItem(batch.summary.batchId, f.name, kind, f.type, f.size), result: null, content: f };
    s.files.push(stored);
    res.files.push({ ...stored.item });
    // 서버처럼 업로드 직후 검사를 시작한다.
    setTimeout(() => (stored.item.status = 'analyzing'), 800);
    setTimeout(() => {
      if (stored.item.status !== 'analyzing') return;
      const suspicious = /위조|수정/.test(f.name);
      complete(stored, suspicious
        ? {
            verdict: 'suspected', confidence: 82, riskScore: 82,
            explanations: [{ code: 'MOCK', severity: 'high', source: 'metadata', message: '가짜 데이터: 파일 이름에 "위조"나 "수정"이 들어 있어 위조 의심으로 표시했어요.' }],
            regions: kind === 'image' ? [{ page: 1, x: 0.3, y: 0.4, width: 0.4, height: 0.08, reason: '가짜 데이터 예시 영역' }] : [],
          }
        : {
            verdict: 'low_risk', confidence: 88, riskScore: 0,
            explanations: [{ code: 'MOCK', severity: 'info', source: 'metadata', message: '가짜 데이터: 실제 분석 없이 위조 가능성 낮음으로 표시했어요.' }],
            regions: [],
          });
    }, 3500);
  }
  return res;
}

export async function listFiles(token: string | null): Promise<FileItem[]> {
  await delay(250);
  if (flag('list-fail')) throw new ApiError('NETWORK', '서버에 연결하지 못했습니다.');
  if (flag('empty')) return [];
  return session(token).files.map((f) => ({ ...f.item }));
}

export async function getFileDetail(token: string | null, fileId: string): Promise<FileDetailResponse> {
  await delay(250);
  if (flag('detail-fail')) throw new ApiError('NETWORK', '서버에 연결하지 못했습니다.');
  const f = find(token, fileId);
  return { file: { ...f.item }, result: f.result ? structuredClone(f.result) : null };
}

export async function getFileContent(token: string | null, fileId: string): Promise<Blob> {
  await delay(150);
  return find(token, fileId).content;
}

export async function reanalyzeFile(token: string | null, fileId: string): Promise<void> {
  await delay(250);
  const f = find(token, fileId);
  if (f.item.status !== 'failed') throw new ApiError('NOT_RETRYABLE', '다시 검사할 항목이 없어요.', 409);
  f.item.status = 'analyzing';
  f.item.error = null;
  setTimeout(() => complete(f, {
    verdict: 'low_risk', confidence: 70, riskScore: 0,
    explanations: [{ code: 'MOCK', severity: 'info', source: 'metadata', message: '가짜 데이터: 다시 검사해 위조 가능성 낮음으로 표시했어요.' }],
    regions: [],
  }), 3000);
}

export async function deleteFile(token: string | null, fileId: string): Promise<void> {
  await delay(350);
  if (flag('delete-fail')) throw new ApiError('DELETE_FAILED', '삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', 500);
  const s = session(token);
  const i = s.files.findIndex((x) => x.item.fileId === fileId);
  if (i === -1) throw new ApiError('NOT_FOUND', '결과가 없거나 이미 삭제됐어요.', 404);
  s.files.splice(i, 1);
}

export async function listBatches(token: string | null): Promise<BatchSummary[]> {
  await delay(200);
  const s = session(token);
  return s.batches.map((b) => summarize(s, b));
}

export async function getBatch(token: string | null, batchId: string): Promise<BatchDetailResponse> {
  await delay(250);
  const s = session(token);
  const b = s.batches.find((x) => x.summary.batchId === batchId);
  if (!b || flag('denied')) throw new ApiError('NOT_FOUND', '결과가 없거나 이미 삭제됐어요.', 404);
  return {
    batch: summarize(s, b),
    files: s.files.filter((f) => f.item.batchId === batchId).map((f) => ({ ...f.item })),
    crossCheck: structuredClone(b.crossCheck),
  };
}
