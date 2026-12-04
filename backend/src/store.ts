import { randomBytes } from "node:crypto";
import type {
  AnalysisResult,
  ApiError,
  FileItem,
  FileKind,
  FileStatus,
} from "../../shared/api-types.js";

export interface StoredFile {
  fileId: string;
  sessionToken: string;
  originalName: string;
  kind: FileKind;
  mimeType: string;
  size: number;
  sha256: string;
  uploadedAt: Date;
  /** 디스크에 저장된 원본 경로 */
  path: string;
  status: FileStatus;
  result: AnalysisResult | null;
  error: ApiError | null;
  /** 검사 중이면 중단용 컨트롤러 */
  abort: AbortController | null;
}

export interface Session {
  token: string;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * 해커톤용 메모리 저장소. 서버를 재시작하면 세션과 결과가 사라진다.
 * (원본 파일도 서버 시작 시 지운다. server.ts 참고)
 */
export class Store {
  private sessions = new Map<string, Session>();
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

  pruneSessions(now = new Date()): void {
    for (const [token, s] of this.sessions) {
      if (s.expiresAt <= now) this.sessions.delete(token);
    }
  }

  toFileItem(f: StoredFile): FileItem {
    return {
      fileId: f.fileId,
      originalName: f.originalName,
      kind: f.kind,
      mimeType: f.mimeType,
      size: f.size,
      uploadedAt: f.uploadedAt.toISOString(),
      expiresAt: new Date(f.uploadedAt.getTime() + this.retentionMs).toISOString(),
      status: f.status,
      summary:
        f.status === "completed" && f.result
          ? { verdict: f.result.verdict, confidence: f.result.confidence }
          : null,
      error: f.status === "failed" ? f.error : null,
    };
  }
}
