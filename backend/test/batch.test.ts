import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SESSION_HEADER,
  UPLOAD_LIMITS,
  type BatchDetailResponse,
  type ExtractedFields,
} from "../../shared/api-types.js";
import { createApp } from "../src/app.js";
import type { AiTraces, DocumentExtractor, ExtractionOutput } from "../src/extraction/types.js";
import { FileService } from "../src/service.js";
import { Store } from "../src/store.js";
import { certificateJpeg, fields, transcriptPdf } from "./fixtures.js";

/** Gemini 대신 파일 이름으로 정해 둔 값을 돌려주는 가짜 추출기 (API 키·비용 없이 테스트) */
class FakeExtractor implements DocumentExtractor {
  constructor(
    private readonly byName: Record<string, ExtractedFields | Error>,
    private readonly traces: Record<string, AiTraces> = {},
  ) {}
  async extract({ originalName }: { originalName: string }): Promise<ExtractionOutput> {
    const v = this.byName[originalName];
    if (!v) throw new Error(`unknown ${originalName}`);
    if (v instanceof Error) throw v;
    await new Promise((r) => setTimeout(r, 20));
    return { fields: v, aiTraces: this.traces[originalName] ?? { likelihood: "none", summary: "흔적 없음.", findings: [] } };
  }
}

const RESUME = fields({
  docType: "resume",
  education: [{ school: "멋사대학교", major: "컴퓨터공학", admissionDate: "2021-03", graduationDate: "2026-02", status: "졸업" }],
});
const TRANSCRIPT = fields({
  docType: "transcript",
  education: [{ school: "멋사대학교", major: "컴퓨터공학", admissionDate: "2021-03", graduationDate: "2026-08", status: "졸업" }],
  transcript: {
    gpa: 4.3,
    gpaScale: 4.5,
    totalCredits: 6,
    courses: [
      { year: 2024, term: "1", name: "자료구조", credits: 3, grade: "B+" },
      { year: 2024, term: "2", name: "운영체제", credits: 3, grade: "A0" },
    ],
  },
});

let uploadDir: string;
let token: string;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  uploadDir = await mkdtemp(path.join(tmpdir(), "forgery-batch-"));
  const service = new FileService(new Store(UPLOAD_LIMITS.retentionMs), {
    analysisTimeoutMs: 60_000,
    extractionTimeoutMs: 60_000,
    extractor: new FakeExtractor({
      "이력서.jpg": RESUME,
      "성적증명서.pdf": TRANSCRIPT,
      "깨진.jpg": new Error("boom"),
    }),
  });
  app = createApp({ service, uploadDir });
  token = (await request(app).post("/api/sessions")).body.sessionToken;
});

afterAll(async () => {
  await rm(uploadDir, { recursive: true, force: true });
});

