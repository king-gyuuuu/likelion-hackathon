/**
 * 2차 검사 중 이미지 픽셀을 직접 보는 검사들 (docs: 2차_외부프로그램_수정흔적_탐지방법)
 * - EXIF 썸네일 불일치 (①)
 * - 순수 검정(#000000) 글자 (④ 노이즈·질감 불일치)
 * - 복사-붙여넣기 (③ Copy-Move)
 */
import exifr from "exifr";
import sharp from "sharp";
import type { SuspiciousRegion } from "../../../shared/api-types.js";
import { clamp01, type AnalyzerOutput } from "./types.js";

export interface DecodedImage {
  data: Buffer;
  width: number;
  height: number;
  channels: 1 | 2 | 3 | 4;
}

/** 방향을 바로잡고 최대 1600px, RGB 로 푼다 */
export async function decodeRgb(buf: Buffer): Promise<DecodedImage> {
  const { data, info } = await sharp(buf, { failOn: "none" })
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels as DecodedImage["channels"] };
}

const EMPTY: AnalyzerOutput = { findings: [], regions: [] };

/* ───────── ① EXIF 썸네일 불일치 ───────── */

/**
 * 사진 안에 들어 있는 작은 미리보기(썸네일)가 본 이미지와 다르면,
 * 본 이미지만 고치고 썸네일은 원본 그대로 남았을 가능성이 크다.
 */
export async function thumbnailMismatch(buf: Buffer): Promise<AnalyzerOutput> {
  let thumb: Uint8Array | undefined;
  try {
    thumb = await exifr.thumbnail(buf);
  } catch {
    return EMPTY;
  }
  if (!thumb || thumb.length < 100) return EMPTY;

  const tiny = (input: Buffer) =>
    sharp(input, { failOn: "none" }).resize(32, 32, { fit: "fill" }).grayscale().raw().toBuffer();
  let a: Buffer;
  let b: Buffer;
  try {
    [a, b] = await Promise.all([tiny(buf), tiny(Buffer.from(thumb))]);
  } catch {
    return EMPTY;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
  const mean = diff / a.length;
  if (mean < 25) return EMPTY;

  return {
    findings: [
      {
        code: "IMG_THUMBNAIL_MISMATCH",
        severity: "high",
        source: "exif",
        message:
          "파일 안에 저장된 미리보기(썸네일)가 실제 이미지와 달라요. 본 이미지만 고치고 미리보기는 원본 그대로 남았을 수 있어요.",
      },
    ],
    regions: [],
  };
}

/* ───────── ④ 순수 검정 글자 ───────── */

/**
 * 스캔·촬영한 문서는 글자도 노이즈가 섞여 완전한 검정(0,0,0)이 거의 없다.
 * 그런데 일부 영역만 완전한 검정이면 나중에 디지털로 덧붙인 글자일 수 있다.
 * 문서 전체가 완전한 검정이면(처음부터 디지털로 만든 문서) 검사하지 않는다.
 */
export function pureBlackText(img: DecodedImage): AnalyzerOutput {
  const { data, width, height, channels } = img;
  const block = Math.max(16, Math.round(Math.min(width, height) / 40));
  const cols = Math.ceil(width / block);
  const rows = Math.ceil(height / block);
  const dark = new Uint32Array(cols * rows);
  const exact = new Uint32Array(cols * rows);
  let totalDark = 0;
  let totalExact = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (0.299 * r + 0.587 * g + 0.114 * b >= 80) continue;
      const cell = Math.floor(y / block) * cols + Math.floor(x / block);
      dark[cell]++;
      totalDark++;
      if (r === 0 && g === 0 && b === 0) {
        exact[cell]++;
        totalExact++;
      }
    }
  }
  if (totalDark < 200 || totalExact / totalDark > 0.3) return EMPTY;

  const minExact = Math.max(15, block * block * 0.01);
  const flags = new Float64Array(cols * rows);
  for (let c = 0; c < flags.length; c++) {
    if (exact[c] >= minExact && exact[c] / dark[c] > 0.5) flags[c] = 1;
  }
  const components = connectedComponents(flags, cols, rows).sort((a, b) => b.length - a.length).slice(0, 3);
  if (components.length === 0) return EMPTY;

  const regions = components.map((cells) =>
    cellsToRegion(cells, cols, block, width, height, "이 부분 글자만 완전한 검정(#000000)이에요."),
  );
  return {
    findings: [
      {
        code: "IMG_PURE_BLACK_TEXT",
        severity: "medium",
        source: "ela",
        message: `스캔·촬영한 문서인데 ${regions.length}개 영역의 글자만 노이즈 없는 완전한 검정이에요. 나중에 디지털로 덧붙인 글자일 수 있어요.`,
      },
    ],
    regions,
  };
}

/* ───────── ③ 복사-붙여넣기 ───────── */

const CM_BLOCK = 16;
const CM_STEP = 4;

/**
 * 같은 이미지 안에서 똑같은 덩어리가 두 군데 있는지 찾는다 (직인·숫자 복제).
 * 블록마다 모양 지문을 만들고, 같은 지문들이 "같은 방향·거리"로 많이 겹치면 복제로 본다.
 * 글자가 반복되는 정상 문서와 구분하려고 가로·세로 모두 일정 크기 이상인 덩어리만 남긴다.
 */
