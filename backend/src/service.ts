import { readFile, rm } from "node:fs/promises";
import { analyze } from "./analysis/index.js";
import type { Store, StoredFile } from "./store.js";

export interface ServiceOptions {
  /** 파일 하나 분석 제한 시간. 넘으면 실패 처리 (FEAT-003: 60초) */
  analysisTimeoutMs: number;
}

class TimeoutError extends Error {}

export class FileService {
  constructor(
    readonly store: Store,
    private readonly options: ServiceOptions,
  ) {}

  /** 업로드 직후·재검사 때 호출. 응답을 막지 않도록 백그라운드에서 돈다 */
  startAnalysis(file: StoredFile): void {
    const controller = new AbortController();
    file.abort = controller;
    file.status = "analyzing";
    file.result = null;
    file.error = null;

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new TimeoutError());
      }, this.options.analysisTimeoutMs);
    });

    const job = readFile(file.path).then((buf) => analyze(buf, file.kind, controller.signal));

    Promise.race([job, timeout])
      .then((result) => {
        if (!this.store.isCurrent(file) || file.abort !== controller) return;
        file.result = result;
        file.status = "completed";
      })
      .catch((err: unknown) => {
        if (!this.store.isCurrent(file) || file.abort !== controller) return;
        file.status = "failed";
        file.error =
          err instanceof TimeoutError
            ? {
                code: "ANALYSIS_TIMEOUT",
                message: "분석이 60초 안에 끝나지 않았어요. 다시 검사하거나 다른 파일로 교체해 주세요.",
              }
            : {
                code: "ANALYSIS_FAILED",
                message: "파일을 분석하지 못했어요. 다시 검사하거나 다른 파일로 교체해 주세요.",
              };
        console.error(`[analysis] ${file.fileId} 실패:`, err);
      })
      .finally(() => {
        clearTimeout(timer);
        if (file.abort === controller) file.abort = null;
      });
    // 타임아웃으로 버려진 job 의 에러가 unhandled 로 남지 않게
    job.catch(() => {});
  }

  /** 원본과 결과를 지운다. 검사 중이면 중단한다 (FEAT-010) */
  async delete(file: StoredFile): Promise<void> {
    file.abort?.abort();
    file.abort = null;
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
    this.store.pruneSessions(now);
    return removed;
  }
}
