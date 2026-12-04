import { ApiError } from "@google/genai";
import { describe, expect, it } from "vitest";
import { GeminiExtractor } from "../src/extraction/gemini.js";
import { ExtractionError } from "../src/extraction/types.js";
import { careerDocx, fields } from "./fixtures.js";

type Call = { model: string; contents: { parts: Record<string, unknown>[] }[]; config: Record<string, unknown> };

/** 실제 Google 호출 대신 generateContent 를 바꿔 끼운다 */
function stubbed(reply: (call: Call) => Promise<{ text?: string }>) {
  const extractor = new GeminiExtractor("test-key", "gemini-test", [1, 1]);
  const calls: Call[] = [];
  (extractor as unknown as { ai: { models: { generateContent: (c: Call) => Promise<unknown> } } }).ai.models.generateContent =
    async (call: Call) => {
      calls.push(call);
      return reply(call);
    };
  return { extractor, calls };
}

const NONE = { likelihood: "none", summary: "흔적 없음.", findings: [] };
const pdfInput = { buf: Buffer.from("%PDF-1.7 test"), kind: "pdf" as const, mimeType: "application/pdf", originalName: "성적증명서.pdf" };

describe("Gemini 서류 읽기", () => {
  it("PDF 를 inlineData 로 보내고 JSON 스키마로 받은 값을 돌려준다", async () => {
    const expected = fields({ docType: "graduation" });
    const { extractor, calls } = stubbed(async () => ({ text: JSON.stringify({ fields: expected, aiTraces: NONE }) }));
    const result = await extractor.extract(pdfInput, new AbortController().signal);

    expect(result.fields).toEqual(expected);
    expect(result.aiTraces).toEqual(NONE);
    const call = calls[0];
    expect(call.model).toBe("gemini-test");
    expect(call.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "application/pdf", data: pdfInput.buf.toString("base64") } });
    expect(call.config.responseMimeType).toBe("application/json");
    expect(call.config.responseJsonSchema).toBeTruthy();
    expect(call.config.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("Word 파일은 변경 추적으로 지운 글자를 빼고 본문 텍스트로 보낸다", async () => {
    const { extractor, calls } = stubbed(async () => ({ text: JSON.stringify({ fields: fields({ docType: "career" }), aiTraces: NONE }) }));
    await extractor.extract(
      { buf: await careerDocx({ tampered: true }), kind: "document", mimeType: "application/msword", originalName: "경력.docx" },
      new AbortController().signal,
    );
    const text = String(calls[0].contents[0].parts[0].text);
    expect(text).toContain("2024.02");
    expect(text).not.toContain("2021.09");
  });

  it("스키마에 Gemini 가 지원하는 키워드만 쓴다", async () => {
    const { extractor, calls } = stubbed(async () => ({ text: JSON.stringify({ fields: fields({ docType: "other" }), aiTraces: NONE }) }));
    await extractor.extract(pdfInput, new AbortController().signal);
    const allowed = new Set(["$id", "$defs", "$ref", "$anchor", "type", "format", "title", "description", "enum", "items", "prefixItems", "minItems", "maxItems", "minimum", "maximum", "anyOf", "oneOf", "properties", "additionalProperties", "required", "propertyOrdering"]);
    const used = new Set<string>();
    const walk = (node: unknown, inProperties = false): void => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n));
      if (!node || typeof node !== "object") return;
      for (const [k, v] of Object.entries(node)) {
        if (!inProperties) used.add(k);
        walk(v, k === "properties" || k === "$defs");
      }
    };
    walk(calls[0].config.responseJsonSchema);
    expect([...used].filter((k) => !allowed.has(k))).toEqual([]);
  });

  it("형식이 틀린 응답은 거부한다", async () => {
    const { extractor } = stubbed(async () => ({ text: JSON.stringify({ fields: { docType: "resume" }, aiTraces: NONE }) }));
    await expect(extractor.extract(pdfInput, new AbortController().signal)).rejects.toBeInstanceOf(ExtractionError);
  });

  it("키 오류는 Google 이 알려 준 이유를 붙이되 키는 가린다", async () => {
    const body = JSON.stringify({ error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid: AIzaSyFAKEFAKEFAKEFAKE123" } });
    const { extractor } = stubbed(async () => {
      throw new ApiError({ message: body, status: 400 });
    });
    const err = await extractor.extract(pdfInput, new AbortController().signal).catch((e: ExtractionError) => e);
    expect(err).toBeInstanceOf(ExtractionError);
    expect((err as ExtractionError).userMessage).toContain("INVALID_ARGUMENT");
    expect((err as ExtractionError).userMessage).toContain("[키 가림]");
    expect((err as ExtractionError).userMessage).not.toContain("AIzaSy");
  });

  it("모델이 붐비면(503) 다시 시도해서 읽어 낸다", async () => {
    let n = 0;
    const { extractor, calls } = stubbed(async () => {
      if (++n < 3) throw new ApiError({ message: "UNAVAILABLE", status: 503 });
      return { text: JSON.stringify({ fields: fields({ docType: "transcript" }), aiTraces: NONE }) };
    });
    const result = await extractor.extract(pdfInput, new AbortController().signal);
    expect(result.fields.docType).toBe("transcript");
    expect(calls).toHaveLength(3);
  });

  it("다시 시도 횟수를 넘기면 붐빈다는 안내로 실패한다", async () => {
    const { extractor, calls } = stubbed(async () => {
      throw new ApiError({ message: "UNAVAILABLE", status: 503 });
    });
    await expect(extractor.extract(pdfInput, new AbortController().signal)).rejects.toThrow("붐벼서");
    expect(calls).toHaveLength(3); // 처음 1번 + 다시 시도 2번
  });

  it("사용량 초과(429)는 다시 시도하지 않는다", async () => {
    const { extractor, calls } = stubbed(async () => {
      throw new ApiError({ message: "RESOURCE_EXHAUSTED", status: 429 });
    });
    await expect(extractor.extract(pdfInput, new AbortController().signal)).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it("무료 사용량 초과(429)는 알아듣기 쉬운 안내로 바꾼다", async () => {
    const { extractor } = stubbed(async () => {
      throw new ApiError({ message: "RESOURCE_EXHAUSTED", status: 429 });
    });
    await expect(extractor.extract(pdfInput, new AbortController().signal)).rejects.toThrow("무료 사용량");
  });
});
