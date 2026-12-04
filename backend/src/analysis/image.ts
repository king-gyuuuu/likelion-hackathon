import exifr from "exifr";
import sharp from "sharp";
import type { Finding, SuspiciousRegion } from "../../../shared/api-types.js";
import { AI_TOOLS, IMAGE_EDITORS, clamp01, formatDate, throwIfAborted, type AnalyzerOutput } from "./types.js";

/** 파일 안에 남은 AI 생성 표시. C2PA, IPTC 디지털 출처, Stable Diffusion 파라미터 등 */
const AI_MARKERS =
  /trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|c2pa|Made with Google AI|SynthID|parameters\x00|Midjourney|Stable Diffusion|DALL[·-]?E/i;

export async function analyzeImage(buf: Buffer, signal: AbortSignal): Promise<AnalyzerOutput> {
  const findings: Finding[] = [];
  findings.push(...(await checkMetadata(buf)));
  throwIfAborted(signal);

  const ela = await errorLevelAnalysis(buf);
  findings.push(...ela.findings);
  return { findings, regions: ela.regions };
}

async function checkMetadata(buf: Buffer): Promise<Finding[]> {
  const findings: Finding[] = [];

  if (AI_MARKERS.test(buf.toString("latin1"))) {
    findings.push({
      code: "IMG_AI_MARK",
      severity: "high",
      source: "metadata",
      message: "AI로 생성하거나 편집했다는 표시(메타데이터)가 파일 안에 들어 있어요.",
    });
  }

  let meta: Record<string, unknown> | undefined;
  try {
    meta = await exifr.parse(buf, { tiff: true, xmp: true, iptc: true, mergeOutput: true });
  } catch {
    meta = undefined;
  }
  if (!meta) return findings;

  const software = [meta.Software, meta.CreatorTool, meta.ProcessingSoftware]
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .join(" / ");

  if (software && AI_TOOLS.test(software) && findings.length === 0) {
    findings.push({
      code: "IMG_AI_TOOL",
      severity: "high",
      source: "exif",
      message: `AI 도구(${software}) 기록이 남아 있어요.`,
    });
  } else if (software && IMAGE_EDITORS.test(software)) {
    findings.push({
      code: "IMG_EDITOR",
      severity: "high",
      source: "exif",
      message: `이미지 편집 프로그램(${software})으로 저장한 기록이 있어요.`,
    });
  }

  const original = meta.DateTimeOriginal;
  const modified = meta.ModifyDate;
  if (original instanceof Date && modified instanceof Date) {
    const diff = modified.getTime() - original.getTime();
    if (diff > 60_000) {
      findings.push({
        code: "IMG_MODIFIED_AFTER_CAPTURE",
        severity: "medium",
        source: "exif",
        message: `촬영(${formatDate(original)}) 후 ${formatDate(modified)}에 다시 저장된 기록이 있어요.`,
      });
    }
  }
  return findings;
}

/**
 * ELA(오류 수준 분석): 같은 품질로 다시 압축했을 때 오차가 주변과 크게 다른 영역을 찾는다.
 * 붙여 넣거나 고친 부분은 압축 이력이 달라 튀는 경우가 많다. 글자 경계에서도 나타날 수 있어 보조 지표로만 쓴다.
 */
async function errorLevelAnalysis(buf: Buffer): Promise<AnalyzerOutput> {
  const { data: original, info } = await sharp(buf, { failOn: "none" })
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const recompressed = await sharp(original, { raw: { width, height, channels } })
    .jpeg({ quality: 90 })
    .raw()
    .toBuffer();

  const block = Math.max(16, Math.round(Math.min(width, height) / 24));
  const cols = Math.ceil(width / block);
  const rows = Math.ceil(height / block);
  const errors = new Float64Array(cols * rows);

  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      let sum = 0;
      let count = 0;
      const yEnd = Math.min(height, (by + 1) * block);
      const xEnd = Math.min(width, (bx + 1) * block);
      for (let y = by * block; y < yEnd; y++) {
        for (let x = bx * block; x < xEnd; x++) {
          const i = (y * width + x) * channels;
          for (let c = 0; c < channels; c++) sum += Math.abs(original[i + c] - recompressed[i + c]);
          count += channels;
        }
      }
      errors[by * cols + bx] = count ? sum / count : 0;
    }
  }

  const mean = errors.reduce((s, v) => s + v, 0) / errors.length;
  const std = Math.sqrt(errors.reduce((s, v) => s + (v - mean) ** 2, 0) / errors.length);
  const threshold = Math.max(mean + 3.5 * std, mean * 2.5, 3);
  const flagged = errors.map((v) => (v > threshold ? 1 : 0));

  const components = connectedComponents(flagged, cols, rows)
    .filter((c) => c.length >= 2)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3);

  if (components.length === 0) return { findings: [], regions: [] };

  const regions: SuspiciousRegion[] = components.map((cells) => {
    const xs = cells.map((i) => i % cols);
    const ys = cells.map((i) => Math.floor(i / cols));
    const x = (Math.min(...xs) * block) / width;
    const y = (Math.min(...ys) * block) / height;
    return {
      page: 1,
      x: clamp01(x),
      y: clamp01(y),
      width: Math.min(1 - x, ((Math.max(...xs) + 1) * block) / width - x),
      height: Math.min(1 - y, ((Math.max(...ys) + 1) * block) / height - y),
      reason: "이 영역만 압축 흔적이 주변과 달라요.",
    };
  });

  return {
    findings: [
      {
        code: "IMG_ELA_ANOMALY",
        severity: "low",
        source: "ela",
        message: `이미지의 ${regions.length}개 영역에서 압축 흔적이 주변과 달라요. 붙여 넣거나 고친 부분일 수 있지만, 글자 경계처럼 정상인 곳에서도 나타나서 보조 지표로만 봐 주세요.`,
      },
    ],
    regions,
  };
}

function connectedComponents(flags: Float64Array, cols: number, rows: number): number[][] {
  const seen = new Uint8Array(flags.length);
  const result: number[][] = [];
  for (let start = 0; start < flags.length; start++) {
    if (!flags[start] || seen[start]) continue;
    const stack = [start];
    const cells: number[] = [];
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      cells.push(i);
      const x = i % cols;
      const y = Math.floor(i / cols);
      const neighbors = [
        x > 0 ? i - 1 : -1,
        x < cols - 1 ? i + 1 : -1,
        y > 0 ? i - cols : -1,
        y < rows - 1 ? i + cols : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && flags[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    result.push(cells);
  }
  return result;
}
