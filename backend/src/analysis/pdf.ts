import { PDFDocument } from "pdf-lib";
import { PDFDateString, getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { SuspiciousRegion } from "../../../shared/api-types.js";
import { checkEmbeddedImages } from "./pdf-images.js";
import {
  AI_TOOLS,
  IMAGE_EDITORS,
  PDF_EDITORS,
  clamp01,
  formatDate,
  throwIfAborted,
  type AnalyzerOutput,
  type RawFinding,
} from "./types.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_FONT_PAGES = 5;
const MAX_REGIONS = 5;

export async function analyzePdf(buf: Buffer, signal: AbortSignal): Promise<AnalyzerOutput> {
  const findings: RawFinding[] = [];
  findings.push(...(await checkMetadata(buf)));
  findings.push(...checkStructure(buf));
  throwIfAborted(signal);

  const fonts = await checkFonts(buf, signal);
  findings.push(...fonts.findings);
  const overlap = checkTextOverlap(fonts.runs);
  findings.push(...overlap.findings);
  throwIfAborted(signal);
  // 스캔본처럼 그림으로 된 페이지는 그림을 꺼내 직인 복제·덧붙인 글자를 본다
  const images = await checkEmbeddedImages(buf, signal);
  findings.push(...images.findings);
  return { findings, regions: [...fonts.regions, ...overlap.regions, ...images.regions] };
}

/**
 * 원래 글자를 흰 사각형 등으로 가리고 그 위에 새 글자를 쓰면,
 * 보이지 않는 원래 글자와 새 글자가 같은 자리에 겹쳐서 남는다.
 * (똑같은 글자를 두 번 찍어 굵게 보이게 하는 경우는 정상이라 제외)
 */
function checkTextOverlap(runs: TextRun[]): AnalyzerOutput {
  const hits: { a: TextRun; b: TextRun }[] = [];
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const a = runs[i];
      const b = runs[j];
      if (a.page !== b.page || a.text === b.text) continue;
      const ix = Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width) - Math.max(a.rect.x, b.rect.x);
      const iy = Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height) - Math.max(a.rect.y, b.rect.y);
      if (ix <= 0 || iy <= 0) continue;
      const smaller = Math.min(a.rect.width * a.rect.height, b.rect.width * b.rect.height);
      if (smaller > 0 && (ix * iy) / smaller > 0.5) hits.push({ a, b });
    }
  }
  if (hits.length === 0) return { findings: [], regions: [] };

  const regions: SuspiciousRegion[] = hits.slice(0, MAX_REGIONS).map(({ a, b }) => ({
    page: a.page,
    ...pad({
      x: Math.min(a.rect.x, b.rect.x),
      y: Math.min(a.rect.y, b.rect.y),
      width: Math.max(a.rect.x + a.rect.width, b.rect.x + b.rect.width) - Math.min(a.rect.x, b.rect.x),
      height: Math.max(a.rect.y + a.rect.height, b.rect.y + b.rect.height) - Math.min(a.rect.y, b.rect.y),
    }),
    reason: `같은 자리에 "${a.text.slice(0, 20)}"와 "${b.text.slice(0, 20)}"가 겹쳐 있어요.`,
  }));
  const { a, b } = hits[0];
  return {
    findings: [
      {
        code: "PDF_TEXT_OVERLAP",
        severity: "high",
        source: "structure",
        message:
          `${a.page}쪽 같은 자리에 서로 다른 글자 "${a.text.slice(0, 20)}"와 "${b.text.slice(0, 20)}"가 겹쳐 있어요. ` +
          "원래 글자를 가리고 그 위에 새로 쓴 흔적일 수 있어요." +
          (hits.length > 1 ? ` 이런 곳이 모두 ${hits.length}군데 있어요.` : ""),
      },
    ],
    regions,
  };
}

