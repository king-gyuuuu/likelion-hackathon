import JSZip from "jszip";
import type { Finding } from "../../../shared/api-types.js";
import { formatDate, type AnalyzerOutput } from "./types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function analyzeDocx(buf: Buffer): Promise<AnalyzerOutput> {
  const findings: Finding[] = [
    {
      code: "DOCX_EDITABLE_FORMAT",
      severity: "info",
      source: "structure",
      message:
        "Word 파일은 누구나 내용을 고칠 수 있는 형식이라 원본 증명서로 보기 어려워요. 발급기관이 발급한 PDF 원본을 요청해 주세요.",
    },
  ];

  const zip = await JSZip.loadAsync(buf);
  const core = (await zip.file("docProps/core.xml")?.async("string")) ?? "";
  const document = (await zip.file("word/document.xml")?.async("string")) ?? "";

  const creator = tag(core, "dc:creator");
  const lastModifiedBy = tag(core, "cp:lastModifiedBy");
  const revision = Number(tag(core, "cp:revision") ?? "0");
  const created = date(tag(core, "dcterms:created"));
  const modified = date(tag(core, "dcterms:modified"));

  if (/<w:(ins|del)\b/.test(document)) {
    findings.push({
      code: "DOCX_TRACKED_CHANGES",
      severity: "medium",
      source: "structure",
      message: "변경 내용 추적 기록(추가·삭제된 글자)이 남아 있어요. 내용이 고쳐졌다는 뜻이에요.",
    });
  }
  if (creator && lastModifiedBy && creator !== lastModifiedBy) {
    findings.push({
      code: "DOCX_DIFFERENT_EDITOR",
      severity: "medium",
      source: "metadata",
      message: `처음 작성한 사람(${creator})과 마지막으로 수정한 사람(${lastModifiedBy})이 달라요.`,
    });
  }
  if (created && modified && modified.getTime() - created.getTime() > DAY_MS) {
    findings.push({
      code: "DOCX_MODIFIED_LATER",
      severity: "low",
      source: "metadata",
      message: `작성일(${formatDate(created)}) 이후 ${formatDate(modified)}에 다시 수정됐어요.`,
    });
  } else if (revision > 3) {
    findings.push({
      code: "DOCX_MANY_REVISIONS",
      severity: "low",
      source: "metadata",
      message: `${revision}번 저장된 기록이 있어요.`,
    });
  }

  return { findings, regions: [] };
}

function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`));
  return m ? m[1].trim() || null : null;
}

function date(value: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
