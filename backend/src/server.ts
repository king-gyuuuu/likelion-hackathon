import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { UPLOAD_LIMITS } from "../../shared/api-types.js";
import { createApp } from "./app.js";
import { GeminiExtractor } from "./extraction/gemini.js";
import { FileService } from "./service.js";
import { Store } from "./store.js";

// backend/.env 가 있으면 읽는다 (GEMINI_API_KEY 등). 없으면 넘어간다
try {
  process.loadEnvFile(".env");
} catch {
  /* .env 없음 */
}

const PORT = Number(process.env.PORT ?? 4000);
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "data/uploads");
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

// 메모리 저장소라 재시작하면 이전 세션으로는 파일을 볼 수 없다. 남은 원본은 지운다.
await rm(UPLOAD_DIR, { recursive: true, force: true });
await mkdir(UPLOAD_DIR, { recursive: true });

// 서류 읽기(교차검증)는 Gemini API 를 쓴다. 키가 없으면 그 기능만 꺼진다
// 대시보드에 붙여 넣다 따라온 따옴표나 "GEMINI_API_KEY=" 앞부분은 떼어 낸다
const geminiKey = process.env.GEMINI_API_KEY?.trim()
  .replace(/^GEMINI_API_KEY\s*=\s*/, "")
  .replace(/^["']|["']$/g, "")
  .trim();
const extractor = geminiKey ? new GeminiExtractor(geminiKey, process.env.GEMINI_MODEL?.trim() || undefined) : null;
const store = new Store(UPLOAD_LIMITS.retentionMs);
const service = new FileService(store, {
  analysisTimeoutMs: 60_000,
  extractionTimeoutMs: 120_000,
  extractor,
});
if (extractor) {
  console.log(`교차검증: Gemini (${extractor.model}) 사용`);
} else {
  console.warn("[경고] GEMINI_API_KEY 가 없어 교차검증(서류 읽기)이 꺼져 있어요. 위조 판별은 그대로 동작해요.");
}
const app = createApp({ service, uploadDir: UPLOAD_DIR });

setInterval(() => {
  service.cleanupExpired().then((n) => {
    if (n > 0) console.log(`[cleanup] 만료된 파일 ${n}개 삭제`);
  });
}, CLEANUP_INTERVAL_MS).unref();

app.listen(PORT, () => {
  console.log(`위조 검사 백엔드: http://localhost:${PORT}`);
});
