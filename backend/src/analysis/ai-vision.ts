/**
 * 3차: Gemini 가 서류 이미지를 보고 판독한 AI 생성·수정 흔적을 근거와 의심 영역으로 바꾼다.
 * AI 판단이라 틀릴 수 있어서, 근거마다 "원본과 직접 확인"을 붙인다.
 */
import type { ExtractionStatus, SuspiciousRegion } from "../../../shared/api-types.js";
import type { AiTraces } from "../extraction/types.js";
import { clamp01, type AnalyzerOutput, type RawFinding } from "./types.js";

const CAUTION = "AI 판단이라 틀릴 수 있어요. 표시된 위치를 원본과 직접 확인해 주세요.";
const MAX_TRACE_FINDINGS = 3;

export interface VisionInput {
  /** AI 판독 기능이 켜져 있는지 (GEMINI_API_KEY) */
  enabled: boolean;
  status: ExtractionStatus;
  aiTraces: AiTraces | null;
  errorMessage: string | null;
}

export function visionEvidence(v: VisionInput): AnalyzerOutput {
  if (!v.enabled) {
    return note("AI_VISION_OFF", "AI 판독 기능이 꺼져 있어서(GEMINI_API_KEY 없음) 파일에 남은 AI 표시만 확인했어요.");
  }
  if (v.status === "failed") {
    return note("AI_VISION_FAILED", `AI 판독을 하지 못했어요. ${v.errorMessage ?? ""} 파일에 남은 AI 표시만 확인했어요.`.trim());
  }
  if (!v.aiTraces) {
    return note("AI_VISION_SKIPPED", "Word 문서는 이미지로 볼 수 없어서 AI 판독을 하지 않았어요.");
  }

  const t = v.aiTraces;
  if (t.likelihood === "none") {
    return note("AI_VISION_CLEAR", `AI 판독: ${t.summary} 눈에 띄는 AI 생성·수정 흔적은 찾지 못했어요.`);
  }

  // 뚜렷한 근거 1개(medium)면 위조 의심(45점), 여러 개(high)면 근거마다 25점씩 더해 강한 의심(70점 이상)
  const findings: RawFinding[] = [
    {
      code: "AI_VISION",
      severity: t.likelihood === "low" ? "low" : "high",
      source: "ai_vision",
      message: `AI 판독: ${t.summary} ${CAUTION}`,
    },
  ];
  if (t.likelihood === "high") {
    for (const f of t.findings.slice(0, MAX_TRACE_FINDINGS)) {
      findings.push({ code: "AI_VISION_TRACE", severity: "medium", source: "ai_vision", message: `AI 판독 근거: ${f.description}` });
    }
  }

  const regions: SuspiciousRegion[] = t.findings
    .filter((f) => Array.isArray(f.box_2d) && f.box_2d.length === 4)
    .map((f) => {
      const [ymin, xmin, ymax, xmax] = f.box_2d!.map((n) => clamp01(n / 1000));
      return {
        page: Math.max(1, Math.round(f.page) || 1),
        x: Math.min(xmin, xmax),
        y: Math.min(ymin, ymax),
        width: Math.abs(xmax - xmin),
        height: Math.abs(ymax - ymin),
        reason: `AI 판독: ${f.description}`,
      };
    })
    .filter((r) => r.width > 0 && r.height > 0);

  return { findings, regions };
}

function note(code: string, message: string): AnalyzerOutput {
  return { findings: [{ code, severity: "info", source: "ai_vision", message }], regions: [] };
}
