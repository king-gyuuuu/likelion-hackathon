import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { analyze } from "../src/analysis/index.js";
import { validateFile } from "../src/validation.js";

/**
 * 실제 대학 재학증명서처럼 "열기 비밀번호는 없고 편집·복사만 막은"(AES-256 권한 암호) 가상 PDF.
 * test/fixtures/*.pdf 는 pikepdf 로 만든 가상 서류다.
 */
const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url));
const run = (buf: Buffer) => analyze(buf, "pdf", new AbortController().signal);
const codes = async (buf: Buffer) => (await run(buf)).explanations.map((e) => e.code);

describe("편집·복사 제한(권한 암호)만 걸린 PDF", () => {
  it("업로드를 막지 않는다", async () => {
    const v = await validateFile(await fixture("clean-permission-locked.pdf"));
    expect(v.ok).toBe(true);
  });

  it("열기 비밀번호가 필요한 PDF 는 여전히 막는다", async () => {
    const v = await validateFile(await fixture("password-required.pdf"));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.error.code).toBe("ENCRYPTED_PDF");
  });

  it("정상 서류는 위조 가능성 낮음이고, 제한이 걸려 있다는 참고 정보를 준다", async () => {
    const buf = await fixture("clean-permission-locked.pdf");
    const r = await run(buf);
    expect(r.verdict).toBe("low_risk");
    expect(r.explanations.map((e) => e.code)).toContain("PDF_PERMISSION_LOCKED");
  });

  it("암호화돼 있어도 메타데이터와 글꼴 검사로 위조를 잡는다", async () => {
    const c = await codes(await fixture("forged-permission-locked.pdf"));
    expect(c).toContain("PDF_IMAGE_EDITOR");
    expect(c).toContain("PDF_MODIFIED_LATER");
    expect(c).toContain("PDF_FONT_MIXED_IN_LINE");
  });
});