/** 생성 프로그램과 생성·수정 날짜 */
async function checkMetadata(buf: Buffer): Promise<RawFinding[]> {
  const findings: RawFinding[] = [];
  const info = await readInfo(buf);
  const producer = info.producer;
  const creator = info.creator;
  if (info.encrypted) {
    findings.push({
      code: "PDF_PERMISSION_LOCKED",
      severity: "info",
      source: "structure",
      message:
        "편집·복사 제한(권한 암호)이 걸린 PDF예요. 발급기관이 원본을 보호하려고 거는 경우가 많아요. 제한이 걸린 채로도 검사는 했어요.",
    });
  }
  const tools = [creator, producer].filter(Boolean).join(" / ");

  if (AI_TOOLS.test(tools)) {
    findings.push({
      code: "PDF_AI_TOOL",
      severity: "high",
      source: "metadata",
      message: `생성 프로그램 기록에 AI 도구(${tools})가 남아 있어요.`,
    });
  } else if (IMAGE_EDITORS.test(tools)) {
    findings.push({
      code: "PDF_IMAGE_EDITOR",
      severity: "high",
      source: "metadata",
      message: `이미지 편집 프로그램(${tools})으로 만든 PDF예요. 발급기관이 직접 발급한 원본에서는 보통 나오지 않는 기록이에요.`,
    });
  } else if (PDF_EDITORS.test(tools)) {
    findings.push({
      code: "PDF_EDITOR_TOOL",
      severity: "medium",
      source: "metadata",
      message: `PDF 편집 도구(${tools})를 거친 기록이 있어요.`,
    });
  }

  if (!tools) {
    findings.push({
      code: "PDF_NO_PRODUCER",
      severity: "low",
      source: "metadata",
      message: "생성 프로그램 정보가 비어 있어요. 일부러 지웠을 수 있어요.",
    });
  }

  const created = info.created;
  const modified = info.modified;
  if (created && modified) {
    const diff = modified.getTime() - created.getTime();
    if (diff < -60_000) {
      findings.push({
        code: "PDF_DATE_INCONSISTENT",
        severity: "medium",
        source: "metadata",
        message: `수정 날짜(${formatDate(modified)})가 생성 날짜(${formatDate(created)})보다 앞서요. 날짜 정보가 조작됐을 수 있어요.`,
      });
    } else if (diff > DAY_MS) {
      findings.push({
        code: "PDF_MODIFIED_LATER",
        severity: "medium",
        source: "metadata",
        message: `처음 만든 날(${formatDate(created)})보다 ${Math.floor(diff / DAY_MS)}일 뒤(${formatDate(modified)})에 다시 수정됐어요.`,
      });
    } else if (diff > 5 * 60_000) {
      findings.push({
        code: "PDF_MODIFIED",
        severity: "low",
        source: "metadata",
        message: `생성 후 ${Math.round(diff / 60_000)}분 뒤에 다시 저장된 기록이 있어요.`,
      });
    }
  }
  return findings;
}

