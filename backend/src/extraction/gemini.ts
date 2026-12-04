import { ApiError, GoogleGenAI, type Part } from "@google/genai";
import { z } from "zod";
import type { ExtractedFields } from "../../../shared/api-types.js";
import {
  EXTRACTION_INSTRUCTIONS,
  ExtractionError,
  GeminiResponseSchema,
  docxText,
  type DocumentExtractor,
  type ExtractionInput,
  type ExtractionOutput,
} from "./types.js";

/** 무료 등급에서 쓸 수 있는 모델. AI Studio 에서 다른 모델을 쓰려면 GEMINI_MODEL 로 바꾼다 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const { $schema: _ignored, ...RESPONSE_SCHEMA } = z.toJSONSchema(GeminiResponseSchema) as Record<string, unknown>;

export class GeminiExtractor implements DocumentExtractor {
  private readonly ai: GoogleGenAI;

  constructor(
    apiKey: string,
    readonly model = DEFAULT_GEMINI_MODEL,
    /** 일시적인 오류일 때 다시 시도하기 전 기다리는 시간. 길이만큼 다시 시도한다 */
    private readonly retryDelaysMs: number[] = [2_000, 5_000, 10_000],
  ) {
    this.ai = new GoogleGenAI({ apiKey });
  }

  async extract(input: ExtractionInput, signal: AbortSignal): Promise<ExtractionOutput> {
    const parts = await documentParts(input);
    let text: string | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await this.ai.models.generateContent({
          model: this.model,
          contents: [
            {
              role: "user",
              parts: [...parts, { text: `파일 이름: ${input.originalName}\n[1] 값을 옮겨 적고 [2] AI 생성·수정 흔적을 판독해 줘.` }],
            },
          ],
          config: {
            systemInstruction: EXTRACTION_INSTRUCTIONS,
            responseMimeType: "application/json",
            responseJsonSchema: RESPONSE_SCHEMA,
            temperature: 0,
            abortSignal: signal,
          },
        });
        text = response.text;
        break;
      } catch (err) {
        // 모델이 붐빌 때(503 등)는 잠깐 기다렸다 다시 시도한다
        const delay = this.retryDelaysMs[attempt];
        if (isTransient(err) && delay !== undefined && !signal.aborted) {
          await wait(delay, signal);
          continue;
        }
        throw toExtractionError(err);
      }
    }

    if (!text) throw new ExtractionError("AI가 서류 내용을 돌려주지 않았어요. 다시 검사해 주세요.");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (err) {
      throw new ExtractionError("AI 응답을 해석하지 못했어요. 다시 검사해 주세요.", { cause: err });
    }
    const parsed = GeminiResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new ExtractionError("AI가 읽은 값의 형식이 맞지 않아요. 다시 검사해 주세요.", { cause: parsed.error });
    }
    // Word 는 글자만 보내서 이미지 판독을 할 수 없다
    return { fields: parsed.data.fields, aiTraces: input.kind === "document" ? null : parsed.data.aiTraces };
  }
}

async function documentParts(input: ExtractionInput): Promise<Part[]> {
  if (input.kind === "document") return [{ text: `<document>\n${await docxText(input.buf)}\n</document>` }];
  return [{ inlineData: { mimeType: input.mimeType, data: input.buf.toString("base64") } }];
}

/** 서버 과부하·일시 오류. 사용량 초과(429)는 다시 시도해도 소용없어 빼고, 네트워크 오류는 포함 */
function isTransient(err: unknown): boolean {
  if (err instanceof ApiError) return err.status >= 500;
  return err instanceof TypeError; // fetch 연결 실패
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  });
}

function toExtractionError(err: unknown): ExtractionError {
  if (err instanceof ApiError) {
    if (err.status === 429) {
      return new ExtractionError(
        "Gemini 무료 사용량을 다 썼어요. 잠시 뒤에 다시 검사하거나, 내일 다시 시도해 주세요.",
        { cause: err },
      );
    }
    if (err.status === 400 || err.status === 401 || err.status === 403) {
      return new ExtractionError(
        `Gemini API 키나 설정에 문제가 있어요. 서버 설정을 확인해 주세요. (Google 응답: ${googleReason(err)})`,
        { cause: err },
      );
    }
    if (err.status === 404) {
      return new ExtractionError(
        `설정한 Gemini 모델을 찾을 수 없어요. GEMINI_MODEL 값을 확인해 주세요. (Google 응답: ${googleReason(err)})`,
        { cause: err },
      );
    }
    if (err.status >= 500) {
      return new ExtractionError(
        `Gemini 서버가 붐벼서 여러 번 다시 시도했지만 읽지 못했어요. 잠시 뒤 "다시 검사"를 눌러 주세요. (Google 응답: ${googleReason(err)})`,
        { cause: err },
      );
    }
    return new ExtractionError(
      `서류 내용을 읽지 못했어요. 다시 검사해 주세요. (Google 응답: ${googleReason(err)})`,
      { cause: err },
    );
  }
  return new ExtractionError("서류 내용을 읽지 못했어요. 다시 검사하거나 더 선명한 파일로 교체해 주세요.", { cause: err });
}

/** Google 오류에서 원인만 짧게 뽑는다. 키처럼 보이는 문자열은 가린다 */
export function googleReason(err: ApiError): string {
  let text = err.message;
  try {
    const body = JSON.parse(err.message) as { error?: { code?: number; status?: string; message?: string } };
    if (body.error) text = `${body.error.code ?? err.status} ${body.error.status ?? ""} ${body.error.message ?? ""}`;
  } catch {
    text = `${err.status} ${err.message}`;
  }
  return text
    .replace(/AIza[\w-]{10,}/g, "[키 가림]")
    .replace(/AQ\.[\w-]{10,}/g, "[키 가림]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}