export async function copyMove(buf: Buffer): Promise<AnalyzerOutput> {
  const { data, info } = await sharp(buf, { failOn: "none" })
    .rotate()
    .resize({ width: 600, height: 600, fit: "inside", withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  if (width < CM_BLOCK * 4 || height < CM_BLOCK * 4) return EMPTY;

  const buckets = new Map<string, number[]>();
  const cell = CM_BLOCK / 4;
  for (let y = 0; y + CM_BLOCK <= height; y += CM_STEP) {
    for (let x = 0; x + CM_BLOCK <= width; x += CM_STEP) {
      const cells: number[] = [];
      let sum = 0;
      let sq = 0;
      for (let cy = 0; cy < 4; cy++) {
        for (let cx = 0; cx < 4; cx++) {
          let s = 0;
          for (let yy = 0; yy < cell; yy++) {
            const row = (y + cy * cell + yy) * width + x + cx * cell;
            for (let xx = 0; xx < cell; xx++) s += data[row + xx];
          }
          const v = s / (cell * cell);
          cells.push(v);
          sum += v;
          sq += v * v;
        }
      }
      const mean = sum / 16;
      const std = Math.sqrt(Math.max(0, sq / 16 - mean * mean));
      if (std < 12) continue; // 빈 배경은 어디나 같아서 뺀다
      const key = `${Math.round(mean / 8)}|${cells.map((v) => Math.round((v - mean) / 6)).join(",")}`;
      const list = buckets.get(key);
      if (list) list.push(y * width + x);
      else buckets.set(key, [y * width + x]);
    }
  }

  // 같은 지문 쌍의 이동 방향·거리별로 표를 모은다
  const votes = new Map<string, number[]>();
  for (const positions of buckets.values()) {
    if (positions.length < 2 || positions.length > 10) continue; // 너무 흔한 무늬(직선, 반복 글자)는 뺀다
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        let a = positions[i];
        let b = positions[j];
        let dx = (b % width) - (a % width);
        let dy = Math.floor(b / width) - Math.floor(a / width);
        if (Math.hypot(dx, dy) < CM_BLOCK * 2) continue;
        if (dx < 0 || (dx === 0 && dy < 0)) {
          [a, b] = [b, a];
          dx = -dx;
          dy = -dy;
        }
        const k = `${Math.round(dx / CM_STEP)},${Math.round(dy / CM_STEP)}`;
        const list = votes.get(k);
        if (list) list.push(a);
        else votes.set(k, [a]);
      }
    }
  }

  const regions: SuspiciousRegion[] = [];
  for (const [k, sources] of [...votes.entries()].sort((a, b) => b[1].length - a[1].length)) {
    if (sources.length < 20 || regions.length >= 4) break;
    const xs = sources.map((p) => p % width);
    const ys = sources.map((p) => Math.floor(p / width));
    const x0 = Math.min(...xs);
    const y0 = Math.min(...ys);
    const w = Math.max(...xs) + CM_BLOCK - x0;
    const h = Math.max(...ys) + CM_BLOCK - y0;
    if (w < CM_BLOCK * 2.5 || h < CM_BLOCK * 2.5) continue; // 한 줄짜리 글자 반복은 제외
    const density = sources.length / (((w - CM_BLOCK) / CM_STEP + 1) * ((h - CM_BLOCK) / CM_STEP + 1));
    if (density < 0.15) continue;
    const [sx, sy] = k.split(",").map((n) => Number(n) * CM_STEP);
    const box = (bx: number, by: number) => ({
      page: 1,
      x: clamp01(bx / width),
      y: clamp01(by / height),
      width: Math.min(1 - clamp01(bx / width), w / width),
      height: Math.min(1 - clamp01(by / height), h / height),
    });
    regions.push({ ...box(x0, y0), reason: "똑같은 모양이 있는 곳 (2곳 중 1). 어느 쪽이 원본인지는 직접 확인해 주세요." });
    regions.push({ ...box(x0 + sx, y0 + sy), reason: "똑같은 모양이 있는 곳 (2곳 중 2). 어느 쪽이 원본인지는 직접 확인해 주세요." });
  }
  if (regions.length === 0) return EMPTY;

  return {
    findings: [
      {
        code: "IMG_COPY_MOVE",
        severity: "high",
        source: "ela",
        message:
          "같은 이미지 안에서 똑같은 덩어리가 두 군데 있어요. 직인이나 숫자를 복사해서 붙였을 수 있어요. 같은 도장을 두 번 찍은 정상 문서인지 확인해 주세요.",
      },
    ],
    regions,
  };
}

/* ───────── 공통 ───────── */

export function connectedComponents(flags: ArrayLike<number>, cols: number, rows: number): number[][] {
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
      const neighbors = [x > 0 ? i - 1 : -1, x < cols - 1 ? i + 1 : -1, y > 0 ? i - cols : -1, y < rows - 1 ? i + cols : -1];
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

export function cellsToRegion(
  cells: number[],
  cols: number,
  block: number,
  width: number,
  height: number,
  reason: string,
): SuspiciousRegion {
  const xs = cells.map((i) => i % cols);
  const ys = cells.map((i) => Math.floor(i / cols));
  const x = clamp01((Math.min(...xs) * block) / width);
  const y = clamp01((Math.min(...ys) * block) / height);
  return {
    page: 1,
    x,
    y,
    width: Math.min(1 - x, ((Math.max(...xs) + 1) * block) / width - x),
    height: Math.min(1 - y, ((Math.max(...ys) + 1) * block) / height - y),
    reason,
  };
}
