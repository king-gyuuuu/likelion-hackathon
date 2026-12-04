import type { Finding, SuspiciousRegion } from "../../../shared/api-types.js";

/** 분석기가 내는 근거. 어느 단계(2차·3차)인지는 index.ts 에서 코드로 정한다 */
export type RawFinding = Omit<Finding, "stage">;

export interface AnalyzerOutput {
  findings: RawFinding[];
  regions: SuspiciousRegion[];
}

/** 이미지 편집 프로그램. 발급기관이 만든 원본 증명서에서는 보통 나오지 않는다 */
export const IMAGE_EDITORS =
  /photoshop|gimp|paint\.net|pixelmator|affinity photo|canva|picsart|snapseed|photopea|fotor|meitu/i;

/** PDF 편집 도구. 원본 발급 후 내용을 고쳤을 가능성 */
export const PDF_EDITORS =
  /ilovepdf|smallpdf|sejda|pdfescape|pdf-?xchange|foxit phantom|nitro|pdffiller|dochub|pdf ?candy|pdf ?expert|pdfelement|hancom ?pdf|ezpdf/i;

/** AI 생성·편집 도구 */
export const AI_TOOLS =
  /dall[-·\s]?e|midjourney|stable diffusion|firefly|chatgpt|openai|gemini|imagen|ideogram|leonardo\.ai|generative fill/i;

export function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new Error("analysis aborted");
}

export function formatDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
