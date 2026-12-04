import { readFile, rm } from "node:fs/promises";
import type {
  BatchSummary,
  CrossCheckResult,
  ExtractedDocument,
} from "../../shared/api-types.js";
import { visionEvidence } from "./analysis/ai-vision.js";
import { inspect, score } from "./analysis/index.js";
import { runCrossChecks, summarize, type DocInput } from "./crosscheck.js";
import { ExtractionError, type DocumentExtractor } from "./extraction/types.js";
import type { Batch, Store, StoredFile } from "./store.js";

export interface ServiceOptions {
  /** 파일 하나 위조 분석 제한 시간 (FEAT-003: 60초) */
  analysisTimeoutMs: number;
  /** AI 서류 읽기 제한 시간 */
  extractionTimeoutMs: number;
  /** 없으면 교차검증을 끈다 (API 키가 없을 때) */
  extractor: DocumentExtractor | null;
}

export const CROSS_CHECK_NOTICE =
  "AI가 서류에서 읽은 값을 코드로 맞춰 본 결과예요. 불일치는 위조 판정이 아니라 지원자에게 확인할 항목이에요. AI가 읽은 값이 원본과 같은지도 함께 확인해 주세요.";

class TimeoutError extends Error {}

/** 작업을 제한 시간 안에 끝내지 못하면 중단하고 TimeoutError 를 던진다 */
function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, controller: AbortController, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new TimeoutError());
    }, ms);
  });
  const job = run(controller.signal);
  job.catch(() => {}); // 타임아웃으로 버려진 작업의 에러가 unhandled 로 남지 않게
  return Promise.race([job, timeout]).finally(() => clearTimeout(timer));
}

export class FileService {
  constructor(
    readonly store: Store,
    private readonly options: ServiceOptions,
  ) {}

  get crossCheckEnabled(): boolean {
    return this.options.extractor !== null;
  }

  /** 업로드 직후 호출. 2차 위조 분석과 1차용 서류 읽기를 백그라운드에서 같이 돌린다 */
  startProcessing(file: StoredFile): void {
    this.startAnalysis(file);
    this.startExtraction(file);
  }

  startAnalysis(file: StoredFile): void {
    const controller = new AbortController();
    file.abort = controller;
    file.status = "analyzing";
    file.result = null;
    file.error = null;
    file.inspection = null;

    withTimeout(
      (signal) => readFile(file.path).then((buf) => inspect(buf, file.kind, signal)),
      controller,
      this.options.analysisTimeoutMs,
    )
      .then((output) => {
        if (!this.store.isCurrent(file) || file.abort !== controller) return;
        file.inspection = output;
        this.finalize(file);
      })
      .catch((err: unknown) => {
        if (!this.store.isCurrent(file) || file.abort !== controller) return;
        file.status = "failed";
        file.error =
          err instanceof TimeoutError
            ? { code: "ANALYSIS_TIMEOUT", message: "분석이 60초 안에 끝나지 않았어요. 다시 검사하거나 다른 파일로 교체해 주세요." }
            : { code: "ANALYSIS_FAILED", message: "파일을 분석하지 못했어요. 다시 검사하거나 다른 파일로 교체해 주세요." };
        console.error(`[analysis] ${file.fileId} 실패:`, err);
      })
      .finally(() => {
        if (file.abort === controller) file.abort = null;
      });
  }

  startExtraction(file: StoredFile): void {
    const extractor = this.options.extractor;
    const ex = file.extraction;
    if (!extractor) {
      ex.status = "unavailable";
      return;
    }
    const controller = new AbortController();
    ex.abort = controller;
    ex.status = "running";
    ex.fields = null;
    ex.aiTraces = null;
    ex.error = null;
    // 3차 AI 판독이 끝날 때까지 파일은 검사 중으로 둔다
    if (file.status === "completed") file.status = "analyzing";

    withTimeout(
      (signal) =>
        readFile(file.path).then((buf) =>
          extractor.extract({ buf, kind: file.kind, mimeType: file.mimeType, originalName: file.originalName }, signal),
        ),
      controller,
      this.options.extractionTimeoutMs,
    )
      .then((out) => {
        if (!this.store.isCurrent(file) || ex.abort !== controller) return;
        ex.fields = out.fields;
        ex.aiTraces = out.aiTraces;
        ex.status = "completed";
        this.finalize(file);
      })
      .catch((err: unknown) => {
        if (!this.store.isCurrent(file) || ex.abort !== controller) return;
        ex.status = "failed";
        ex.error =
          err instanceof TimeoutError
            ? { code: "EXTRACTION_TIMEOUT", message: "서류 내용을 읽는 데 시간이 너무 오래 걸렸어요. 다시 검사해 주세요." }
            : {
                code: "EXTRACTION_FAILED",
                message:
                  err instanceof ExtractionError
                    ? err.userMessage
                    : "서류 내용을 읽지 못했어요. 다시 검사하거나 더 선명한 파일로 교체해 주세요.",
              };
        console.error(`[extraction] ${file.fileId} 실패:`, err);
        this.finalize(file);
      })
      .finally(() => {
        if (ex.abort === controller) ex.abort = null;
      });
  }

