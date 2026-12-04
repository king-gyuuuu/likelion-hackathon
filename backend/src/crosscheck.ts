/**
 * 1차 교차검증: AI가 읽어 낸 값을 서류끼리 맞춰 본다.
 * 비교와 계산은 전부 코드로 한다. 결과는 "불일치/확인 필요"일 뿐, 위조 판정이 아니다.
 */
import type {
  CheckOutcome,
  CrossCheckItem,
  DocType,
  ExtractedFields,
} from "../../shared/api-types.js";

export interface DocInput {
  fileId: string;
  originalName: string;
  fields: ExtractedFields;
}

type Evidence = CrossCheckItem["evidence"][number];

const DOC_LABEL: Record<DocType, string> = {
  resume: "이력서",
  graduation: "졸업증명서",
  transcript: "성적증명서",
  career: "경력증명서",
  license: "자격증",
  language: "어학성적",
  other: "기타 서류",
};

export function runCrossChecks(docs: DocInput[], today = new Date()): CrossCheckItem[] {
  return [
    ...checkSamePerson(docs, "name", "NAME", "이름"),
    ...checkSamePerson(docs, "birthDate", "BIRTH_DATE", "생년월일"),
    ...checkGraduation(docs),
    ...checkCareers(docs),
    ...checkStudyWorkOverlap(docs),
    ...checkLicenses(docs),
    ...checkLanguageTests(docs, today),
    ...checkTranscripts(docs),
  ];
}

export function summarize(checks: CrossCheckItem[]): Record<CheckOutcome, number> {
  const summary: Record<CheckOutcome, number> = { match: 0, mismatch: 0, review: 0, skipped: 0 };
  for (const c of checks) summary[c.outcome]++;
  return summary;
}

/* ───────── 이름·생년월일 ───────── */

