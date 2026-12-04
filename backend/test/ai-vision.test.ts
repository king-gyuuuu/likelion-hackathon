import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { SESSION_HEADER, UPLOAD_LIMITS, type FileDetailResponse } from "../../shared/api-types.js";
import { visionEvidence } from "../src/analysis/ai-vision.js";
import { createApp } from "../src/app.js";
import type { AiTraces, DocumentExtractor, ExtractionOutput } from "../src/extraction/types.js";
import { FileService } from "../src/service.js";
import { Store } from "../src/store.js";
import { certificateJpeg, fields } from "./fixtures.js";

const HIGH: AiTraces = {
  likelihood: "high",
  summary: "이름과 날짜 칸의 글자가 주변과 다르고 직인 테두리 글자가 깨져 있어요.",
  findings: [
    { description: "이름 칸 글자만 선명도가 달라요.", page: 1, box_2d: [500, 300, 560, 700] },
    { description: "직인 테두리 글자가 뭉개져 있어요.", page: 1, box_2d: [700, 750, 880, 900] },
  ],
};
const MEDIUM: AiTraces = {
  likelihood: "medium",
  summary: "직인 모양이 부자연스러워요.",
  findings: [{ description: "직인이 지나치게 매끈해요.", page: 1, box_2d: null }],
};
const NONE: AiTraces = { likelihood: "none", summary: "평범한 증명서예요.", findings: [] };

describe("3차 AI 판독 → 근거·위치", () => {
  it("뚜렷한 근거 여러 개(high)면 강한 의심, 위치를 0~1 비율 좌표로 바꾼다", () => {
    const v = visionEvidence({ enabled: true, status: "completed", aiTraces: HIGH, errorMessage: null });
    expect(v.findings.map((f) => f.code)).toEqual(["AI_VISION", "AI_VISION_TRACE", "AI_VISION_TRACE"]);
    expect(v.findings.every((f) => f.source === "ai_vision")).toBe(true);
    expect(v.findings[0].message).toContain("틀릴 수 있어요");
    expect(v.regions[0]).toMatchObject({ page: 1, x: 0.3, y: 0.5, reason: expect.stringContaining("이름 칸") });
    expect(v.regions[0].width).toBeCloseTo(0.4);
    expect(v.regions[0].height).toBeCloseTo(0.06);
  });

  it("뚜렷한 근거 1개(medium)면 의심, 위치가 없으면 영역은 비운다", () => {
    const v = visionEvidence({ enabled: true, status: "completed", aiTraces: MEDIUM, errorMessage: null });
    expect(v.findings).toHaveLength(1);
    expect(v.findings[0].severity).toBe("high");
    expect(v.regions).toEqual([]);
  });

  it("흔적 없음·기능 꺼짐·실패·Word 는 참고 정보만 남긴다", () => {
    const codes = (x: Parameters<typeof visionEvidence>[0]) => visionEvidence(x).findings.map((f) => [f.code, f.severity]);
    expect(codes({ enabled: true, status: "completed", aiTraces: NONE, errorMessage: null })).toEqual([["AI_VISION_CLEAR", "info"]]);
    expect(codes({ enabled: false, status: "unavailable", aiTraces: null, errorMessage: null })).toEqual([["AI_VISION_OFF", "info"]]);
    expect(codes({ enabled: true, status: "failed", aiTraces: null, errorMessage: "붐벼요." })).toEqual([["AI_VISION_FAILED", "info"]]);
    expect(codes({ enabled: true, status: "completed", aiTraces: null, errorMessage: null })).toEqual([["AI_VISION_SKIPPED", "info"]]);
  });
});

/** 파일 이름별로 정한 AI 판독을 돌려주는 가짜 Gemini. 일부러 늦게 끝나게 해서 기다리는지 본다 */
class FakeVision implements DocumentExtractor {
  constructor(private readonly traces: Record<string, AiTraces | Error>) {}
  async extract({ originalName }: { originalName: string }): Promise<ExtractionOutput> {
    await new Promise((r) => setTimeout(r, 300));
    const t = this.traces[originalName];
    if (t instanceof Error) throw t;
    return { fields: fields({ docType: "license" }), aiTraces: t ?? NONE };
  }
}

const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

async function setup(extractor: DocumentExtractor | null) {
  const dir = await mkdtemp(path.join(tmpdir(), "forgery-vision-"));
  dirs.push(dir);
  const app = createApp({
    service: new FileService(new Store(UPLOAD_LIMITS.retentionMs), { analysisTimeoutMs: 60_000, extractionTimeoutMs: 60_000, extractor }),
    uploadDir: dir,
  });
  const token = (await request(app).post("/api/sessions")).body.sessionToken as string;
  const upload = async (name: string) => {
    const res = await request(app).post("/api/files").set(SESSION_HEADER, token).attach("files", await certificateJpeg({ edited: false }), name);
    return res.body.files[0].fileId as string;
  };
  const detail = async (id: string) =>
    (await request(app).get(`/api/files/${id}`).set(SESSION_HEADER, token)).body as FileDetailResponse;
  const waitDone = async (id: string) => {
    for (let i = 0; i < 100; i++) {
      const d = await detail(id);
      if (d.file.status === "completed" || d.file.status === "failed") return d;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("끝나지 않음");
  };
  return { upload, detail, waitDone };
}

describe("3차 판정에 AI 판독이 들어간다", () => {
  it("AI 판독이 끝나기 전에는 완료로 보이지 않고, 끝나면 3차가 위조 의심 + AI 판독 영역", async () => {
    const { upload, detail, waitDone } = await setup(new FakeVision({ "ai.jpg": HIGH }));
    const id = await upload("ai.jpg");
    await new Promise((r) => setTimeout(r, 150)); // 서버 검사는 끝났지만 AI 판독은 아직
    expect((await detail(id)).file.status).not.toBe("completed");

    const d = await waitDone(id);
    const ai = d.result!.stages.ai;
    expect(ai.verdict).toBe("suspected");
    expect(ai.riskLevel).toBe("high");
    expect(ai.regions).toHaveLength(2);
    expect(d.result!.stages.editing.regions).toEqual([]); // AI 판독 영역은 2차에 섞이지 않는다
    expect(d.result!.verdict).toBe("suspected");
    expect(d.file.summary!.stages.ai).toBe("suspected");
  });

  it("AI 판독이 흔적 없음이면 3차는 낮음이고 판독했다는 설명이 붙는다", async () => {
    const { upload, waitDone } = await setup(new FakeVision({}));
    const d = await waitDone(await upload("clean.jpg"));
    expect(d.result!.stages.ai.verdict).toBe("low_risk");
    expect(d.result!.stages.ai.explanations.map((e) => e.code)).toContain("AI_VISION_CLEAR");
  });

  it("Gemini 가 실패해도 서버 검사로 완료하고 3차에 실패 사실을 적는다", async () => {
    const { upload, waitDone } = await setup(new FakeVision({ "x.jpg": new Error("boom") }));
    const d = await waitDone(await upload("x.jpg"));
    expect(d.file.status).toBe("completed");
    expect(d.result!.stages.ai.explanations.map((e) => e.code)).toContain("AI_VISION_FAILED");
  });

  it("API 키가 없으면 AI 판독이 꺼져 있다고 알린다", async () => {
    const { upload, waitDone } = await setup(null);
    const d = await waitDone(await upload("y.jpg"));
    expect(d.result!.stages.ai.explanations.map((e) => e.code)).toContain("AI_VISION_OFF");
  });
});
