import { describe, expect, it } from "vitest";
import type { AnalysisResult, FileKind } from "../../shared/api-types.js";
import { analyze } from "../src/analysis/index.js";
import {
  aiToolJpeg,
  certificateJpeg,
  coveredTranscriptPdf,
  jpegWithThumbnail,
  scannedPng,
  stampedCertificateJpeg,
  transcriptPdf,
} from "./fixtures.js";

const run = (buf: Buffer, kind: FileKind = "image") => analyze(buf, kind, new AbortController().signal);
const codes = (r: AnalysisResult) => r.explanations.map((e) => e.code);

describe("2차·3차 단계 나누기", () => {
  it("편집 프로그램 흔적은 2차, AI 도구 흔적은 3차로 나뉜다", async () => {
    const edited = await run(await certificateJpeg({ edited: true }));
    expect(edited.stages.editing.verdict).toBe("suspected");
    expect(edited.stages.ai.verdict).toBe("low_risk");
    expect(edited.verdict).toBe("suspected");

    const ai = await run(await aiToolJpeg());
    expect(ai.stages.ai.verdict).toBe("suspected");
    expect(ai.stages.ai.explanations.map((e) => e.code)).toContain("IMG_AI_TOOL");
    expect(ai.stages.editing.verdict).toBe("low_risk");
    expect(ai.verdict).toBe("suspected");
  });

  it("모든 근거에 단계가 붙고, 흔적이 없는 단계는 그렇다고 설명한다", async () => {
    const clean = await run(await certificateJpeg({ edited: false }));
    expect(clean.verdict).toBe("low_risk");
    expect(clean.explanations.every((e) => e.stage === "editing" || e.stage === "ai")).toBe(true);
    expect(clean.stages.ai.explanations.map((e) => e.code)).toContain("NO_AI_TRACE");
    expect(clean.stages.editing.explanations.length).toBeGreaterThan(0);
  });
});

describe("2차: 편집 프로그램 흔적", () => {
  it("원래 글자를 가리고 같은 자리에 덮어쓴 PDF 를 잡고 위치를 표시한다", async () => {
    const r = await run(await coveredTranscriptPdf(), "pdf");
    expect(codes(r)).toContain("PDF_TEXT_OVERLAP");
    expect(r.stages.editing.verdict).toBe("suspected");
    const region = r.regions.find((g) => g.reason.includes("겹쳐"))!;
    expect(region.x).toBeGreaterThan(0.3);
    expect(region.x).toBeLessThan(0.4);
  });

  it("평범한 PDF 에는 글자 겹침이 없다", async () => {
    expect(codes(await run(await transcriptPdf({ forged: false }), "pdf"))).not.toContain("PDF_TEXT_OVERLAP");
  });

  it("본 이미지와 다른 EXIF 썸네일을 잡는다", async () => {
    const bad = await run(await jpegWithThumbnail({ mismatched: true }));
    expect(codes(bad)).toContain("IMG_THUMBNAIL_MISMATCH");
    expect(bad.stages.editing.verdict).toBe("suspected");

    expect(codes(await run(await jpegWithThumbnail({ mismatched: false })))).not.toContain("IMG_THUMBNAIL_MISMATCH");
  });

  it("직인을 복사해 붙인 자리를 두 군데 모두 표시한다", async () => {
    const r = await run(await stampedCertificateJpeg({ withStampCopy: true }));
    expect(codes(r)).toContain("IMG_COPY_MOVE");
    expect(r.stages.editing.verdict).toBe("suspected");
    const boxes = r.regions.filter((g) => g.reason.includes("똑같은 모양"));
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    // 원본 직인(오른쪽 아래, x≈0.73)과 복사본(왼쪽 아래, x≈0.13) 근처
    expect(boxes.some((b) => b.x > 0.6)).toBe(true);
    expect(boxes.some((b) => b.x < 0.3)).toBe(true);
  });

  it("직인이 하나뿐인 정상 문서는 복제로 잡지 않는다", async () => {
    expect(codes(await run(await stampedCertificateJpeg({ withStampCopy: false })))).not.toContain("IMG_COPY_MOVE");
    expect(codes(await run(await certificateJpeg({ edited: false })))).not.toContain("IMG_COPY_MOVE");
  });

  it("스캔본에 노이즈 없는 완전한 검정 글자를 덧붙이면 잡는다", async () => {
    const r = await run(await scannedPng({ addedBlackText: true }));
    expect(codes(r)).toContain("IMG_PURE_BLACK_TEXT");
    const region = r.regions.find((g) => g.reason.includes("완전한 검정"))!;
    expect(region.x).toBeGreaterThan(0.6);

    expect(codes(await run(await scannedPng({ addedBlackText: false })))).not.toContain("IMG_PURE_BLACK_TEXT");
  });

  it("PNG 는 ELA 를 건너뛰고 그 이유를 알려 준다", async () => {
    const r = await run(await scannedPng({ addedBlackText: false }));
    expect(codes(r)).toContain("IMG_ELA_SKIPPED");
    expect(codes(r)).not.toContain("IMG_ELA_ANOMALY");
  });
});

describe("위험도(riskScore): 높을수록 위험", () => {
  it("흔적이 없으면 0점·낮음, 강한 근거 1개면 45점·의심, 여러 개면 70점 이상·강한 의심", async () => {
    const clean = await run(await certificateJpeg({ edited: false }));
    expect(clean.riskScore).toBe(0);
    expect(clean.riskLevel).toBe("low");

    const oneSignal = await run(await jpegWithThumbnail({ mismatched: true }));
    expect(oneSignal.riskScore).toBe(45);
    expect(oneSignal.riskLevel).toBe("suspicious");

    // Photoshop 기록(45) + 며칠 뒤 수정(25) + 글꼴 섞임(25)
    const many = await run(await transcriptPdf({ forged: true }), "pdf");
    expect(many.riskScore).toBeGreaterThanOrEqual(70);
    expect(many.riskLevel).toBe("high");
    // 예전 confidence 는 "판정에 대한 확신"이라 위조인데도 95 처럼 높게 나온다. 위험도는 방향이 일정하다
    expect(many.riskScore).toBeGreaterThan(oneSignal.riskScore);
    expect(oneSignal.riskScore).toBeGreaterThan(clean.riskScore);
  });

  it("판정과 위험도가 항상 맞는다 (40 이상 ⇔ 위조 의심), 종합은 더 위험한 단계를 따른다", async () => {
    const samples = [
      await run(await certificateJpeg({ edited: false })),
      await run(await certificateJpeg({ edited: true })),
      await run(await aiToolJpeg()),
      await run(await stampedCertificateJpeg({ withStampCopy: true })),
      await run(await transcriptPdf({ forged: true }), "pdf"),
    ];
    for (const r of samples) {
      expect(r.verdict === "suspected").toBe(r.riskScore >= 40);
      expect(r.riskScore).toBe(Math.max(r.stages.editing.riskScore, r.stages.ai.riskScore));
      for (const s of Object.values(r.stages)) expect(s.verdict === "suspected").toBe(s.riskScore >= 40);
    }
  });
});