function checkSamePerson(
  docs: DocInput[],
  field: "name" | "birthDate",
  code: string,
  label: string,
): CrossCheckItem[] {
  const values = docs
    .filter((d) => d.fields[field])
    .map((d) => ({ doc: d, raw: d.fields[field]!, norm: field === "name" ? normName(d.fields[field]!) : d.fields[field]! }));
  const title = `서류마다 ${label}이 같은지`;
  if (values.length < 2) {
    return [skipped(`${code}_MATCH`, title, `${label}이 적힌 서류가 2개 이상 있어야 비교할 수 있어요.`)];
  }

  // 한글 이름과 영문 이름은 비교하지 않는다
  const groups = new Map<string, typeof values>();
  for (const v of values) {
    const key = field === "name" ? (/[가-힣]/.test(v.raw) ? "ko" : "en") : "all";
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const comparable = [...groups.values()].filter((g) => g.length >= 2);
  const evidence = values.map((v) => ev(v.doc, label, v.raw));
  if (comparable.length === 0) {
    return [skipped(`${code}_MATCH`, title, `${label} 표기 방식(한글/영문)이 달라 자동으로 비교하지 않았어요.`, evidence)];
  }
  const different = comparable.some((g) => new Set(g.map((v) => v.norm)).size > 1);
  return [
    {
      code: `${code}_MATCH`,
      title,
      outcome: different ? "mismatch" : "match",
      method: "comparison",
      message: different
        ? `서류마다 ${label}이 달라요. 같은 사람의 서류인지 확인해 주세요.`
        : `모든 서류의 ${label}이 같아요.`,
      evidence,
    },
  ];
}

/* ───────── 졸업일 ───────── */

function checkGraduation(docs: DocInput[]): CrossCheckItem[] {
  const title = "이력서 졸업일과 증명서 졸업일";
  const resumes = docs.filter((d) => d.fields.docType === "resume");
  const certs = docs.filter((d) => d.fields.docType === "graduation" || d.fields.docType === "transcript");
  const items: CrossCheckItem[] = [];

  for (const cert of certs) {
    for (const edu of cert.fields.education) {
      if (!edu.graduationDate) continue;
      for (const resume of resumes) {
        const claim =
          resume.fields.education.find((e) => sameOrg(e.school, edu.school)) ??
          (resume.fields.education.length === 1 && !edu.school ? resume.fields.education[0] : undefined);
        const evidence = [
          ev(cert, `${DOC_LABEL[cert.fields.docType]} 졸업일`, `${edu.school ?? ""} ${edu.graduationDate}`.trim()),
        ];
        if (!claim) {
          items.push({
            code: "GRADUATION_SCHOOL_MISSING",
            title,
            outcome: "mismatch",
            method: "comparison",
            message: `${DOC_LABEL[cert.fields.docType]}의 학교(${edu.school ?? "알 수 없음"})가 이력서 학력에 없어요.`,
            evidence: [
              ...evidence,
              ev(resume, "이력서 학력", resume.fields.education.map((e) => e.school ?? "?").join(", ") || "없음"),
            ],
          });
          continue;
        }
        evidence.push(ev(resume, "이력서 졸업일", `${claim.school ?? ""} ${claim.graduationDate ?? "없음"}`.trim()));
        if (!claim.graduationDate) {
          items.push({ code: "GRADUATION_DATE", title, outcome: "review", method: "comparison", message: "이력서에 졸업일이 없어요.", evidence });
          continue;
        }
        const same = monthKey(claim.graduationDate) === monthKey(edu.graduationDate);
        items.push({
          code: "GRADUATION_DATE",
          title,
          outcome: same ? "match" : "mismatch",
          method: "comparison",
          message: same
            ? "이력서와 증명서의 졸업 연월이 같아요."
            : `이력서에는 ${claim.graduationDate} 졸업, ${DOC_LABEL[cert.fields.docType]}에는 ${edu.graduationDate} 졸업으로 적혀 있어요. 단순 오기재인지 지원자에게 확인해 주세요.`,
          evidence,
        });
      }
    }
  }
  if (items.length === 0) {
    return [skipped("GRADUATION_DATE", title, "이력서와 졸업·성적증명서가 모두 있어야 비교할 수 있어요.")];
  }
  return items;
}

/* ───────── 경력 기간 ───────── */

function checkCareers(docs: DocInput[]): CrossCheckItem[] {
  const title = "이력서 경력 기간과 경력증명서";
  const resumes = docs.filter((d) => d.fields.docType === "resume");
  const certs = docs.filter((d) => d.fields.docType === "career");
  const items: CrossCheckItem[] = [];

  for (const cert of certs) {
    for (const c of cert.fields.careers) {
      for (const resume of resumes) {
        const claim = resume.fields.careers.find((r) => sameOrg(r.company, c.company));
        const evidence = [ev(cert, "경력증명서", `${c.company ?? "?"} ${period(c.startDate, c.endDate)}`)];
        if (!claim) {
          items.push({
            code: "CAREER_COMPANY_MISSING",
            title,
            outcome: "mismatch",
            method: "comparison",
            message: `경력증명서의 회사(${c.company ?? "알 수 없음"})가 이력서 경력에 없어요.`,
            evidence,
          });
          continue;
        }
        evidence.push(ev(resume, "이력서", `${claim.company ?? "?"} ${period(claim.startDate, claim.endDate)}`));
        const startSame = monthKey(claim.startDate) === monthKey(c.startDate);
        const endSame = monthKey(claim.endDate) === monthKey(c.endDate);
        const diffs = [!startSame && "입사일", !endSame && "퇴사일"].filter(Boolean).join("·");
        items.push({
          code: "CAREER_PERIOD",
          title,
          outcome: startSame && endSame ? "match" : "mismatch",
          method: "comparison",
          message:
            startSame && endSame
              ? `${c.company} 근무 기간이 일치해요.`
              : `${c.company} 근무 기간의 ${diffs}이 서로 달라요. 경력을 늘려 적었는지 확인해 주세요.`,
          evidence,
        });
      }
    }
  }
  if (items.length === 0) {
    return [skipped("CAREER_PERIOD", title, "이력서와 경력증명서가 모두 있어야 비교할 수 있어요.")];
  }
  return items;
}

/* ───────── 재학 기간과 정규직 경력 겹침 ───────── */

function checkStudyWorkOverlap(docs: DocInput[]): CrossCheckItem[] {
  const title = "재학 기간과 정규직 근무 기간이 겹치는지";
  const studies = docs.flatMap((d) =>
    d.fields.education
      .filter((e) => e.admissionDate && e.graduationDate)
      .map((e) => ({ doc: d, label: e.school ?? "학교", start: monthIndex(e.admissionDate)!, end: monthIndex(e.graduationDate)! })),
  );
  const jobs = docs.flatMap((d) =>
    d.fields.careers
      .filter((c) => c.employmentType === "full_time" && c.startDate)
      .map((c) => ({
        doc: d,
        label: c.company ?? "회사",
        start: monthIndex(c.startDate)!,
        end: monthIndex(c.endDate) ?? Number.POSITIVE_INFINITY,
        raw: period(c.startDate, c.endDate),
      })),
  );
  if (studies.length === 0 || jobs.length === 0) {
    return [skipped("STUDY_WORK_OVERLAP", title, "입학·졸업일과 정규직 경력이 모두 있어야 확인할 수 있어요.")];
  }

  const items: CrossCheckItem[] = [];
  const seen = new Set<string>();
  for (const s of studies) {
    for (const j of jobs) {
      const key = `${s.label}|${j.label}`;
      if (seen.has(key)) continue;
      const overlap = Math.min(s.end, j.end) - Math.max(s.start, j.start);
      if (overlap >= 2) {
        seen.add(key);
        items.push({
          code: "STUDY_WORK_OVERLAP",
          title,
          outcome: "review",
          method: "calculation",
          message: `${s.label} 재학 중 ${j.label}에서 약 ${overlap}개월 정규직으로 일한 것으로 적혀 있어요. 야간·재직자 전형이나 휴학일 수 있으니 확인해 주세요.`,
          evidence: [ev(s.doc, "재학 기간", `${s.label} ${fmtMonth(s.start)} ~ ${fmtMonth(s.end)}`), ev(j.doc, "정규직 근무", `${j.label} ${j.raw}`)],
        });
      }
    }
  }
  if (items.length === 0) {
    return [{ code: "STUDY_WORK_OVERLAP", title, outcome: "match", method: "calculation", message: "재학 기간과 정규직 근무 기간이 겹치지 않아요.", evidence: [] }];
  }
  return items;
}

/* ───────── 자격증 ───────── */

function checkLicenses(docs: DocInput[]): CrossCheckItem[] {
  const title = "이력서 자격증 취득일과 자격증";
  const resumes = docs.filter((d) => d.fields.docType === "resume");
  const certs = docs.filter((d) => d.fields.docType === "license");
  const items: CrossCheckItem[] = [];
  for (const cert of certs) {
    for (const l of cert.fields.licenses) {
      for (const resume of resumes) {
        const claim = resume.fields.licenses.find((r) => sameOrg(r.name, l.name));
        const evidence = [ev(cert, "자격증", `${l.name ?? "?"} ${l.acquiredDate ?? "날짜 없음"}`)];
        if (!claim) {
          items.push({ code: "LICENSE_MISSING", title, outcome: "review", method: "comparison", message: `자격증(${l.name ?? "?"})이 이력서에는 없어요.`, evidence });
          continue;
        }
        evidence.push(ev(resume, "이력서", `${claim.name ?? "?"} ${claim.acquiredDate ?? "날짜 없음"}`));
        const same = sameDate(claim.acquiredDate, l.acquiredDate);
        items.push({
          code: "LICENSE_DATE",
          title,
          outcome: same ? "match" : "mismatch",
          method: "comparison",
          message: same ? `${l.name} 취득일이 일치해요.` : `${l.name} 취득일이 이력서(${claim.acquiredDate})와 자격증(${l.acquiredDate})에서 달라요.`,
          evidence,
        });
      }
    }
  }
  if (items.length === 0) return [skipped("LICENSE_DATE", title, "이력서와 자격증 사본이 모두 있어야 비교할 수 있어요.")];
  return items;
}

/* ───────── 어학 ───────── */

const TWO_YEAR_TESTS = /toeic|토익|toefl|토플|teps|텝스|opic|오픽|ielts|g-?telp|지텔프/i;

function checkLanguageTests(docs: DocInput[], today: Date): CrossCheckItem[] {
  const title = "어학성적 점수와 유효기간";
  const resumes = docs.filter((d) => d.fields.docType === "resume");
  const certs = docs.filter((d) => d.fields.docType === "language");
  const items: CrossCheckItem[] = [];

  for (const cert of certs) {
    for (const t of cert.fields.languageTests) {
      const evidence = [ev(cert, "성적표", `${t.testName ?? "?"} ${t.score ?? "?"} (${t.testDate ?? "응시일 없음"})`)];
      for (const resume of resumes) {
        const claim = resume.fields.languageTests.find((r) => sameOrg(r.testName, t.testName));
        if (!claim) continue;
        const same = normScore(claim.score) === normScore(t.score);
        items.push({
          code: "LANGUAGE_SCORE",
          title,
          outcome: same ? "match" : "mismatch",
          method: "comparison",
          message: same ? `${t.testName} 점수가 일치해요.` : `${t.testName} 점수가 이력서(${claim.score})와 성적표(${t.score})에서 달라요.`,
          evidence: [...evidence, ev(resume, "이력서", `${claim.testName ?? "?"} ${claim.score ?? "?"}`)],
        });
      }
      const taken = monthIndex(t.testDate);
      if (t.testName && TWO_YEAR_TESTS.test(t.testName) && taken !== null) {
        const expired = monthIndex(isoMonth(today))! - taken >= 24;
        items.push({
          code: "LANGUAGE_VALIDITY",
          title,
          outcome: expired ? "review" : "match",
          method: "calculation",
          message: expired
            ? `${t.testName} 응시일(${t.testDate})로부터 2년이 지나 유효기간이 끝났을 수 있어요.`
            : `${t.testName} 성적이 유효기간(2년) 안이에요.`,
          evidence,
        });
      }
    }
  }
  if (items.length === 0) return [skipped("LANGUAGE_SCORE", title, "어학 성적표가 있어야 확인할 수 있어요.")];
  return items;
}

/* ───────── 성적증명서: 평점 재계산, 졸업 후 성적 ───────── */

const SCALE_45: Record<string, number> = { "A+": 4.5, A0: 4.0, A: 4.0, "B+": 3.5, B0: 3.0, B: 3.0, "C+": 2.5, C0: 2.0, C: 2.0, "D+": 1.5, D0: 1.0, D: 1.0, F: 0 };
const SCALE_43: Record<string, number> = { "A+": 4.3, A0: 4.0, A: 4.0, "A-": 3.7, "B+": 3.3, B0: 3.0, B: 3.0, "B-": 2.7, "C+": 2.3, C0: 2.0, C: 2.0, "C-": 1.7, "D+": 1.3, D0: 1.0, D: 1.0, "D-": 0.7, F: 0 };

function checkTranscripts(docs: DocInput[]): CrossCheckItem[] {
  const transcripts = docs.filter((d) => d.fields.transcript);
  if (transcripts.length === 0) {
    return [skipped("GPA_RECALC", "성적증명서 평점 다시 계산", "성적증명서가 있어야 계산할 수 있어요.")];
  }
  const items: CrossCheckItem[] = [];
  for (const doc of transcripts) {
    items.push(...recalcGpa(doc));
    items.push(...termsAfterGraduation(doc, docs));
  }
  return items;
}

/** 과목별 학점과 성적으로 평점을 직접 계산해 표기된 평점과 비교한다 */
export function recalcGpa(doc: DocInput): CrossCheckItem[] {
  const title = "성적증명서 평점 다시 계산";
  const t = doc.fields.transcript!;
  const grades = t.courses.map((c) => normGrade(c.grade));
  const scale = t.gpaScale === 4.3 || grades.some((g) => g?.endsWith("-")) ? SCALE_43 : SCALE_45;
  const scaleName = scale === SCALE_43 ? "4.3" : "4.5";

  let points = 0;
  let gradedCredits = 0;
  let allCredits = 0;
  for (const [i, c] of t.courses.entries()) {
    if (c.credits === null) continue;
    allCredits += c.credits;
    const g = grades[i];
    if (g === null || !(g in scale)) continue; // P/NP 등은 평점 계산에서 뺀다
    points += scale[g] * c.credits;
    gradedCredits += c.credits;
  }

  if (t.gpa === null || gradedCredits === 0) {
    return [skipped("GPA_RECALC", title, "표기된 평점이나 과목별 성적을 읽지 못해 계산하지 못했어요.")];
  }

  const computed = Math.round((points / gradedCredits) * 100) / 100;
  const diff = Math.abs(computed - t.gpa);
  const items: CrossCheckItem[] = [
    {
      code: "GPA_RECALC",
      title,
      outcome: diff <= 0.05 ? "match" : "mismatch",
      method: "calculation",
      message:
        diff <= 0.05
          ? `과목 성적으로 다시 계산한 평점(${computed.toFixed(2)})이 표기된 평점(${t.gpa.toFixed(2)})과 같아요.`
          : `표기된 평점은 ${t.gpa.toFixed(2)}인데, 과목 ${t.courses.length}개의 성적으로 다시 계산하면 ${computed.toFixed(2)}예요. 평점이나 과목 성적이 고쳐졌을 수 있어요. (AI가 과목을 빠뜨리지 않고 읽었는지도 원본에서 확인해 주세요)`,
      evidence: [
        ev(doc, "표기된 평점", `${t.gpa.toFixed(2)} / ${scaleName}`),
        ev(doc, "다시 계산한 평점", `${computed.toFixed(2)} (${gradedCredits}학점 기준)`),
      ],
    },
  ];

  if (t.totalCredits !== null && Math.abs(t.totalCredits - allCredits) > 0.01) {
    items.push({
      code: "CREDITS_SUM",
      title: "성적증명서 총 학점 합계",
      outcome: "review",
      method: "calculation",
      message: `표기된 총 학점은 ${t.totalCredits}학점인데 과목 학점을 더하면 ${allCredits}학점이에요. 편입·인정 학점이 있거나 과목 일부를 읽지 못했을 수 있어요.`,
      evidence: [ev(doc, "표기된 총 학점", String(t.totalCredits)), ev(doc, "과목 학점 합계", String(allCredits))],
    });
  }
  return items;
}

function termsAfterGraduation(doc: DocInput, docs: DocInput[]): CrossCheckItem[] {
  const graduation =
    docs.find((d) => d.fields.docType === "graduation")?.fields.education.find((e) => e.graduationDate)?.graduationDate ??
    doc.fields.education.find((e) => e.graduationDate)?.graduationDate ??
    null;
  const grad = monthIndex(graduation);
  if (grad === null) return [];
  const late = doc.fields.transcript!.courses.filter((c) => {
    const end = termEnd(c.year, c.term);
    return end !== null && end > grad;
  });
  if (late.length === 0) return [];
  return [
    {
      code: "TERM_AFTER_GRADUATION",
      title: "졸업 뒤 학기 성적",
      outcome: "mismatch",
      method: "comparison",
      message: `졸업일(${graduation}) 뒤 학기에 수강한 과목이 ${late.length}개 있어요. 졸업일이나 성적이 맞는지 확인해 주세요.`,
      evidence: late.slice(0, 5).map((c) => ev(doc, "과목", `${c.year}년 ${c.term}학기 ${c.name}`)),
    },
  ];
}

/* ───────── 유틸 ───────── */

function ev(doc: DocInput, label: string, value: string): Evidence {
  return { fileId: doc.fileId, originalName: doc.originalName, label, value };
}

function skipped(code: string, title: string, message: string, evidence: Evidence[] = []): CrossCheckItem {
  return { code, title, outcome: "skipped", method: "comparison", message, evidence };
}

function normName(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

/** (주), 주식회사, 대학교/university 표기 차이는 무시하고 한쪽이 다른 쪽을 포함하면 같다고 본다 */
function sameOrg(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const n = (s: string) =>
    s.toLowerCase().replace(/\(주\)|㈜|주식회사|co\.,?\s*ltd\.?|inc\.?|corp\.?|[\s.,()-]/g, "");
  const x = n(a);
  const y = n(b);
  if (x.length > 0 && y.length > 0 && (x.includes(y) || y.includes(x))) return true;
  // 단어 순서만 다른 경우: "Engineer Information Processing" = "Information Processing Engineer"
  const words = (s: string) =>
    s.toLowerCase().split(/[^0-9a-z가-힣]+/).filter(Boolean).sort().join(" ");
  const wa = words(a);
  return wa.includes(" ") && wa === words(b);
}

function normScore(s: string | null): string {
  return (s ?? "").replace(/[^0-9a-z.]/gi, "").toLowerCase();
}

function normGrade(g: string | null): string | null {
  if (!g) return null;
  // "AO"(알파벳 O)로 읽힌 경우도 A0 로 맞춘다
  return g.trim().toUpperCase().replace(/\s/g, "").replace(/^([A-D])O$/, (_, letter: string) => `${letter}0`);
}

function monthIndex(d: string | null | undefined): number | null {
  if (!d) return null;
  const m = d.match(/^(\d{4})[-./](\d{1,2})/);
  if (!m) return null;
  return Number(m[1]) * 12 + (Number(m[2]) - 1);
}

function monthKey(d: string | null | undefined): string | null {
  const i = monthIndex(d);
  return i === null ? null : fmtMonth(i);
}

function fmtMonth(i: number): string {
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

function isoMonth(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** 둘 다 일까지 있으면 일까지, 아니면 연월만 비교 */
function sameDate(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const full = /^\d{4}-\d{2}-\d{2}$/;
  return full.test(a) && full.test(b) ? a === b : monthKey(a) === monthKey(b);
}

function period(start: string | null, end: string | null): string {
  return `${start ?? "?"} ~ ${end ?? "재직 중"}`;
}

/** 학기가 끝나는 달. 1학기 6월, 여름 8월, 2학기 12월, 겨울 다음 해 2월 */
function termEnd(year: number | null, term: string | null): number | null {
  if (!year || !term) return null;
  const t = term.trim();
  if (/^1/.test(t)) return year * 12 + 5;
  if (/여름|summer/i.test(t)) return year * 12 + 7;
  if (/^2/.test(t)) return year * 12 + 11;
  if (/겨울|winter/i.test(t)) return (year + 1) * 12 + 1;
  return null;
}
