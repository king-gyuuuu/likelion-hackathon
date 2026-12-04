import { randomBytes, randomUUID } from "node:crypto";
import type { AnalyzerOutput } from "./analysis/types.js";
import type { AiTraces } from "./extraction/types.js";
import type {
  AnalysisResult,
  ApiError,
  ExtractedFields,
  ExtractionStatus,
  FileItem,
  FileKind,
  FileStatus,
} from "../../shared/api-types.js";

export interface StoredFile {
  fileId: string;
  batchId: string;
  sessionToken: string;
  originalName: string;
  kind: FileKind;
  mimeType: string;
  size: number;
  sha256: string;
  uploadedAt: Date;
  /** 디스크에 저장된 원본 경로 */
  path: string;
  /** 2차 위조 판별 상태 */
  status: FileStatus;
  /** 서버 검사 결과 (Gemini 판독과 합치기 전) */
  inspection: AnalyzerOutput | null;
  result: AnalysisResult | null;
  error: ApiError | null;
  abort: AbortController | null;
  /** 1차 교차검증용 AI 서류 읽기 상태 */
  extraction: {
    status: ExtractionStatus;
    fields: ExtractedFields | null;
    /** 3차 AI 판독 */
    aiTraces: AiTraces | null;
    error: ApiError | null;
    abort: AbortController | null;
  };
}

export interface Session {
  token: string;
  createdAt: Date;
  expiresAt: Date;
}

/** 지원자 한 명의 서류 묶음 */
export interface Batch {
  batchId: string;
  sessionToken: string;
  label: string | null;
  createdAt: Date;
}

/**
 * 해커톤용 메모리 저장소. 서버를 재시작하면 세션과 결과가 사라진다.
 * (원본 파일도 서버 시작 시 지운다. server.ts 참고)
 */
export class Store {
  private sessions = new Map<string, Session>();
  private batches = new Map<string, Batch>();
  private files = new Map<string, StoredFile>();

  constructor(private readonly retentionMs: number) {}

  createSession(now = new Date()): Session {
    const session: Session = {
      token: randomBytes(24).toString("base64url"),
      createdAt: now,
      expiresAt: new Date(now.getTime() + this.retentionMs),
    };
    this.sessions.set(session.token, session);
    return session;
  }

  getSession(token: string | undefined, now = new Date()): Session | null {
    if (!token) return null;
    const session = this.sessions.get(token);
    if (!session || session.expiresAt <= now) return null;
    return session;
  }

  createBatch(sessionToken: string, label: string | null, now = new Date()): Batch {
    const batch: Batch = { batchId: randomUUID(), sessionToken, label, createdAt: now };
    this.batches.set(batch.batchId, batch);
    return batch;
  }

  /** 다른 세션의 묶음은 없는 것처럼 null */
  getBatch(sessionToken: string, batchId: string): Batch | null {
    const batch = this.batches.get(batchId);
    return batch && batch.sessionToken === sessionToken ? batch : null;
  }

  listBatches(sessionToken: string): Batch[] {
    return [...this.batches.values()].filter((b) => b.sessionToken === sessionToken);
  }

  filesInBatch(batchId: string): StoredFile[] {
    return [...this.files.values()].filter((f) => f.batchId === batchId);
  }

  addFile(file: StoredFile): void {
    this.files.set(file.fileId, file);
  }

  /** 다른 세션의 파일은 존재하지 않는 것처럼 null 을 돌려준다 (FEAT-011) */
  getFile(sessionToken: string, fileId: string): StoredFile | null {
    const file = this.files.get(fileId);
    if (!file || file.sessionToken !== sessionToken) return null;
    return file;
  }

  isCurrent(file: StoredFile): boolean {
    return this.files.get(file.fileId) === file;
  }

  /** 업로드 순서대로 (FEAT-007) */
  listFiles(sessionToken: string): StoredFile[] {
    return [...this.files.values()].filter((f) => f.sessionToken === sessionToken);
  }

  hasHash(sessionToken: string, sha256: string): boolean {
    for (const f of this.files.values()) {
      if (f.sessionToken === sessionToken && f.sha256 === sha256) return true;
    }
    return false;
  }

  removeFile(fileId: string): void {
    this.files.delete(fileId);
  }

  expiredFiles(now = new Date()): StoredFile[] {
    return [...this.files.values()].filter(
      (f) => f.uploadedAt.getTime() + this.retentionMs <= now.getTime(),
    );
  }

  /** 만료된 세션과, 파일이 하나도 남지 않은 오래된 묶음을 지운다 */
  prune(now = new Date()): void {
    for (const [token, s] of this.sessions) {
      if (s.expiresAt <= now) this.sessions.delete(token);
    }
    for (const [id, b] of this.batches) {
      const old = b.createdAt.getTime() + this.retentionMs <= now.getTime();
      if (old && this.filesInBatch(id).length === 0) this.batches.delete(id);
    }
  }

  toFileItem(f: StoredFile): FileItem {
    return {
      fileId: f.fileId,
      batchId: f.batchId,
      originalName: f.originalName,
      kind: f.kind,
      mimeType: f.mimeType,
      size: f.size,
      uploadedAt: f.uploadedAt.toISOString(),
      expiresAt: new Date(f.uploadedAt.getTime() + this.retentionMs).toISOString(),
      status: f.status,
      summary:
        f.status === "completed" && f.result
          ? {
              verdict: f.result.verdict,
              riskScore: f.result.riskScore,
              riskLevel: f.result.riskLevel,
              confidence: f.result.confidence,
              stages: { editing: f.result.stages.editing.verdict, ai: f.result.stages.ai.verdict },
            }
          : null,
      error: f.status === "failed" ? f.error : null,
    };
  }
}