async function waitBatch(batchId: string): Promise<BatchDetailResponse> {
  for (let i = 0; i < 100; i++) {
    const res = await request(app).get(`/api/batches/${batchId}`).set(SESSION_HEADER, token).expect(200);
    const body = res.body as BatchDetailResponse;
    const filesDone = body.files.every((f) => f.status === "completed" || f.status === "failed");
    if (body.crossCheck.status === "completed" && filesDone) return body;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("교차검증이 끝나지 않음");
}

describe("지원자 묶음 교차검증", () => {
  it("나눠 올린 이력서와 성적증명서를 한 묶음으로 대조한다", async () => {
    const first = await request(app)
      .post("/api/files")
      .set(SESSION_HEADER, token)
      .field("label", "지원자 김민수")
      .attach("files", await certificateJpeg({ edited: false }), "이력서.jpg")
      .expect(201);
    const batchId = first.body.batchId as string;
    expect(first.body.files[0].batchId).toBe(batchId);

    // 같은 묶음에 성적증명서 추가
    await request(app)
      .post("/api/files")
      .set(SESSION_HEADER, token)
      .field("batchId", batchId)
      .attach("files", await transcriptPdf({ forged: true }), "성적증명서.pdf")
      .expect(201);

    const detail = await waitBatch(batchId);
    expect(detail.batch.label).toBe("지원자 김민수");
    expect(detail.batch.fileCount).toBe(2);
    expect(detail.files.map((f) => f.originalName)).toEqual(["이력서.jpg", "성적증명서.pdf"]);

    const outcome = (code: string) => detail.crossCheck.checks.find((c) => c.code === code)?.outcome;
    expect(outcome("GRADUATION_DATE")).toBe("mismatch"); // 2026-02 vs 2026-08
    expect(outcome("GPA_RECALC")).toBe("mismatch"); // 표기 4.30, 계산 3.75
    expect(detail.crossCheck.summary.mismatch).toBeGreaterThanOrEqual(2);
    expect(detail.batch.mismatchCount).toBe(detail.crossCheck.summary.mismatch);
    // 2차 판별: 위조 PDF 는 위조 의심
    expect(detail.batch.suspectedCount).toBe(1);
    expect(detail.crossCheck.documents.every((d) => d.status === "completed")).toBe(true);

    const list = await request(app).get("/api/batches").set(SESSION_HEADER, token).expect(200);
    expect(list.body.batches.map((b: { batchId: string }) => b.batchId)).toContain(batchId);
  });

  it("서류 읽기에 실패한 파일은 비교에서 빠지고 이유를 알려 준다", async () => {
    const up = await request(app)
      .post("/api/files")
      .set(SESSION_HEADER, token)
      .attach("files", await certificateJpeg({ edited: true }), "깨진.jpg")
      .expect(201);
    const detail = await waitBatch(up.body.batchId);
    expect(detail.crossCheck.documents[0].status).toBe("failed");
    expect(detail.crossCheck.documents[0].error?.code).toBe("EXTRACTION_FAILED");
    expect(detail.crossCheck.message).toContain("1개 서류");

    // 실패한 서류 읽기만 다시 시도할 수 있다
    await request(app)
      .post(`/api/files/${up.body.files[0].fileId}/reanalyze`)
      .set(SESSION_HEADER, token)
      .expect(202);
  });

  it("다른 세션의 묶음은 조회도, 파일 추가도 안 된다", async () => {
    const up = await request(app)
      .post("/api/files")
      .set(SESSION_HEADER, token)
      .attach("files", await transcriptPdf({ forged: false }), "성적증명서.pdf")
      .expect(201);
    const stranger = (await request(app).post("/api/sessions")).body.sessionToken;
    await request(app).get(`/api/batches/${up.body.batchId}`).set(SESSION_HEADER, stranger).expect(404);
    await request(app)
      .post("/api/files")
      .set(SESSION_HEADER, stranger)
      .field("batchId", up.body.batchId)
      .attach("files", await certificateJpeg({ edited: false }), "x.jpg")
      .expect(404);
  });
});

describe("API 키가 없을 때", () => {
  it("교차검증은 unavailable 로 알리고 위조 판별은 그대로 한다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "forgery-nokey-"));
    const noKeyApp = createApp({
      service: new FileService(new Store(UPLOAD_LIMITS.retentionMs), {
        analysisTimeoutMs: 60_000,
        extractionTimeoutMs: 60_000,
        extractor: null,
      }),
      uploadDir: dir,
    });
    const t = (await request(noKeyApp).post("/api/sessions")).body.sessionToken;
    const up = await request(noKeyApp)
      .post("/api/files")
      .set(SESSION_HEADER, t)
      .attach("files", await transcriptPdf({ forged: true }), "a.pdf")
      .expect(201);
    let detail: BatchDetailResponse | undefined;
    for (let i = 0; i < 100; i++) {
      detail = (await request(noKeyApp).get(`/api/batches/${up.body.batchId}`).set(SESSION_HEADER, t)).body;
      if (detail!.files[0].status === "completed") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(detail!.crossCheck.status).toBe("unavailable");
    expect(detail!.crossCheck.message).toContain("GEMINI_API_KEY");
    expect(detail!.files[0].summary?.verdict).toBe("suspected");
    await rm(dir, { recursive: true, force: true });
  });
});
