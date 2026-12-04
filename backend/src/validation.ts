import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import type { ApiError, FileKind } from "../../shared/api-types.js";

export interface DetectedType {
  kind: FileKind;
  mimeType: string;
}

export type ValidationResult =
  | { ok: true; type: DetectedType }
  | { ok: false; error: ApiError };

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const UNSUPPORTED: ApiError = {
  code: "UNSUPPORTED_TYPE",
  message:
    "지원하지 않는 형식이에요. JPG·PNG·WEBP 이미지, PDF, Word(.docx) 파일만 올릴 수 있어요.",
};

/** 확장자 대신 파일 앞부분(매직 바이트)으로 형식을 판단한다 */
function sniff(buf: Buffer): DetectedType | "zip" | null {
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") {
    return { kind: "pdf", mimeType: "application/pdf" };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { kind: "image", mimeType: "image/jpeg" };
  }
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: "image", mimeType: "image/png" };
  }
  if (
    buf.subarray(0, 4).toString("latin1") === "RIFF" &&
    buf.subarray(8, 12).toString("latin1") === "WEBP"
  ) {
    return { kind: "image", mimeType: "image/webp" };
  }
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    return "zip";
  }
  return null;
}

export async function validateFile(buf: Buffer): Promise<ValidationResult> {
  if (buf.length === 0) {
    return {
      ok: false,
      error: { code: "EMPTY_FILE", message: "빈 파일이에요. 내용이 있는 파일로 교체해 주세요." },
    };
  }

  const sniffed = sniff(buf);
  if (sniffed === null) return { ok: false, error: UNSUPPORTED };

  if (sniffed === "zip") {
    try {
      const zip = await JSZip.loadAsync(buf);
      if (!zip.file("word/document.xml")) return { ok: false, error: UNSUPPORTED };
      return { ok: true, type: { kind: "document", mimeType: DOCX_MIME } };
    } catch {
      return { ok: false, error: unreadable() };
    }
  }

  if (sniffed.kind === "pdf") {
    try {
      await PDFDocument.load(buf, { updateMetadata: false });
    } catch (err) {
      if (!(err instanceof Error && /encrypt/i.test(`${err.name} ${err.message}`))) {
        return { ok: false, error: unreadable() };
      }
      // 대학 증명서처럼 편집·복사만 막고 열기 비밀번호는 없는 PDF 가 많다. 그런 건 받는다
      const open = await opensWithoutPassword(buf);
      if (open === "password") {
        return {
          ok: false,
          error: {
            code: "ENCRYPTED_PDF",
            message:
              "열 때 비밀번호가 필요한 PDF라 내용을 읽을 수 없어요. 비밀번호를 해제한 파일로 교체해 주세요.",
          },
        };
      }
      if (open === "broken") return { ok: false, error: unreadable() };
    }
    return { ok: true, type: sniffed };
  }

  try {
    await sharp(buf).metadata();
  } catch {
    return { ok: false, error: unreadable() };
  }
  return { ok: true, type: sniffed };
}

/** 암호화된 PDF 를 비밀번호 없이 열 수 있는지 (권한 암호만 걸린 경우) */
async function opensWithoutPassword(buf: Buffer): Promise<"ok" | "password" | "broken"> {
  try {
    const pdf = await getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
      disableFontFace: true,
      verbosity: 0,
    }).promise;
    await pdf.destroy();
    return "ok";
  } catch (err) {
    return err instanceof Error && err.name === "PasswordException" ? "password" : "broken";
  }
}

function unreadable(): ApiError {
  return {
    code: "UNREADABLE_FILE",
    message: "파일이 손상됐거나 읽을 수 없어요. 다른 파일로 교체해 주세요.",
  };
}

/** 브라우저가 latin1 로 보낸 한글 파일명을 utf8 로 되돌린다 */
export function decodeFileName(name: string): string {
  if (/[^\u0000-ÿ]/.test(name)) return name.slice(0, 200);
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  return (decoded.includes("�") ? name : decoded).slice(0, 200);
}