/** 저장 후 덧붙여 수정한 흔적(증분 업데이트)과 전자서명 */
function checkStructure(buf: Buffer): RawFinding[] {
  const findings: RawFinding[] = [];
  const raw = buf.toString("latin1");
  const signed = /\/ByteRange\s*\[/.test(raw);
  const linearized = /\/Linearized\s/.test(raw.slice(0, 2048));
  const eofCount = (raw.match(/%%EOF/g) ?? []).length;
  const updates = eofCount - 1 - (linearized ? 1 : 0);

  if (signed) {
    findings.push({
      code: "PDF_SIGNED",
      severity: "info",
      source: "structure",
      message:
        "전자서명 정보가 들어 있어요. PDF 뷰어에서 서명이 발급기관 것이고 유효한지 확인해 주세요.",
    });
  }
  if (updates > 0) {
    findings.push({
      code: "PDF_INCREMENTAL_UPDATE",
      severity: signed ? "low" : "medium",
      source: "structure",
      message:
        `처음 저장한 뒤 내용이 ${updates}번 덧붙여 수정됐어요.` +
        (signed ? " 전자서명을 추가할 때도 생기는 기록이라 서명 유효성을 같이 확인해 주세요." : ""),
    });
  }
  return findings;
}

interface TextRun {
  page: number;
  family: string;
  font: string;
  text: string;
  chars: number;
  baseline: number;
  size: number;
  rect: { x: number; y: number; width: number; height: number };
}

/** 같은 줄 안에서 한 부분만 다른 글꼴이면, 그 부분만 나중에 고쳤을 가능성이 있다 */
async function checkFonts(
  buf: Buffer,
  signal: AbortSignal,
): Promise<{ findings: RawFinding[]; regions: SuspiciousRegion[]; runs: TextRun[] }> {
  const pdf = await getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  }).promise;

  const runs: TextRun[] = [];
  try {
    const pages = Math.min(pdf.numPages, MAX_FONT_PAGES);
    for (let p = 1; p <= pages; p++) {
      throwIfAborted(signal);
      const page = await pdf.getPage(p);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      await page.getOperatorList(); // 글꼴 이름을 commonObjs 에 채운다

      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const font = fontName(page.commonObjs, item.fontName);
        const [, , c, d, e, f] = item.transform as number[];
        const height = item.height || Math.hypot(c, d);
        const [x1, y1, x2, y2] = viewport.convertToViewportRectangle([e, f, e + item.width, f + height]);
        runs.push({
          page: p,
          font,
          family: fontFamily(font),
          text: item.str.trim(),
          chars: item.str.replace(/\s/g, "").length,
          baseline: f,
          size: height,
          rect: {
            x: clamp01(Math.min(x1, x2) / viewport.width),
            y: clamp01(Math.min(y1, y2) / viewport.height),
            width: clamp01(Math.abs(x2 - x1) / viewport.width),
            height: clamp01(Math.abs(y2 - y1) / viewport.height),
          },
        });
      }
      page.cleanup();
    }
  } finally {
    await pdf.destroy();
  }

  if (runs.length === 0) {
    return {
      findings: [
        {
          code: "PDF_NO_TEXT",
          severity: "info",
          source: "font",
          message: "글자 정보가 없는 스캔(이미지) PDF예요. 글꼴 검사는 할 수 없었어요.",
        },
      ],
      regions: [],
      runs,
    };
  }

  const totalChars = runs.reduce((s, r) => s + r.chars, 0);
  const familyChars = new Map<string, number>();
  for (const r of runs) familyChars.set(r.family, (familyChars.get(r.family) ?? 0) + r.chars);

  const suspicious: { run: TextRun; lineFont: string }[] = [];
  for (const line of groupLines(runs)) {
    const lineChars = new Map<string, number>();
    for (const r of line) lineChars.set(r.family, (lineChars.get(r.family) ?? 0) + r.chars);
    if (lineChars.size < 2) continue;
    const lineFamily = [...lineChars.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const lineFont = line.find((r) => r.family === lineFamily)!.font;

    for (const r of line) {
      if (r.family === lineFamily) continue;
      const share = (familyChars.get(r.family) ?? 0) / totalChars;
      // 문서 전체에서 드물게 쓰인 글꼴이 다른 글꼴 줄 한가운데 끼어 있을 때만
      if (share < 0.1) suspicious.push({ run: r, lineFont });
    }
  }

  if (suspicious.length === 0) return { findings: [], regions: [], runs };

  const regions: SuspiciousRegion[] = suspicious.slice(0, MAX_REGIONS).map(({ run, lineFont }) => ({
    page: run.page,
    ...pad(run.rect),
    reason: `이 부분만 글꼴(${run.font})이 같은 줄의 다른 글자(${lineFont})와 달라요.`,
  }));
  const first = suspicious[0];
  // 여러 군데에서 똑같이 섞여 있으면 한글·숫자 글꼴을 따로 쓰는 정상 양식일 가능성이 크다
  const systematic = suspicious.length > 3;
  return {
    findings: [
      {
        code: "PDF_FONT_MIXED_IN_LINE",
        severity: systematic ? "low" : "medium",
        source: "font",
        message: systematic
          ? `${suspicious.length}군데에서 같은 줄 안에 글꼴이 섞여 있어요. 한글과 숫자 글꼴을 따로 쓰는 정상 양식일 수도 있어서 표시된 부분을 직접 확인해 주세요.`
          : `${first.run.page}쪽의 "${first.run.text.slice(0, 30)}" 부분만 같은 줄의 다른 글자와 글꼴이 달라요.` +
            (suspicious.length > 1 ? ` 이런 곳이 모두 ${suspicious.length}군데 있어요.` : "") +
            " 그 부분만 나중에 고쳐 넣었을 수 있어요.",
      },
    ],
    regions,
    runs,
  };
}