  /**
   * 서버 검사(2차·3차 AI 표시)와 Gemini 판독(1차 값·3차 AI 판독)이 모두 끝나면 결과를 합쳐 완료로 만든다.
   * Gemini 가 꺼져 있거나 실패해도 서버 검사 결과로 완료하고, 그 사실을 3차 근거에 적는다.
   */
  private finalize(file: StoredFile): void {
    if (!this.store.isCurrent(file) || file.status === "failed" || !file.inspection) return;
    const ex = file.extraction;
    if (ex.status === "pending" || ex.status === "running") {
      file.status = "analyzing";
      return;
    }
    const vision = visionEvidence({
      enabled: this.crossCheckEnabled,
      status: ex.status,
      aiTraces: ex.aiTraces,
      errorMessage: ex.error?.message ?? null,
    });
    file.result = score(file.inspection, vision);
    file.status = "completed";
  }

  /** 실패한 단계만 다시 돌린다. 다시 돌릴 게 없으면 false */
  retryFailed(file: StoredFile): boolean {
    let retried = false;
    if (file.status === "failed") {
      this.startAnalysis(file);
      retried = true;
    }
    if (file.extraction.status === "failed") {
      this.startExtraction(file);
      retried = true;
    }
    return retried;
  }

  crossCheck(batch: Batch): CrossCheckResult {
    const files = this.store.filesInBatch(batch.batchId);
    const documents: ExtractedDocument[] = files.map((f) => ({
      fileId: f.fileId,
      originalName: f.originalName,
      status: f.extraction.status,
      fields: f.extraction.fields,
      error: f.extraction.error,
    }));
    const empty = { match: 0, mismatch: 0, review: 0, skipped: 0 };

    if (!this.crossCheckEnabled) {
      return {
        status: "unavailable",
        message: "서류 내용을 읽는 AI 기능이 꺼져 있어 교차검증을 하지 않았어요. (서버에 GEMINI_API_KEY 필요)",
        documents,
        checks: [],
        summary: empty,
        notice: CROSS_CHECK_NOTICE,
      };
    }
    if (files.some((f) => f.extraction.status === "pending" || f.extraction.status === "running")) {
      return { status: "waiting", message: "AI가 서류 내용을 읽는 중이에요.", documents, checks: [], summary: empty, notice: CROSS_CHECK_NOTICE };
    }

    const inputs: DocInput[] = files
      .filter((f) => f.extraction.status === "completed" && f.extraction.fields)
      .map((f) => ({ fileId: f.fileId, originalName: f.originalName, fields: f.extraction.fields! }));
    const failed = files.length - inputs.length;
    const checks = runCrossChecks(inputs);
    return {
      status: "completed",
      message: failed > 0 ? `${failed}개 서류는 내용을 읽지 못해 비교에서 빠졌어요.` : null,
      documents,
      checks,
      summary: summarize(checks),
      notice: CROSS_CHECK_NOTICE,
    };
  }

  batchSummary(batch: Batch, crossCheck = this.crossCheck(batch)): BatchSummary {
    const files = this.store.filesInBatch(batch.batchId);
    return {
      batchId: batch.batchId,
      label: batch.label,
      createdAt: batch.createdAt.toISOString(),
      fileCount: files.length,
      suspectedCount: files.filter((f) => f.status === "completed" && f.result?.verdict === "suspected").length,
      editingSuspectedCount: files.filter((f) => f.result?.stages.editing.verdict === "suspected").length,
      aiSuspectedCount: files.filter((f) => f.result?.stages.ai.verdict === "suspected").length,
      crossCheckStatus: crossCheck.status,
      mismatchCount: crossCheck.summary.mismatch,
      reviewCount: crossCheck.summary.review,
    };
  }

  /** 원본과 결과를 지운다. 검사 중이면 중단한다 (FEAT-010) */
  async delete(file: StoredFile): Promise<void> {
    file.abort?.abort();
    file.abort = null;
    file.extraction.abort?.abort();
    file.extraction.abort = null;
    try {
      await rm(file.path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    this.store.removeFile(file.fileId);
  }

  /** 업로드 24시간이 지난 파일을 지운다 */
  async cleanupExpired(now = new Date()): Promise<number> {
    let removed = 0;
    for (const file of this.store.expiredFiles(now)) {
      try {
        await this.delete(file);
        removed++;
      } catch (err) {
        console.error(`[cleanup] ${file.fileId} 삭제 실패:`, err);
      }
    }
    this.store.prune(now);
    return removed;
  }
}
