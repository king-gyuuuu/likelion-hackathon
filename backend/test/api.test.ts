import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  SESSION_HEADER,
  UPLOAD_LIMITS,
  type FileDetailResponse,
  type FileItem,
  type UploadResponse,
} from "../../shared/api-types.js";
import { createApp } from "../src/app.js";
import { FileService } from "../src/service.js";
import { Store } from "../src/store.js";
import { careerDocx, certificateJpeg, transcriptPdf } from "./fixtures.js";

let uploadDir: string;
let app: ReturnType<typeof createApp>;
let service: FileService;

beforeAll(async () => {
  uploadDir = await mkdtemp(path.join(tmpdir(), "forgery-test-"));
  service = new FileService(new Store(UPLOAD_LIMITS.retentionMs), {
    analysisTimeoutMs: 60_000,
    extractionTimeoutMs: 60_000,
    extractor: null,
  });
  app = createApp({ service, uploadDir });
});

afterAll(async () => {
  await rm(uploadDir, { recursive: true, force: true });
});

async function newSession(): Promise<string> {
  const res = await request(app).post("/api/sessions").expect(201);
  return res.body.sessionToken;
}

async function uploadFiles(token: string, files: { buf: Buffer; name: string }[]) {
  let req = request(app).post("/api/files").set(SESSION_HEADER, token);
  for (const f of files) req = req.attach("files", f.buf, f.name);
  return req;
}

async function waitDone(token: string, fileId: string): Promise<FileDetailResponse> {
  for (let i = 0; i < 100; i++) {
    const res = await request(app).get(`/api/files/${fileId}`).set(SESSION_HEADER, token).expect(200);
    const body = res.body as FileDetailResponse;
    if (body.file.status === "completed" || body.file.status === "failed") return body;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("분석이 끝나지 않음");
}

describe("세션", () => {
  it("세션 토큰 없이 파일 API를 부르면 401", async () => {
    const res = await request(app).get("/api/files").expect(401);
    expect(res.body.error.code).toBe("SESSION_REQUIRED");
  });
});

describe("업로드 검증", () => {
  it("한글 파일명을 그대로 보존하고 파일별 식별자와 시작 상태를 준다", async () => {
    const token = await newSession();
    const res = await uploadFiles(token, [{ buf: await transcriptPdf({ forged: false }), name: "성적증명서.pdf" }]);
    expect(res.status).toBe(201);
    const body = res.body as UploadResponse;
    expect(body.files).toHaveLength(1);
    expect(body.files[0].originalName).toBe("성적증명서.pdf");
    expect(body.files[0].fileId).toMatch(/[0-9a-f-]{36}/);
    expect(body.files[0].status).toBe("queued");
    expect(body.files[0].kind).toBe("pdf");
  });

  it("6개를 올리면 전체 요청을 막는다", async () => {
    const token = await newSession();
    const files = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => ({ buf: Buffer.from(`%PDF-${i}`), name: `${i}.pdf` })),
    );
    const res = await uploadFiles(token, files);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("TOO_MANY_FILES");
  });

  it("지원하지 않는 형식·빈 파일·암호 PDF는 그 파일만 제외하고 나머지는 검사한다", async () => {
    const token = await newSession();
    const res = await uploadFiles(token, [
      { buf: Buffer.from("hello"), name: "memo.txt" },
      { buf: Buffer.alloc(0), name: "empty.pdf" },
      { buf: await readFile(new URL("./fixtures/password-required.pdf", import.meta.url)), name: "locked.pdf" },
      { buf: await certificateJpeg({ edited: false }), name: "자격증.jpg" },
    ]);
    expect(res.status).toBe(201);
    const body = res.body as UploadResponse;
    expect(body.files.map((f) => f.originalName)).toEqual(["자격증.jpg"]);
    const codes = Object.fromEntries(body.rejected.map((r) => [r.originalName, r.error.code]));
    expect(codes).toEqual({
      "memo.txt": "UNSUPPORTED_TYPE",
      "empty.pdf": "EMPTY_FILE",
      "locked.pdf": "ENCRYPTED_PDF",
    });
  });

  it("모두 거부되면 422", async () => {
    const token = await newSession();
    const res = await uploadFiles(token, [{ buf: Buffer.from("hello"), name: "memo.txt" }]);
    expect(res.status).toBe(422);
    expect(res.body.files).toEqual([]);
  });

  it("같은 파일을 두 번 고르면 한 번만 검사한다", async () => {
    const token = await newSession();
    const buf = await certificateJpeg({ edited: false });
    const res = await uploadFiles(token, [
      { buf, name: "a.jpg" },
      { buf, name: "b.jpg" },
    ]);
    const body = res.body as UploadResponse;
    expect(body.files).toHaveLength(1);
    expect(body.rejected[0].error.code).toBe("DUPLICATE_FILE");
  });
});

