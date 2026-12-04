import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import JSZip from "jszip";
import { z } from "zod";
import type { ExtractedFields, FileKind } from "../../../shared/api-types.js";

export interface ExtractionInput {
  buf: Buffer;
  kind: FileKind;
  mimeType: string;
  originalName: string;
}

/** 서류에서 이름·날짜·성적 같은 값을 읽어 내는 쪽. 테스트에서는 가짜로 바꿔 끼운다 */
export interface DocumentExtractor {
  extract(input: ExtractionInput, signal: AbortSignal): Promise<ExtractedFields>;
}

const DateText = z
  .string()
  .nullable()
  .describe('"YYYY-MM-DD", 일을 모르면 "YYYY-MM". 서류에 없으면 null');

const ExtractionSchema = z.object({
  docType: z.enum(["resume", "graduation", "transcript", "career", "license", "language", "other"]),
  name: z.string().nullable(),
  birthDate: DateText,
  documentNumber: z.string().nullable().describe("발급번호·문서확인번호"),
  issueDate: DateText,
  education: z.array(
    z.object({
      school: z.string().nullable(),
      major: z.string().nullable(),
      admissionDate: DateText,
      graduationDate: DateText,
      status: z.string().nullable().describe("졸업, 졸업예정, 재학, 휴학, 중퇴 등 서류 표기 그대로"),
    }),
  ),
  careers: z.array(
    z.object({
      company: z.string().nullable(),
      startDate: DateText,
      endDate: DateText.describe("재직 중이면 null"),
      employmentType: z.enum(["full_time", "part_time", "intern", "contract", "unknown"]),
    }),
  ),
  licenses: z.array(
    z.object({ name: z.string().nullable(), acquiredDate: DateText, number: z.string().nullable() }),
  ),
  languageTests: z.array(
    z.object({ testName: z.string().nullable(), score: z.string().nullable(), testDate: DateText }),
  ),
  transcript: z
    .object({
      gpa: z.number().nullable().describe("서류에 표기된 전체 평균평점"),
      gpaScale: z.number().nullable().describe("4.5 또는 4.3 등 만점"),
      totalCredits: z.number().nullable().describe("서류에 표기된 총 취득학점"),
      courses: z.array(
        z.object({
          year: z.number().nullable(),
          term: z.string().nullable().describe('"1", "2", "여름", "겨울"'),
          name: z.string(),
          credits: z.number().nullable(),
          grade: z.string().nullable().describe("A+, A0, B+, P 등 표기 그대로"),
        }),
      ),
    })
    .nullable()
    .describe("성적증명서일 때만. 아니면 null"),
});

const SYSTEM = `너는 채용 서류에서 값을 옮겨 적는 도우미야.
- 서류에 실제로 적힌 값만 그대로 옮겨. 추측하거나 계산하거나 고치지 마. 없는 값은 null, 없는 목록은 빈 배열.
- 날짜는 "YYYY-MM-DD", 일이 없으면 "YYYY-MM"으로 바꿔 적어.
- 이력서면 학력·경력·자격증·어학 항목을 모두 목록에 넣어.
- 졸업증명서는 education, 경력증명서는 careers, 자격증은 licenses, 어학성적은 languageTests 에 넣어.
- 성적증명서는 education 과 transcript 를 채우고, 과목은 빠짐없이 전부 넣어.
- 서류가 위조인지는 판단하지 마. 값만 옮겨.`;

export class ClaudeExtractor implements DocumentExtractor {
  private readonly client = new Anthropic();

  async extract(input: ExtractionInput, signal: AbortSignal): Promise<ExtractedFields> {
    const response = await this.client.beta.messages.parse(
      {
        model: "claude-opus-5-5",
        max_tokens: 16000,
        output_config: { effort: "medium", format: betaZodOutputFormat(ExtractionSchema) },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: SYSTEM,
        messages: [
          {
            role: "user",
            content: [
              ...(await documentContent(input)),
              { type: "text", text: `파일 이름: ${input.originalName}\n이 서류의 값을 옮겨 적어 줘.` },
            ],
          },
        ],
      },
      { signal },
    );

    if (response.stop_reason === "refusal") {
      throw new Error(`서류 읽기가 거절됐어요 (${response.stop_details?.category ?? "unknown"})`);
    }
    if (!response.parsed_output) {
      throw new Error(`서류 읽기 결과를 해석하지 못했어요 (stop_reason: ${response.stop_reason})`);
    }
    return response.parsed_output;
  }
}

type ContentBlock = Anthropic.Beta.BetaContentBlockParam;

async function documentContent(input: ExtractionInput): Promise<ContentBlock[]> {
  const data = input.buf.toString("base64");
  if (input.kind === "pdf") {
    return [{ type: "document", source: { type: "base64", media_type: "application/pdf", data } }];
  }
  if (input.kind === "image") {
    return [
      {
        type: "image",
        source: {
          type: "base64",
          media_type: input.mimeType as "image/jpeg" | "image/png" | "image/webp",
          data,
        },
      },
    ];
  }
  return [{ type: "text", text: `<document>\n${await docxText(input.buf)}\n</document>` }];
}

/** Word 본문을 글자로 꺼낸다. 변경 추적으로 지운 글자는 빼고 최종본만 */
async function docxText(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const xml = (await zip.file("word/document.xml")?.async("string")) ?? "";
  return xml
    .replace(/<w:del\b[\s\S]*?<\/w:del>/g, "")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}
