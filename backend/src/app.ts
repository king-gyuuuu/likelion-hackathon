import { createHash, randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import {
  SESSION_HEADER,
  UPLOAD_LIMITS,
  type ApiError,
  type BatchDetailResponse,
  type BatchListResponse,
  type ErrorResponse,
  type FileDetailResponse,
  type FileListResponse,
  type RejectedFile,
  type ResultResponse,
  type SessionResponse,
  type UploadResponse,
} from "../../shared/api-types.js";
import type { FileService } from "./service.js";
import type { Session, StoredFile } from "./store.js";
import { decodeFileName, validateFile } from "./validation.js";

export interface AppOptions {
  service: FileService;
  uploadDir: string;
}

type SessionRequest = Request & { session?: Session };

const NOT_FOUND: ApiError = {
  code: "NOT_FOUND",
  message: "결과가 없거나 이미 삭제됐어요. 현재 검사에서 올린 파일만 볼 수 있어요.",
};

function sendError(res: Response, status: number, error: ApiError): void {
  res.status(status).json({ error } satisfies ErrorResponse);
}

export function createApp({ service, uploadDir }: AppOptions) {
  const { store } = service;
  const app = express();

  app.use(
    cors({
      allowedHeaders: ["Content-Type", SESSION_HEADER],
      exposedHeaders: ["Content-Disposition"],
    }),
  );
  app.use(express.json());

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: UPLOAD_LIMITS.maxFiles, fileSize: UPLOAD_LIMITS.maxFileSize },
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  /** 브라우저로 주소를 열었을 때 "Cannot GET /" 대신 상태를 보여 준다 */
  app.get("/", (_req, res) => {
    res.json({
      service: "위조 검사 API 서버",
      status: "정상 동작 중",
      crossCheck: service.crossCheckEnabled ? "켜짐 (Gemini)" : "꺼짐 (GEMINI_API_KEY 없음)",
      note: "화면은 프론트엔드 주소에서 보세요. 이 주소는 /api/... 로 데이터만 주고받아요.",
      health: "/api/health",
      // Render 가 넣어 주는 배포 커밋. 재배포가 끝났는지 확인할 때 쓴다
      version: process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? "local",
    });
  });

  /** 로그인 대신 쓰는 검사 세션. 토큰을 X-Session-Token 헤더로 보낸다 */
  app.post("/api/sessions", (_req, res) => {
    const session = store.createSession();
    res.status(201).json({
      sessionToken: session.token,
      expiresAt: session.expiresAt.toISOString(),
    } satisfies SessionResponse);
  });

  const requireSession = (req: SessionRequest, res: Response, next: NextFunction) => {
    const session = store.getSession(req.header(SESSION_HEADER));
    if (!session) {
      sendError(res, 401, {
        code: "SESSION_REQUIRED",
        message: "검사 세션이 없거나 만료됐어요. 새로 시작해서 파일을 다시 올려 주세요.",
      });
      return;
    }
    req.session = session;
    next();
  };

  const loadFile = (req: SessionRequest, res: Response): StoredFile | null => {
    const file = store.getFile(req.session!.token, String(req.params.fileId));
    if (!file) sendError(res, 404, NOT_FOUND);
    return file;
  };

  app.post("/api/files", requireSession, upload.array("files"), async (req: SessionRequest, res) => {
    const incoming = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (incoming.length === 0) {
      sendError(res, 400, {
        code: "NO_FILES",
        message: "검사할 파일을 선택해 주세요. (form-data 필드 이름: files)",
      });
      return;
    }

    const token = req.session!.token;
    // 같은 지원자의 서류를 나눠 올릴 땐 batchId 를 같이 보낸다. 없으면 새 묶음
    const requestedBatchId = typeof req.body?.batchId === "string" ? req.body.batchId.trim() : "";
    const label = typeof req.body?.label === "string" && req.body.label.trim() ? req.body.label.trim().slice(0, 100) : null;
    let batch = requestedBatchId ? store.getBatch(token, requestedBatchId) : null;
    if (requestedBatchId && !batch) {
      sendError(res, 404, { code: "NOT_FOUND", message: "지원자 묶음을 찾을 수 없어요. 새 묶음으로 다시 올려 주세요." });
      return;
    }

    const accepted: StoredFile[] = [];
    const rejected: RejectedFile[] = [];
    const seen = new Set<string>();

    for (const f of incoming) {
      const originalName = decodeFileName(f.originalname);
      const sha256 = createHash("sha256").update(f.buffer).digest("hex");
      if (seen.has(sha256) || store.hasHash(token, sha256)) {
        rejected.push({
          originalName,
          error: { code: "DUPLICATE_FILE", message: "이미 올린 파일과 같은 파일이라 한 번만 검사해요." },
        });
        continue;
      }

      const validation = await validateFile(f.buffer);
      if (!validation.ok) {
        rejected.push({ originalName, error: validation.error });
        continue;
      }

      const fileId = randomUUID();
      const filePath = path.join(uploadDir, fileId);
      try {
        await writeFile(filePath, f.buffer);
      } catch (err) {
        console.error("[upload] 저장 실패:", err);
        rejected.push({
          originalName,
          error: { code: "STORAGE_FAILED", message: "파일을 저장하지 못했어요. 이 파일만 다시 올려 주세요." },
        });
        continue;
      }

      seen.add(sha256);
      batch ??= store.createBatch(token, label);
      const stored: StoredFile = {
        fileId,
        batchId: batch.batchId,
        sessionToken: token,
        originalName,
        kind: validation.type.kind,
        mimeType: validation.type.mimeType,
        size: f.size,
        sha256,
        uploadedAt: new Date(),
        path: filePath,
        status: "queued",
        inspection: null,
        result: null,
        error: null,
        abort: null,
        extraction: { status: "pending", fields: null, aiTraces: null, error: null, abort: null },
      };
      store.addFile(stored);
      accepted.push(stored);
    }

    res.status(accepted.length > 0 ? 201 : 422).json({
      batchId: batch?.batchId ?? null,
      files: accepted.map((f) => store.toFileItem(f)),
      rejected,
    } satisfies UploadResponse);

    for (const f of accepted) setImmediate(() => service.startProcessing(f));
  });

  /** 지원자 묶음 목록 */
  app.get("/api/batches", requireSession, (req: SessionRequest, res) => {
    res.json({
      batches: store.listBatches(req.session!.token).map((b) => service.batchSummary(b)),
    } satisfies BatchListResponse);
  });

  /** 묶음 상세: 파일별 2차 판별 상태 + 1차 교차검증 결과 */
  app.get("/api/batches/:batchId", requireSession, (req: SessionRequest, res) => {
    const batch = store.getBatch(req.session!.token, String(req.params.batchId));
    if (!batch) {
      sendError(res, 404, NOT_FOUND);
      return;
    }
    const crossCheck = service.crossCheck(batch);
    res.json({
      batch: service.batchSummary(batch, crossCheck),
      files: store.filesInBatch(batch.batchId).map((f) => store.toFileItem(f)),
      crossCheck,
    } satisfies BatchDetailResponse);
  });

  /** 파일별 상태 목록 (업로드 순). 검사 중에는 이걸 1~2초마다 다시 부른다 */
  app.get("/api/files", requireSession, (req: SessionRequest, res) => {
    res.json({
      files: store.listFiles(req.session!.token).map((f) => store.toFileItem(f)),
    } satisfies FileListResponse);
  });

  app.get("/api/files/:fileId", requireSession, (req: SessionRequest, res) => {
    const file = loadFile(req, res);
    if (!file) return;
    res.json({
      file: store.toFileItem(file),
      result: file.status === "completed" ? file.result : null,
    } satisfies FileDetailResponse);
  });

  app.get("/api/files/:fileId/result", requireSession, (req: SessionRequest, res) => {
    const file = loadFile(req, res);
    if (!file) return;
    if (file.status === "failed") {
      sendError(res, 422, file.error ?? { code: "ANALYSIS_FAILED", message: "분석에 실패했어요." });
      return;
    }
    if (file.status !== "completed" || !file.result) {
      sendError(res, 409, { code: "NOT_READY", message: "아직 검사 중이에요. 잠시 후 다시 확인해 주세요." });
      return;
    }
    res.json({ fileId: file.fileId, result: file.result } satisfies ResultResponse);
  });

  /** 미리보기용 원본. 헤더가 필요해서 fetch → blob → URL.createObjectURL 로 띄운다 */
  app.get("/api/files/:fileId/content", requireSession, (req: SessionRequest, res) => {
    const file = loadFile(req, res);
    if (!file) return;
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
    );
    res.sendFile(file.path, (err) => {
      if (err && !res.headersSent) sendError(res, 404, NOT_FOUND);
    });
  });

  /** 실패한 단계(위조 분석·서류 읽기)만 다시 돌린다 (FEAT-002·003) */
  app.post("/api/files/:fileId/reanalyze", requireSession, (req: SessionRequest, res) => {
    const file = loadFile(req, res);
    if (!file) return;
    if (!service.retryFailed(file)) {
      sendError(res, 409, { code: "NOT_RETRYABLE", message: "검사에 실패한 파일만 다시 검사할 수 있어요." });
      return;
    }
    res.status(202).json({ file: store.toFileItem(file), result: null } satisfies FileDetailResponse);
  });

  app.delete("/api/files/:fileId", requireSession, async (req: SessionRequest, res) => {
    const file = loadFile(req, res);
    if (!file) return;
    try {
      await service.delete(file);
    } catch (err) {
      console.error("[delete] 실패:", err);
      sendError(res, 500, {
        code: "DELETE_FAILED",
        message: "파일을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.",
      });
      return;
    }
    res.status(204).end();
  });

  app.use("/api", (_req, res) => {
    sendError(res, 404, { code: "NOT_FOUND", message: "없는 API 주소예요." });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_COUNT") {
        sendError(res, 400, {
          code: "TOO_MANY_FILES",
          message: `한 번에 ${UPLOAD_LIMITS.maxFiles}개까지 올릴 수 있어요. 파일 수를 줄여서 다시 올려 주세요.`,
        });
        return;
      }
      if (err.code === "LIMIT_FILE_SIZE") {
        sendError(res, 413, {
          code: "FILE_TOO_LARGE",
          message: "20MB를 넘는 파일이 있어요. 20MB 이하 파일로 교체해 주세요.",
        });
        return;
      }
      sendError(res, 400, {
        code: "INVALID_FIELD",
        message: "파일은 form-data 의 files 필드로 보내 주세요.",
      });
      return;
    }
    console.error("[error]", err);
    sendError(res, 500, { code: "INTERNAL", message: "서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요." });
  });

  return app;
}
