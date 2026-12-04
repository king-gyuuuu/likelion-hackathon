import type {
  AnalysisResult,
  FileKind,
  Finding,
  InspectionStage,
  RiskLevel,
  Severity,
  StageResult,
} from "../../../shared/api-types.js";
import { analyzeDocx } from "./docx.js";
import { analyzeImage } from "./image.js";
import { analyzePdf } from "./pdf.js";
import type { AnalyzerOutput, RawFinding } from "./types.js";

export const RESULT_NOTICE =
  "이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있어요. 채용 결정은 담당자가 직접 판단해 주세요.";

const WEIGHT: Record<Severity, number> = { info: 0, low: 10, medium: 25, high: 45 };

/** 위험 점수가 이 값 이상이면 "위조 의심" */
export const SUSPECT_THRESHOLD = 40;

/** 3차(AI 생성·수정 흔적)에 속하는 근거. 나머지는 모두 2차(편집 프로그램) */
const AI_STAGE_CODES = new Set(["PDF_AI_TOOL", "IMG_AI_MARK", "IMG_AI_TOOL"]);

/** 서버 안에서 하는 검사 (2차 전체 + 3차 중 파일에 남은 AI 표시). Gemini 판독은 따로 합친다 */
export async function inspect(buf: Buffer, kind: FileKind, signal: AbortSignal): Promise<AnalyzerOutput> {
  if (kind === "pdf") return analyzePdf(buf, signal);
  if (kind === "image") return analyzeImage(buf, signal);
  return analyzeDocx(buf);
}

/** AI 판독 없이 서버 검사만으로 판정 (테스트·로컬 확인용) */
export async function analyze(buf: Buffer, kind: FileKind, signal: AbortSignal): Promise<AnalysisResult> {
  return score(await inspect(buf, kind, signal));
}

function stageOf(f: RawFinding): InspectionStage {
  return AI_STAGE_CODES.has(f.code) || f.source === "ai_vision" ? "ai" : "editing";
}

/**
 * 근거별 가중치를 더해 위험 점수(0~100)를 만들고 이진 결과와 신뢰도로 바꾼다.
 * 신뢰도는 "표시된 결과"에 대한 확신이라, 위험 점수가 기준선에서 멀수록 높다.
 */
function judge(findings: Finding[]): Pick<StageResult, "verdict" | "riskScore" | "riskLevel" | "confidence"> {
  const riskScore = Math.min(100, findings.reduce((s, f) => s + WEIGHT[f.severity], 0));
  const verdict = riskScore >= SUSPECT_THRESHOLD ? "suspected" : "low_risk";
  const confidence =
    verdict === "suspected" ? Math.min(95, 60 + (riskScore - SUSPECT_THRESHOLD)) : Math.max(55, 90 - riskScore);
  return { verdict, riskScore, riskLevel: riskLevelOf(riskScore), confidence };
}

/** 0~39 낮음, 40~69 의심, 70 이상 강한 의심 */
export function riskLevelOf(score: number): RiskLevel {
  if (score >= 70) return "high";
  if (score >= SUSPECT_THRESHOLD) return "suspicious";
  return "low";
}

const bySeverity = (a: Finding, b: Finding) => WEIGHT[b.severity] - WEIGHT[a.severity];

const NO_TRACE: Record<InspectionStage, Omit<Finding, "stage">> = {
  editing: {
    code: "NO_EDIT_TRACE",
    severity: "info",
    source: "metadata",
    message:
      "편집 프로그램으로 고친 흔적을 찾지 못했어요. 다만 메타데이터를 지우거나 출력 후 다시 스캔한 위조는 잡히지 않을 수 있어요.",
  },
  ai: {
    code: "NO_AI_TRACE",
    severity: "info",
    source: "metadata",
    message:
      "파일에 남은 AI 생성 표시(AI 도구 기록, C2PA 등)는 찾지 못했어요.",
  },
};

/**
 * local: 서버 검사 결과, vision: Gemini 의 3차 AI 판독 (ai-vision.ts)
 */
export function score(local: AnalyzerOutput, vision: AnalyzerOutput = { findings: [], regions: [] }): AnalysisResult {
  const findings = [...local.findings, ...vision.findings];
  const regions = [...local.regions, ...vision.regions];
  const tagged: Finding[] = findings.map((f) => ({ ...f, stage: stageOf(f) }));

  const stageResult = (stage: InspectionStage): StageResult => {
    const own = tagged.filter((f) => f.stage === stage).sort(bySeverity);
    const explanations = own.some((f) => f.severity !== "info") ? own : [...own, { ...NO_TRACE[stage], stage }];
    return {
      ...judge(own),
      explanations,
      // 서버 검사의 영역(글꼴, 복제 등)은 2차, Gemini 판독 영역은 3차
      regions: stage === "editing" ? local.regions : vision.regions,
    };
  };
  const stages = { editing: stageResult("editing"), ai: stageResult("ai") };

  // 종합: 둘 중 하나라도 위조 의심이면 위조 의심, 확신은 위조 의심 단계 중 가장 높은 값
  const suspected = Object.values(stages).filter((s) => s.verdict === "suspected");
  // 위험도는 두 단계 중 더 위험한 쪽을 따른다 (40 이상이면 위조 의심이라 판정과 항상 맞는다)
  const riskScore = Math.max(stages.editing.riskScore, stages.ai.riskScore);
  const overall = {
    riskScore,
    riskLevel: riskLevelOf(riskScore),
    ...(suspected.length > 0
      ? { verdict: "suspected" as const, confidence: Math.max(...suspected.map((s) => s.confidence)) }
      : { verdict: "low_risk" as const, confidence: Math.min(stages.editing.confidence, stages.ai.confidence) }),
  };

  const verifyWithIssuer: Finding = {
    code: "VERIFY_WITH_ISSUER",
    severity: "info",
    source: "metadata",
    stage: "editing",
    message: "서류에 발급번호(문서확인번호)가 있으면 발급기관 진위확인 페이지에서 원본과 대조해 주세요.",
  };

  return {
    ...overall,
    explanations: [...[...stages.editing.explanations, ...stages.ai.explanations].sort(bySeverity), verifyWithIssuer],
    regions,
    stages,
    isMock: false,
    analyzedAt: new Date().toISOString(),
    notice: RESULT_NOTICE,
  };
}
