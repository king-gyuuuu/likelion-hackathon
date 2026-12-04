import exifr from "exifr";
import sharp from "sharp";
import {
  cellsToRegion,
  connectedComponents,
  copyMove,
  decodeRgb,
  pureBlackText,
  thumbnailMismatch,
  type DecodedImage,
} from "./image-forensics.js";
import { AI_TOOLS, IMAGE_EDITORS, formatDate, throwIfAborted, type AnalyzerOutput, type RawFinding } from "./types.js";

/** 파일 안에 남은 AI 생성 표시. C2PA, IPTC 디지털 출처, Stable Diffusion 파라미터 등 (3차) */
const AI_MARKERS =
  /trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|c2pa|Made with Google AI|SynthID|parameters\x00|Midjourney|Stable Diffusion|DALL[·-]?E/i;

const isJpeg = (buf: Buffer) => buf[0] === 0xff && buf[1] === 0xd8;

export async function analyzeImage(buf: Buffer, signal: AbortSignal): Promise<AnalyzerOutput> {
  const findings: RawFinding[] = [];
  const regions: AnalyzerOutput["regions"] = [];
  const add = (o: AnalyzerOutput) => {
    findings.push(...o.findings);
    regions.push(...o.regions);
  };

  findings.push(...(await checkMetadata(buf)));
  add(await thumbnailMismatch(buf));
  throwIfAborted(signal);

  const decoded = await decodeRgb(buf);
  if (isJpeg(buf)) {
    add(await errorLevelAnalysis(decoded));
  } else {
    findings.push({
      code: "IMG_ELA_SKIPPED",
      severity: "info",
      source: "ela",
      message: "PNG·스크린샷처럼 손실 압축이 아닌 파일이라 압축 흔적(ELA) 검사는 하지 않았어요.",
    });
  }
  throwIfAborted(signal);
  add(pureBlackText(decoded));
  throwIfAborted(signal);
  add(await copyMove(buf));
  return { findings, regions };
}

async function checkMetadata(buf: Buffer): Promise<RawFinding[]> {
  const findings: RawFinding[] = [];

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
  if (!meta || Object.keys(meta).length === 0) {
    if (isJpeg(buf)) {
      findings.push({
        code: "IMG_NO_METADATA",
        severity: "info",
        source: "exif",
        message:
          "촬영·편집 정보(메타데이터)가 하나도 없어요. 메신저로 받은 파일이면 정보가 지워져 검사가 약해지니, 원본 파일(이메일 첨부 등)로 받아 주세요.",
      });
    }
    return findings;
  }

  // 편집 프로그램 기록: EXIF Software, XMP CreatorTool, XMP 편집 이력(History)의 softwareAgent
  const history = collectStrings(meta.History, "softwareAgent");
  const software = unique(
    [meta.Software, meta.CreatorTool, meta.ProcessingSoftware, ...history].filter(
      (v): v is string => typeof v === "string" && v.trim() !== "",
    ),
  ).join(" / ");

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
      message:
        `이미지 편집 프로그램(${software})으로 저장한 기록이 있어요.` +
        (history.length > 0 ? ` 편집 이력에 ${history.length}번 저장한 기록이 남아 있어요.` : ""),
    });
  }

  const original = asDate(meta.DateTimeOriginal ?? meta.CreateDate);
  const modified = asDate(meta.ModifyDate);
  if (original && modified && modified.getTime() - original.getTime() > 60_000) {
    findings.push({
      code: "IMG_MODIFIED_AFTER_CAPTURE",
      severity: "medium",
      source: "exif",
      message: `처음 만든 날(${formatDate(original)}) 뒤 ${formatDate(modified)}에 다시 저장된 기록이 있어요.`,
    });
  }

  // 스캐너·카메라 이름은 위조 근거가 아니다. 참고로만 알려 준다
  const device = [meta.Make, meta.Model].filter((v) => typeof v === "string" && v.trim()).join(" ");
  if (device) {
    findings.push({
      code: "IMG_DEVICE_INFO",
      severity: "info",
      source: "exif",
      message: `촬영·스캔 기기 정보(${device})가 있어요. 기기 정보 자체는 위조 근거가 아니에요.`,
    });
  }
  return findings;
}

/**
 * ② ELA(오류 수준 분석): 같은 품질로 다시 압축했을 때 오차가 주변과 크게 다른 영역을 찾는다.
 * 붙여 넣거나 고친 부분은 압축 이력이 달라 튀는 경우가 많다. 글자 경계에서도 나타날 수 있어 보조 지표로만 쓴다.
 * JPEG 에만 의미가 있다.
 */
async function errorLevelAnalysis({ data: original, width, height, channels }: DecodedImage): Promise<AnalyzerOutput> {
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

  const regions = components.map((cells) =>
    cellsToRegion(cells, cols, block, width, height, "이 영역만 압축 흔적이 주변과 달라요."),
  );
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

/** XMP History 처럼 모양이 제각각인 값에서 특정 이름의 문자열을 모두 모은다 */
function collectStrings(node: unknown, key: string, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((n) => collectStrings(n, key, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === key) {
        if (typeof v === "string") out.push(v);
        else if (Array.isArray(v)) v.filter((s): s is string => typeof s === "string").forEach((s) => out.push(s));
      } else collectStrings(v, key, out);
    }
  }
  return out;
}

function unique(xs: string[]): string[] {
  return [...new Set(xs.map((s) => s.trim()))];
}

function asDate(v: unknown): Date | null {
  return v instanceof Date && !Number.isNaN(v.getTime()) ? v : null;
}
