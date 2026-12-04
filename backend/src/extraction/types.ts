import JSZip from "jszip";
import { z } from "zod";
import type { ExtractedFields, FileKind } from "../../../shared/api-types.js";

export interface ExtractionInput {
  buf: Buffer;
  kind: FileKind;
  mimeType: string;
  originalName: string;
}

/** 3차: AI 가 서류 이미지를 보고 판독한 AI 생성·수정 흔적 */
export interface AiTraces {
  /** none 흔적 없음, low 애매한 근거만, medium 뚜렷한 근거 1개, high 뚜렷한 근거 여러 개 */
  likelihood: "none" | "low" | "medium" | "high";
  summary: string;
  findings: { description: string; page: number; box_2d: number[] | null }[];
}

export interface ExtractionOutput {
  /** 1차 교차검증용 값 */
  fields: ExtractedFields;
  /** 3차 AI 판독. Word 처럼 이미지로 볼 수 없는 서류는 null */
  aiTraces: AiTraces | null;
}

/** Gemini 한 번 호출로 1차 값 읽기와 3차 AI 판독을 같이 한다. 테스트에서는 가짜로 바꿔 끼운다 */
export interface DocumentExtractor {
  extract(input: ExtractionInput, signal: AbortSignal): Promise<ExtractionOutput>;
}

/** 사용자에게 보여 줄 수 있는 이유가 담긴 읽기 실패 */
export class ExtractionError extends Error {
  constructor(readonly userMessage: string, options?: { cause?: unknown }) {
    super(userMessage, options);
  }
}

const DateText = z
  .string()
  .nullable()
  .describe('"YYYY-MM-DD", 일을 모르면 "YYYY-MM". 서류에 없으면 null');

export const ExtractionSchema = z.object({
  docType: z
    .enum(["resume", "graduation", "transcript", "career", "license", "language", "other"])
    .describe("resume=이력서, graduation=졸업증명서, transcript=성적증명서, career=경력증명서, license=자격증, language=어학성적"),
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
}) satisfies z.ZodType<ExtractedFields>;

export const AiTracesSchema = z.object({
  likelihood: z
    .enum(["none", "low", "medium", "high"])
    .describe("none 흔적 없음, low 애매한 근거만, medium 뚜렷한 근거 1개, high 뚜렷한 근거 여러 개"),
  summary: z.string().describe("판독 결과 한 문장 요약 (한국어)"),
  findings: z.array(
    z.object({
      description: z.string().describe("사람이 원본에서 확인할 수 있게 구체적으로 쓴 한 문장 (한국어)"),
      page: z.number().describe("1부터 시작하는 페이지 번호. 이미지는 1"),
      box_2d: z
        .array(z.number())
        .nullable()
        .describe("[ymin, xmin, ymax, xmax], 페이지 기준 0~1000. 위치를 특정할 수 없으면 null"),
    }),
  ),
}) satisfies z.ZodType<AiTraces>;

export const GeminiResponseSchema = z.object({
  fields: ExtractionSchema,
  aiTraces: AiTracesSchema,
});

export const EXTRACTION_INSTRUCTIONS = `너는 채용 서류 검토를 돕는 도우미야. 두 가지를 해.

[1] fields: 서류에 적힌 값을 옮겨 적기
- 서류에 실제로 적힌 값만 그대로 옮겨. 추측하거나 계산하거나 고치지 마. 없는 값은 null, 없는 목록은 빈 배열.
- 날짜는 "YYYY-MM-DD", 일이 없으면 "YYYY-MM"으로 바꿔 적어.
- 이력서면 학력·경력·자격증·어학 항목을 모두 목록에 넣어.
- 졸업증명서는 education, 경력증명서는 careers, 자격증은 licenses, 어학성적은 languageTests 에 넣어.
- 성적증명서는 education 과 transcript 를 채우고, 과목은 빠짐없이 전부 넣어.

[2] aiTraces: 생성형 AI로 만들었거나 AI로 일부를 고친(인페인팅) 흔적이 눈에 보이는지 살펴보기
살펴볼 것:
- 뭉개지거나 존재하지 않는 글자, 획이 이상한 한글·숫자, 뜻 없는 문자열
- 같은 서류 안에서 일부 글자만 글꼴·크기·자간·기울기·선명도가 다름
- 직인·서명·로고가 지나치게 매끈하거나 모양이 뒤틀림, 도장 테두리 글자가 깨짐
- 배경·종이 질감·조명·그림자가 일부만 다르거나 경계가 번짐
- 표 선이 휘거나 끊김, 같은 무늬가 부자연스럽게 반복
규칙:
- 눈에 확실히 보이는 근거가 있을 때만 적어. 근거가 없으면 likelihood 는 "none", findings 는 빈 배열.
- 워드나 발급 시스템으로 만든 깨끗한 문서는 AI 생성이 아니야. 깔끔하다는 이유만으로 의심하지 마.
- 스캔·촬영 때문에 생긴 흔한 흐림·노이즈·기울어짐은 근거가 아니야.
- 각 근거의 위치는 box_2d [ymin, xmin, ymax, xmax] (해당 페이지 기준 0~1000)로 적고, 특정할 수 없으면 null.
- summary 와 description 은 한국어로 써.`;

/** Word 본문을 글자로 꺼낸다. 변경 추적으로 지운 글자는 빼고 최종본만 */
export async function docxText(buf: Buffer): Promise<string> {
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
