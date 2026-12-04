import JSZip from "jszip";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import type { ExtractedFields } from "../../shared/api-types.js";

const CREATED = new Date("2026-02-20T09:00:00+09:00");

/** AI가 읽어 냈다고 가정한 서류 값 (기본값: 김민수) */
export function fields(partial: Partial<ExtractedFields> & Pick<ExtractedFields, "docType">): ExtractedFields {
  return {
    name: "김민수",
    birthDate: "2002-03-15",
    documentNumber: null,
    issueDate: null,
    education: [],
    careers: [],
    licenses: [],
    languageTests: [],
    transcript: null,
    ...partial,
  };
}

/** 가상의 "멋사대학교" 성적증명서. forged=true 면 평점 숫자만 다른 글꼴로 고치고 편집 프로그램 기록을 남긴다 */
export async function transcriptPdf({ forged }: { forged: boolean }): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const body = await doc.embedFont(StandardFonts.Helvetica);
  const other = await doc.embedFont(StandardFonts.TimesRoman);

  page.drawText("Meotsa University - Official Transcript", { x: 60, y: 780, size: 16, font: body });
  page.drawText("Name: Kim Minsu    Student No: 20210001", { x: 60, y: 740, size: 11, font: body });
  page.drawText("Department: Computer Science    Graduated: 2026-02-20", { x: 60, y: 720, size: 11, font: body });
  page.drawText("Data Structures    3 credits    B+", { x: 60, y: 680, size: 11, font: body });
  page.drawText("Operating Systems    3 credits    A0", { x: 60, y: 660, size: 11, font: body });
  page.drawText("Total credits: 130    GPA:", { x: 60, y: 620, size: 11, font: body });
  page.drawText(forged ? "4.30" : "3.42", { x: 205, y: 620, size: 11, font: forged ? other : body });
  page.drawText("Document No: MSU-2026-000123", { x: 60, y: 580, size: 11, font: body });

  doc.setProducer(forged ? "Adobe Photoshop 25.0 (Macintosh)" : "Meotsa University Certificate System");
  doc.setCreator("Meotsa University Certificate System");
  doc.setCreationDate(CREATED);
  doc.setModificationDate(forged ? new Date("2026-11-30T22:10:00+09:00") : CREATED);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** 트레일러에 암호화 항목을 넣어 비밀번호 보호 PDF처럼 만든다 */
export async function encryptedPdf(): Promise<Buffer> {
  const clean = (await transcriptPdf({ forged: false })).toString("latin1");
  return Buffer.from(clean.replace(/trailer\s*<</, "trailer\n<<\n/Encrypt << /Filter /Standard /V 1 /R 2 >>"), "latin1");
}

/** 자격증 사진. edited=true 면 EXIF 에 편집 프로그램 기록을 남긴다 */
export async function certificateJpeg({ edited }: { edited: boolean }): Promise<Buffer> {
  const svg = `<svg width="800" height="560" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#fdfcf7"/>
    <rect x="30" y="30" width="740" height="500" fill="none" stroke="#1f3a6b" stroke-width="6"/>
    <text x="400" y="140" font-size="44" text-anchor="middle" fill="#1f3a6b">CERTIFICATE</text>
    <text x="400" y="260" font-size="28" text-anchor="middle" fill="#222">Information Processing Engineer</text>
    <text x="400" y="340" font-size="24" text-anchor="middle" fill="#222">Kim Minsu  /  2025-06-13</text>
    <circle cx="640" cy="440" r="50" fill="none" stroke="#c23a2b" stroke-width="5"/>
  </svg>`;
  let img = sharp(Buffer.from(svg)).jpeg({ quality: 88 });
  if (edited) img = img.withExif({ IFD0: { Software: "Adobe Photoshop 25.0 (Macintosh)" } });
  return img.toBuffer();
}

/** 경력증명서 Word 파일. tampered=true 면 변경 추적 기록과 다른 수정자를 남긴다 */
export async function careerDocx({ tampered }: { tampered: boolean }): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  const period = tampered
    ? `<w:r><w:t>2021.03 ~ </w:t></w:r><w:del w:id="1" w:author="x"><w:r><w:delText>2021.09</w:delText></w:r></w:del><w:ins w:id="2" w:author="x"><w:r><w:t>2024.02</w:t></w:r></w:ins>`
    : `<w:r><w:t>2021.03 ~ 2021.09</w:t></w:r>`;
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>경력증명서 - 근무기간: </w:t></w:r>${period}</w:p></w:body></w:document>`,
  );
  zip.file(
    "docProps/core.xml",
    `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:creator>인사팀</dc:creator><cp:lastModifiedBy>${tampered ? "kimminsu" : "인사팀"}</cp:lastModifiedBy><cp:revision>2</cp:revision><dcterms:created>2021-10-01T09:00:00Z</dcterms:created><dcterms:modified>2021-10-01T09:20:00Z</dcterms:modified></cp:coreProperties>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}