function fontName(commonObjs: { has(id: string): boolean; get(id: string): unknown }, id: string): string {
  try {
    if (commonObjs.has(id)) {
      const obj = commonObjs.get(id) as { name?: string } | null;
      if (obj?.name) return obj.name.replace(/^[A-Z]{6}\+/, "");
    }
  } catch {
    /* 글꼴 정보가 없으면 내부 id 를 그대로 쓴다 */
  }
  return id;
}

/** NanumGothic-Bold, NanumGothicBold → nanumgothic. 굵게·기울임만 다른 건 같은 글꼴로 본다 */
function fontFamily(name: string): string {
  return name
    .toLowerCase()
    .replace(/[-,_\s]?(bold|italic|oblique|regular|medium|light|semibold|extrabold|black|heavy|thin|mt|ps|psmt)\b/g, "")
    .replace(/[-,_\s]+$/, "");
}

function groupLines(runs: TextRun[]): TextRun[][] {
  const lines: TextRun[][] = [];
  const sorted = [...runs].sort((a, b) => a.page - b.page || b.baseline - a.baseline);
  for (const r of sorted) {
    const last = lines[lines.length - 1];
    const ref = last?.[0];
    if (ref && ref.page === r.page && Math.abs(ref.baseline - r.baseline) <= Math.max(ref.size, r.size) * 0.3) {
      last.push(r);
    } else {
      lines.push([r]);
    }
  }
  return lines;
}

function pad(r: TextRun["rect"]): TextRun["rect"] {
  const px = 0.004;
  const py = 0.003;
  const x = clamp01(r.x - px);
  const y = clamp01(r.y - py);
  return {
    x,
    y,
    width: Math.min(1 - x, r.width + px * 2),
    height: Math.min(1 - y, r.height + py * 2),
  };
}

interface PdfInfo {
  producer: string;
  creator: string;
  created: Date | null;
  modified: Date | null;
  /** 권한 암호(편집·복사 제한)가 걸려 있는지 */
  encrypted: boolean;
}

/**
 * 생성 프로그램과 날짜를 읽는다.
 * 편집·복사 제한이 걸린 PDF 는 정보 칸까지 암호화돼 있어 pdf-lib 로 못 읽으니 pdfjs 로 풀어서 읽는다.
 */
async function readInfo(buf: Buffer): Promise<PdfInfo> {
  try {
    const doc = await PDFDocument.load(buf, { updateMetadata: false });
    return {
      producer: doc.getProducer()?.trim() ?? "",
      creator: doc.getCreator()?.trim() ?? "",
      created: doc.getCreationDate() ?? null,
      modified: doc.getModificationDate() ?? null,
      encrypted: false,
    };
  } catch (err) {
    if (!(err instanceof Error && /encrypt/i.test(`${err.name} ${err.message}`))) throw err;
  }

  const pdf = await getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  try {
    const info = (await pdf.getMetadata()).info as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const date = (v: unknown) => (typeof v === "string" ? PDFDateString.toDateObject(v) : null);
    return {
      producer: text(info.Producer),
      creator: text(info.Creator),
      created: date(info.CreationDate),
      modified: date(info.ModDate),
      encrypted: true,
    };
  } finally {
    await pdf.destroy();
  }
}
