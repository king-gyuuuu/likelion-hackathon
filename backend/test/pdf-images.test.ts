import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { AnalysisResult } from "../../shared/api-types.js";
import { analyze } from "../src/analysis/index.js";
import { scannedPdf, scannedPng, stampedCertificateJpeg, transcriptPdf } from "./fixtures.js";

const run = (buf: Buffer) => analyze(buf, "pdf", new AbortController().signal);
const codes = (r: AnalysisResult) => r.explanations.map((e) => e.code);

describe("그림으로 된(스캔형) PDF 의 2차 픽셀 검사", () => {
  it("페이지를 채운 스캔 그림에서 직인 복제를 잡고, 페이지 좌표로 두 곳을 표시한다", async () => {
    const r = await run(await scannedPdf(await stampedCertificateJpeg({ withStampCopy: true })));
    expect(codes(r)).toContain("IMG_COPY_MOVE");
    expect(r.stages.editing.verdict).toBe("suspected");
    const boxes = r.regions.filter((g) => g.reason.includes("똑같은 모양"));
    expect(boxes.every((b) => b.page === 1)).toBe(true);
    expect(boxes.some((b) => b.x < 0.3)).toBe(true);
    expect(boxes.some((b) => b.x > 0.6)).toBe(true);
    // 직인은 아래쪽에 있다 (위에서부터 약 66%)
    expect(boxes.every((b) => b.y > 0.55 && b.y < 0.8)).toBe(true);
  });

  it("편집·복사 제한이 걸린 스캔 PDF 에서도 그림을 꺼내 검사한다", async () => {
    const r = await run(await readFile(new URL("./fixtures/scan-stamp-copy-locked.pdf", import.meta.url)));
    expect(codes(r)).toContain("PDF_PERMISSION_LOCKED");
    expect(codes(r)).toContain("IMG_COPY_MOVE");
  });

  it("그림이 페이지 일부에 놓여 있으면 그 위치에 맞춰 좌표를 바꾼다", async () => {
    // 그림을 (x=50, 아래에서 y=100) 에 500x700pt 로 놓음 → 왼쪽 위 기준 x≈0.084, y≈0.05
    const place = { x: 50, y: 100, width: 500, height: 700 };
    const r = await run(await scannedPdf(await stampedCertificateJpeg({ withStampCopy: true }), place));
    const left = r.regions.filter((g) => g.reason.includes("똑같은 모양")).sort((a, b) => a.x - b.x)[0];
    // 그림 안 x≈0.11 → 페이지 x = 50/595 + 0.11 * 500/595 ≈ 0.18
    expect(left.x).toBeGreaterThan(0.15);
    expect(left.x).toBeLessThan(0.22);
    // 그림 안 y≈0.66 → 페이지 y = (842-800)/842 + 0.66 * 700/842 ≈ 0.6
    expect(left.y).toBeGreaterThan(0.55);
    expect(left.y).toBeLessThan(0.66);
  });

  it("스캔 PDF 에 덧붙인 완전한 검정 글자를 잡는다", async () => {
    const r = await run(await scannedPdf(await scannedPng({ addedBlackText: true })));
    expect(codes(r)).toContain("IMG_PURE_BLACK_TEXT");
  });

  it("정상 스캔 PDF 는 걸리지 않고, 검사했다는 안내만 남긴다", async () => {
    const r = await run(await scannedPdf(await stampedCertificateJpeg({ withStampCopy: false })));
    expect(r.verdict).toBe("low_risk");
    expect(codes(r)).toContain("PDF_SCAN_IMAGE_CHECKED");
    expect(codes(r)).not.toContain("IMG_COPY_MOVE");
  });

  it("글자로 된 일반 PDF 에는 그림 검사를 하지 않는다", async () => {
    const r = await run(await transcriptPdf({ forged: false }));
    expect(codes(r)).not.toContain("PDF_SCAN_IMAGE_CHECKED");
  });
});
