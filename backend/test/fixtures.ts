import JSZip from "jszip";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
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

/** 원래 평점 "3.42" 를 흰 사각형으로 가리고 같은 글꼴로 "4.30" 을 덮어쓴 성적증명서 */
export async function coveredTranscriptPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Meotsa University - Official Transcript", { x: 60, y: 780, size: 16, font });
  page.drawText("Name: Kim Minsu    Student No: 20210001", { x: 60, y: 740, size: 11, font });
  page.drawText("Total credits: 130    GPA:", { x: 60, y: 620, size: 11, font });
  page.drawText("3.42", { x: 205, y: 620, size: 11, font });
  page.drawRectangle({ x: 203, y: 617, width: 26, height: 14, color: rgb(1, 1, 1) });
  page.drawText("4.30", { x: 205, y: 620, size: 11, font });
  doc.setProducer("Meotsa University Certificate System");
  doc.setCreator("Meotsa University Certificate System");
  doc.setCreationDate(CREATED);
  doc.setModificationDate(CREATED);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

const CERT_SVG = (name: string) => `<svg width="800" height="560" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#fdfcf7"/>
  <rect x="30" y="30" width="740" height="500" fill="none" stroke="#1f3a6b" stroke-width="6"/>
  <text x="400" y="140" font-size="44" text-anchor="middle" fill="#1f3a6b">CERTIFICATE</text>
  <text x="400" y="260" font-size="28" text-anchor="middle" fill="#222">Information Processing Engineer</text>
  <text x="400" y="340" font-size="24" text-anchor="middle" fill="#222">${name}  /  2025-06-13</text>
  <g transform="translate(640 440)">
    <circle r="50" fill="none" stroke="#c23a2b" stroke-width="5"/>
    <circle r="38" fill="none" stroke="#c23a2b" stroke-width="2"/>
    <text y="-8" font-size="16" text-anchor="middle" fill="#c23a2b">MEOTSA</text>
    <text y="14" font-size="14" text-anchor="middle" fill="#c23a2b">SEAL 2025</text>
    <path d="M-30 24 L30 24 M-24 30 L24 30" stroke="#c23a2b" stroke-width="2"/>
  </g>
</svg>`;

/** 원본 자격증 사진. withStampCopy=true 면 직인을 왼쪽 아래에 복사해 붙인다 */
export async function stampedCertificateJpeg({ withStampCopy }: { withStampCopy: boolean }): Promise<Buffer> {
  const base = await sharp(Buffer.from(CERT_SVG("Kim Minsu"))).png().toBuffer();
  if (!withStampCopy) return sharp(base).jpeg({ quality: 92 }).toBuffer();
  const stamp = await sharp(base).extract({ left: 580, top: 380, width: 120, height: 120 }).toBuffer();
  return sharp(base).composite([{ input: stamp, left: 100, top: 380 }]).jpeg({ quality: 92 }).toBuffer();
}

/** EXIF 썸네일(IFD1)을 직접 넣은 JPEG. 본 이미지와 썸네일을 따로 정할 수 있다 */
export async function jpegWithThumbnail({ mismatched }: { mismatched: boolean }): Promise<Buffer> {
  const main = await sharp(Buffer.from(CERT_SVG("Kim Minsu"))).jpeg({ quality: 90 }).toBuffer();
  const thumbSource = mismatched
    ? await sharp({ create: { width: 800, height: 560, channels: 3, background: "#1f3a6b" } })
        .composite([{ input: Buffer.from(`<svg width="800" height="560"><circle cx="400" cy="280" r="220" fill="#fdfcf7"/></svg>`) }])
        .png()
        .toBuffer()
    : main;
  const thumb = await sharp(thumbSource).resize(160, 112).jpeg({ quality: 80 }).toBuffer();

  // TIFF(little endian): IFD0(빈 목록) → IFD1(Compression, JPEGInterchangeFormat, Length) → 썸네일
  const ifd1Offset = 14;
  const thumbOffset = ifd1Offset + 2 + 3 * 12 + 4;
  const tiff = Buffer.alloc(thumbOffset);
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(0, 8);
  tiff.writeUInt32LE(ifd1Offset, 10);
  tiff.writeUInt16LE(3, ifd1Offset);
  const entry = (n: number, tag: number, type: number, value: number) => {
    const o = ifd1Offset + 2 + n * 12;
    tiff.writeUInt16LE(tag, o);
    tiff.writeUInt16LE(type, o + 2);
    tiff.writeUInt32LE(1, o + 4);
    tiff.writeUInt32LE(value, o + 8);
  };
  entry(0, 0x0103, 3, 6);
  entry(1, 0x0201, 4, thumbOffset);
  entry(2, 0x0202, 4, thumb.length);
  tiff.writeUInt32LE(0, ifd1Offset + 2 + 3 * 12);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff, thumb]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([main.subarray(0, 2), app1, payload, main.subarray(2)]);
}

/** 스캔한 것처럼 노이즈가 있는 문서 PNG. addedBlackText=true 면 노이즈 없는 완전한 검정 글자를 덧붙인다 */
export async function scannedPng({ addedBlackText }: { addedBlackText: boolean }): Promise<Buffer> {
  const { data, info } = await sharp(Buffer.from(CERT_SVG("Kim Minsu").replaceAll("#222", "#111")))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(1, Math.min(255, data[i] + Math.round((rand() - 0.5) * 24)));
  let img = sharp(data, { raw: info });
  if (addedBlackText) {
    const text = Buffer.from(`<svg width="800" height="560"><text x="560" y="420" font-size="40" font-weight="bold" fill="#000">GPA 4.5</text></svg>`);
    img = sharp(await img.png().toBuffer()).composite([{ input: text }]);
  }
  return img.png().toBuffer();
}

/** EXIF Software 에 AI 도구 이름이 남은 사진 (3차) */
export async function aiToolJpeg(): Promise<Buffer> {
  return sharp(Buffer.from(CERT_SVG("Kim Minsu")))
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Software: "Adobe Firefly Image 3" } })
    .toBuffer();
}

/** 스캔본처럼 페이지 전체가 그림 한 장인 PDF (A4, 그림을 페이지에 꽉 채움) */
export async function scannedPdf(
  image: Buffer,
  place = { x: 0, y: 0, width: 595, height: 842 },
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const isPng = image[0] === 0x89;
  const embedded = isPng ? await doc.embedPng(image) : await doc.embedJpg(image);
  page.drawImage(embedded, place);
  doc.setProducer("Meotsa University Certificate System");
  doc.setCreator("Meotsa University Certificate System");
  doc.setCreationDate(CREATED);
  doc.setModificationDate(CREATED);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}