describe("위조 판별", () => {
  it("정상 성적증명서 PDF는 위조 가능성 낮음", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await transcriptPdf({ forged: false }), name: "정상.pdf" }]);
    const done = await waitDone(token, up.body.files[0].fileId);
    expect(done.file.status).toBe("completed");
    expect(done.result!.verdict).toBe("low_risk");
    expect(done.result!.confidence).toBeGreaterThanOrEqual(0);
    expect(done.result!.confidence).toBeLessThanOrEqual(100);
    expect(done.result!.explanations.length).toBeGreaterThan(0);
    expect(done.result!.regions).toEqual([]);
    expect(done.result!.isMock).toBe(false);
  });

  it("평점만 다른 글꼴로 고치고 포토샵 기록이 남은 PDF는 위조 의심 + 의심 영역", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await transcriptPdf({ forged: true }), name: "위조.pdf" }]);
    const done = await waitDone(token, up.body.files[0].fileId);
    const result = done.result!;
    expect(result.verdict).toBe("suspected");
    const codes = result.explanations.map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(["PDF_IMAGE_EDITOR", "PDF_MODIFIED_LATER", "PDF_FONT_MIXED_IN_LINE"]));
    expect(result.regions).toHaveLength(1);
    const r = result.regions[0];
    expect(r.page).toBe(1);
    // 평점 "4.30" 은 x=205/595 ≈ 0.34, 위에서 (842-620)/842 ≈ 0.26 근처
    expect(r.x).toBeGreaterThan(0.3);
    expect(r.x).toBeLessThan(0.4);
    expect(r.y).toBeGreaterThan(0.22);
    expect(r.y).toBeLessThan(0.28);
  });

  it("편집 프로그램 기록이 있는 자격증 사진은 위조 의심", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await certificateJpeg({ edited: true }), name: "자격증.jpg" }]);
    const done = await waitDone(token, up.body.files[0].fileId);
    expect(done.result!.verdict).toBe("suspected");
    expect(done.result!.explanations.map((e) => e.code)).toContain("IMG_EDITOR");
  });

  it("정상 자격증 사진은 위조 가능성 낮음", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await certificateJpeg({ edited: false }), name: "자격증.jpg" }]);
    const done = await waitDone(token, up.body.files[0].fileId);
    expect(done.result!.verdict).toBe("low_risk");
  });

  it("변경 추적과 다른 수정자가 남은 Word 경력증명서는 위조 의심", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [
      { buf: await careerDocx({ tampered: true }), name: "경력.docx" },
      { buf: await careerDocx({ tampered: false }), name: "경력_원본.docx" },
    ]);
    const [tampered, clean] = await Promise.all(up.body.files.map((f: FileItem) => waitDone(token, f.fileId)));
    expect(tampered.result!.verdict).toBe("suspected");
    expect(clean.result!.verdict).toBe("low_risk");
  });

  it("목록은 업로드 순서대로 상태와 요약을 보여 준다", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [
      { buf: await transcriptPdf({ forged: true }), name: "1.pdf" },
      { buf: await certificateJpeg({ edited: false }), name: "2.jpg" },
    ]);
    await Promise.all(up.body.files.map((f: FileItem) => waitDone(token, f.fileId)));
    const res = await request(app).get("/api/files").set(SESSION_HEADER, token).expect(200);
    expect(res.body.files.map((f: FileItem) => [f.originalName, f.status, f.summary?.verdict])).toEqual([
      ["1.pdf", "completed", "suspected"],
      ["2.jpg", "completed", "low_risk"],
    ]);
    expect(res.body.files[0].summary.riskLevel).toBe("high");
    expect(res.body.files[1].summary.riskScore).toBe(0);
  });
});

describe("결과 접근 보호와 삭제", () => {
  it("다른 세션의 파일은 존재하지 않는 것처럼 404", async () => {
    const owner = await newSession();
    const stranger = await newSession();
    const up = await uploadFiles(owner, [{ buf: await transcriptPdf({ forged: false }), name: "a.pdf" }]);
    const id = up.body.files[0].fileId;
    for (const p of [`/api/files/${id}`, `/api/files/${id}/result`, `/api/files/${id}/content`]) {
      const res = await request(app).get(p).set(SESSION_HEADER, stranger);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
    }
    await request(app).delete(`/api/files/${id}`).set(SESSION_HEADER, stranger).expect(404);
  });

  it("원본 미리보기를 내려 준다", async () => {
    const token = await newSession();
    const buf = await certificateJpeg({ edited: false });
    const up = await uploadFiles(token, [{ buf, name: "자격증.jpg" }]);
    const res = await request(app)
      .get(`/api/files/${up.body.files[0].fileId}/content`)
      .set(SESSION_HEADER, token)
      .expect(200);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(Buffer.compare(res.body as Buffer, buf)).toBe(0);
  });

  it("삭제하면 원본 파일과 결과가 모두 사라진다", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await transcriptPdf({ forged: false }), name: "a.pdf" }]);
    const id = up.body.files[0].fileId;
    await waitDone(token, id);
    expect(await readdir(uploadDir)).toContain(id);

    await request(app).delete(`/api/files/${id}`).set(SESSION_HEADER, token).expect(204);
    expect(await readdir(uploadDir)).not.toContain(id);
    await request(app).get(`/api/files/${id}`).set(SESSION_HEADER, token).expect(404);
    const list = await request(app).get("/api/files").set(SESSION_HEADER, token);
    expect(list.body.files).toEqual([]);
  });

  it("업로드 24시간이 지난 파일은 정리 작업이 지운다", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await certificateJpeg({ edited: true }), name: "old.jpg" }]);
    const id = up.body.files[0].fileId;
    await waitDone(token, id);
    const later = new Date(Date.now() + UPLOAD_LIMITS.retentionMs + 1000);
    expect(await service.cleanupExpired(later)).toBeGreaterThanOrEqual(1);
    expect(await readdir(uploadDir)).not.toContain(id);
  });

  it("완료된 파일은 재검사를 거부한다", async () => {
    const token = await newSession();
    const up = await uploadFiles(token, [{ buf: await certificateJpeg({ edited: false }), name: "x.jpg" }]);
    const id = up.body.files[0].fileId;
    await waitDone(token, id);
    const res = await request(app).post(`/api/files/${id}/reanalyze`).set(SESSION_HEADER, token).expect(409);
    expect(res.body.error.code).toBe("NOT_RETRYABLE");
  });
});
