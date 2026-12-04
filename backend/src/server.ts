import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { UPLOAD_LIMITS } from "../../shared/api-types.js";
import { createApp } from "./app.js";
import { FileService } from "./service.js";
import { Store } from "./store.js";

const PORT = Number(process.env.PORT ?? 4000);
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "data/uploads");
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

// 메모리 저장소라 재시작하면 이전 세션으로는 파일을 볼 수 없다. 남은 원본은 지운다.
await rm(UPLOAD_DIR, { recursive: true, force: true });
await mkdir(UPLOAD_DIR, { recursive: true });

const store = new Store(UPLOAD_LIMITS.retentionMs);
const service = new FileService(store, { analysisTimeoutMs: 60_000 });
const app = createApp({ service, uploadDir: UPLOAD_DIR });

setInterval(() => {
  service.cleanupExpired().then((n) => {
    if (n > 0) console.log(`[cleanup] 만료된 파일 ${n}개 삭제`);
  });
}, CLEANUP_INTERVAL_MS).unref();

app.listen(PORT, () => {
  console.log(`위조 검사 백엔드: http://localhost:${PORT}`);
});
