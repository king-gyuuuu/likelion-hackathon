/**
 * 스캔본처럼 페이지 대부분이 그림 한 장인 PDF 에서 그림을 꺼내,
 * 사진 파일과 같은 2차 픽셀 검사(직인 복제, 순수 검정 글자)를 돌린다.
 * 찾은 의심 영역은 그림 안 좌표를 PDF 페이지 좌표로 바꿔 돌려준다.
 */
import { ImageKind, OPS, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import type { SuspiciousRegion } from "../../../shared/api-types.js";
import { copyMove, decodeRgb, pureBlackText } from "./image-forensics.js";
import { clamp01, throwIfAborted, type AnalyzerOutput, type RawFinding } from "./types.js";

const MAX_PAGES = 3;
/** 페이지 넓이의 이만큼 이상을 덮는 그림만 검사한다 (로고·도장 이미지는 제외) */
const MIN_PAGE_COVERAGE = 0.5;
const MIN_PIXELS = 300 * 300;

type Matrix = [number, number, number, number, number, number];

interface RawImage {
  width: number;
  height: number;
  kind: number;
  data: Uint8Array | Uint8ClampedArray;
}

interface PlacedImage {
  page: number;
  image: RawImage;
  /** 페이지 안 위치 (0~1 비율, 왼쪽 위 원점) */
  rect: { x: number; y: number; width: number; height: number };
}

export async function checkEmbeddedImages(buf: Buffer, signal: AbortSignal): Promise<AnalyzerOutput> {
  const placed = await extractPageImages(buf, signal);
  const findings: RawFinding[] = [];
  const regions: SuspiciousRegion[] = [];
  const seen = new Set<string>();

  for (const p of placed) {
    throwIfAborted(signal);
    const png = await toPng(p.image);
    if (!png) continue;
    const results = [pureBlackText(await decodeRgb(png)), await copyMove(png)];
    for (const r of results) {
      for (const f of r.findings) {
        if (seen.has(f.code)) continue; // 같은 종류의 근거는 한 번만
        seen.add(f.code);
        findings.push({ ...f, message: `${p.page}쪽 스캔 이미지에서: ${f.message}` });
      }
      regions.push(...r.regions.map((g) => toPageRegion(g, p)));
    }
  }

  if (placed.length > 0 && findings.length === 0) {
    findings.push({
      code: "PDF_SCAN_IMAGE_CHECKED",
      severity: "info",
      source: "ela",
      message: "그림으로 된 페이지를 꺼내 직인 복제·덧붙인 글자 흔적을 검사했는데 찾지 못했어요.",
    });
  }
  return { findings, regions };
}

async function extractPageImages(buf: Buffer, signal: AbortSignal): Promise<PlacedImage[]> {
  const pdf = await getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    isOffscreenCanvasSupported: false, // 그림을 비트맵이 아닌 픽셀 배열로 받는다
    verbosity: 0,
  }).promise;

  const out: PlacedImage[] = [];
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
      throwIfAborted(signal);
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const ops = await page.getOperatorList();

      let ctm: Matrix = [1, 0, 0, 1, 0, 0];
      const stack: Matrix[] = [];
      let best: PlacedImage | null = null;
      let bestArea = 0;

      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i] as unknown[];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
        else if (fn === OPS.transform) ctm = multiply(args as Matrix, ctm);
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
          const image =
            fn === OPS.paintInlineImageXObject ? (args[0] as RawImage) : await getImage(page, String(args[0]));
          if (!image?.data || image.width * image.height < MIN_PIXELS) continue;

          // 그림은 (0,0)~(1,1) 단위 사각형에 그려지고 현재 변환 행렬로 페이지에 놓인다
          const corners = [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ].map(([u, v]) => [u * ctm[0] + v * ctm[2] + ctm[4], u * ctm[1] + v * ctm[3] + ctm[5]]);
          const xs = corners.map((c) => c[0]);
          const ys = corners.map((c) => c[1]);
          const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([
            Math.min(...xs),
            Math.min(...ys),
            Math.max(...xs),
            Math.max(...ys),
          ]);
          const rect = {
            x: clamp01(Math.min(x1, x2) / viewport.width),
            y: clamp01(Math.min(y1, y2) / viewport.height),
            width: clamp01(Math.abs(x2 - x1) / viewport.width),
            height: clamp01(Math.abs(y2 - y1) / viewport.height),
          };
          const area = rect.width * rect.height;
          if (area >= MIN_PAGE_COVERAGE && area > bestArea) {
            bestArea = area;
            best = { page: n, image, rect };
          }
        }
      }
      if (best) out.push(best);
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }
  return out;
}

function getImage(page: { objs: PdfObjs; commonObjs: PdfObjs }, id: string): Promise<RawImage | null> {
  const store = id.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    try {
      store.get(id, (img: unknown) => resolve((img as RawImage) ?? null));
    } catch {
      resolve(null);
    }
  });
}

interface PdfObjs {
  get(id: string, callback: (data: unknown) => void): unknown;
}

/** PDF 규칙대로 새 변환을 현재 변환 앞에 곱한다 */
function multiply(m: Matrix, c: Matrix): Matrix {
  return [
    m[0] * c[0] + m[1] * c[2],
    m[0] * c[1] + m[1] * c[3],
    m[2] * c[0] + m[3] * c[2],
    m[2] * c[1] + m[3] * c[3],
    m[4] * c[0] + m[5] * c[2] + c[4],
    m[4] * c[1] + m[5] * c[3] + c[5],
  ];
}

/** pdfjs 픽셀 배열 → 검사용 PNG (긴 변 1600px 이하) */
async function toPng(img: RawImage): Promise<Buffer | null> {
  const { width, height, kind } = img;
  let rgb: Buffer;
  if (kind === ImageKind.RGB_24BPP) {
    rgb = Buffer.from(img.data.buffer, img.data.byteOffset, width * height * 3);
  } else if (kind === ImageKind.RGBA_32BPP) {
    rgb = Buffer.alloc(width * height * 3);
    for (let i = 0, j = 0; j < rgb.length; i += 4, j += 3) {
      rgb[j] = img.data[i];
      rgb[j + 1] = img.data[i + 1];
      rgb[j + 2] = img.data[i + 2];
    }
  } else if (kind === ImageKind.GRAYSCALE_1BPP) {
    // 흑백 1비트: 한 줄이 바이트 단위로 채워져 있다
    const rowBytes = Math.ceil(width / 8);
    rgb = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (img.data[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
        const v = bit ? 255 : 0;
        const j = (y * width + x) * 3;
        rgb[j] = rgb[j + 1] = rgb[j + 2] = v;
      }
    }
  } else {
    return null;
  }
  return sharp(rgb, { raw: { width, height, channels: 3 } })
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
}

/** 그림 안 비율 좌표 → 페이지 비율 좌표 */
function toPageRegion(g: SuspiciousRegion, p: PlacedImage): SuspiciousRegion {
  return {
    ...g,
    page: p.page,
    x: clamp01(p.rect.x + g.x * p.rect.width),
    y: clamp01(p.rect.y + g.y * p.rect.height),
    width: g.width * p.rect.width,
    height: g.height * p.rect.height,
  };
}
