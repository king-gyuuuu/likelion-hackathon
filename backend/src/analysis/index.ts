import type { AnalysisResult, FileKind, Finding, Severity } from "../../../shared/api-types.js";
import { analyzeDocx } from "./docx.js";
import { analyzeImage } from "./image.js";
import { analyzePdf } from "./pdf.js";
import type { AnalyzerOutput } from "./types.js";

export const RESULT_NOTICE =
  "이 결과는 법적 진위 판정이 아니며 추가 확인이 필요할 수 있어요. 채용 결정은 담당자가 직접 판단해 주세요.";

const WEIGHT: Record<Severity, number> = { info: 0, low: 10, medium: 25, high: 45 };

/** 위험 점수가 이 값 이상이면 "위조 의심" */
export const SUSPECT_THRESHOLD = 40;

export async function analyze(buf: Buffer, kind: FileKind, signal: AbortSignal): Promise<AnalysisResult> {
  let output: AnalyzerOutput;
  if (kind === "pdf") output = await analyzePdf(buf, signal);
  else if (kind === "image") output = await analyzeImage(buf, signal);
  else output = await analyzeDocx(buf);
  return score(output);
}

/**
 * 근거별 가중치를 더해 위험 점수(0~100)를 만들고 이진 결과와 신뢰도로 바꾼다.
 * 신뢰도는 "표시된 결과"에 대한 확신이라, 위험 점수가 기준선에서 멀수록 높다.
 */
export function score({ findings, regions }: AnalyzerOutput): AnalysisResult {
  const risk = Math.min(100, findings.reduce((s, f) => s + WEIGHT[f.severity], 0));
  const verdict = risk >= SUSPECT_THRESHOLD ? "suspected" : "low_risk";
  const confidence =
    verdict === "suspected"
      ? Math.min(95, 60 + (risk - SUSPECT_THRESHOLD))
      : Math.max(55, 90 - risk);

  const explanations: Finding[] = [...findings].sort((a, b) => WEIGHT[b.severity] - WEIGHT[a.severity]);
  if (!explanations.some((f) => f.severity !== "info")) {
    explanations.push({
      code: "NO_EDIT_TRACE",
      severity: "info",
      source: "metadata",
      message:
        "편집 흔적을 찾지 못했어요. 다만 메타데이터를 지우거나 출력 후 다시 스캔한 위조는 잡히지 않을 수 있어요.",
    });
  }
  explanations.push({
    code: "VERIFY_WITH_ISSUER",
    severity: "info",
    source: "metadata",
    message: "서류에 발급번호(문서확인번호)가 있으면 발급기관 진위확인 페이지에서 원본과 대조해 주세요.",
  });

  return {
    verdict,
    confidence,
    explanations,
    regions,
    isMock: false,
    analyzedAt: new Date().toISOString(),
    notice: RESULT_NOTICE,
  };
}
