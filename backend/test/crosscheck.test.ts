import { describe, expect, it } from "vitest";
import type { CrossCheckItem, ExtractedFields } from "../../shared/api-types.js";
import { runCrossChecks, type DocInput } from "../src/crosscheck.js";
import { fields } from "./fixtures.js";

let seq = 0;
function doc(name: string, f: ExtractedFields): DocInput {
  return { fileId: `f${++seq}`, originalName: name, fields: f };
}

const resume = (over: Partial<ExtractedFields> = {}) =>
  doc(
    "이력서.pdf",
    fields({
      docType: "resume",
      education: [{ school: "멋사대학교", major: "컴퓨터공학", admissionDate: "2021-03", graduationDate: "2025-02", status: "졸업" }],
      careers: [{ company: "(주)라이언테크", startDate: "2025-03", endDate: "2026-08", employmentType: "full_time" }],
      licenses: [{ name: "정보처리기사", acquiredDate: "2024-06-13", number: null }],
      languageTests: [{ testName: "TOEIC", score: "900", testDate: "2025-05-10" }],
      ...over,
    }),
  );

const graduation = (date = "2025-02-20", school = "멋사대학교") =>
  doc("졸업증명서.pdf", fields({ docType: "graduation", education: [{ school, major: "컴퓨터공학", admissionDate: "2021-03-02", graduationDate: date, status: "졸업" }] }));

const career = (start = "2025-03-04", end: string | null = "2026-08-31") =>
  doc("경력증명서.pdf", fields({ docType: "career", careers: [{ company: "라이언테크 주식회사", startDate: start, endDate: end, employmentType: "full_time" }] }));

const transcript = (gpa: number, grades: string[]) =>
  doc(
    "성적증명서.pdf",
    fields({
      docType: "transcript",
      education: [{ school: "멋사대학교", major: "컴퓨터공학", admissionDate: "2021-03", graduationDate: "2025-02", status: "졸업" }],
      transcript: {
        gpa,
        gpaScale: 4.5,
        totalCredits: grades.length * 3,
        courses: grades.map((g, i) => ({ year: 2021 + Math.floor(i / 2), term: i % 2 ? "2" : "1", name: `과목${i + 1}`, credits: 3, grade: g })),
      },
    }),
  );

const byCode = (checks: CrossCheckItem[], code: string) => checks.filter((c) => c.code === code);
const TODAY = new Date("2026-12-04");

describe("교차검증", () => {
  it("지원자 A: 서류끼리 모두 맞으면 불일치가 없다", () => {
    const checks = runCrossChecks([resume(), graduation(), career(), transcript(3.63, ["A+", "B+", "B0", "B+"])], TODAY);
    expect(checks.filter((c) => c.outcome === "mismatch")).toEqual([]);
    expect(byCode(checks, "GRADUATION_DATE")[0].outcome).toBe("match");
    expect(byCode(checks, "CAREER_PERIOD")[0].outcome).toBe("match");
    expect(byCode(checks, "NAME_MATCH")[0].outcome).toBe("match");
    expect(byCode(checks, "GPA_RECALC")[0].outcome).toBe("match");
  });

  it("지원자 B: 이력서 졸업일(2024-02)과 졸업증명서(2024-08)가 다르면 불일치", () => {
    const r = resume({ education: [{ school: "멋사대학교", major: null, admissionDate: "2020-03", graduationDate: "2024-02", status: "졸업" }] });
    const [check] = byCode(runCrossChecks([r, graduation("2024-08-20")], TODAY), "GRADUATION_DATE");
    expect(check.outcome).toBe("mismatch");
    expect(check.message).toContain("2024-02");
    expect(check.message).toContain("2024-08-20");
    expect(check.message).not.toContain("위조");
  });

  it("지원자 C: 과목 하나를 고쳐 표기 평점과 계산 평점이 다르면 불일치", () => {
    // 표기 4.30 이지만 A+, B+, B0, B+ 로 계산하면 3.63
    const [check] = byCode(runCrossChecks([transcript(4.3, ["A+", "B+", "B0", "B+"])], TODAY), "GPA_RECALC");
    expect(check.outcome).toBe("mismatch");
    expect(check.method).toBe("calculation");
    expect(check.message).toContain("4.30");
    expect(check.message).toContain("3.63");
  });

  it("P 학점은 평점 계산에서 빼고, A- 가 있으면 4.3 만점으로 계산한다", () => {
    const t = transcript(3.85, ["A0", "A-", "P"]);
    t.fields.transcript!.gpaScale = null;
    const [check] = byCode(runCrossChecks([t], TODAY), "GPA_RECALC");
    expect(check.outcome).toBe("match"); // (4.0 + 3.7) / 2 = 3.85
  });

  it("경력증명서보다 이력서 경력을 길게 적으면 불일치", () => {
    const [check] = byCode(runCrossChecks([resume(), career("2025-03-04", "2025-09-30")], TODAY), "CAREER_PERIOD");
    expect(check.outcome).toBe("mismatch");
    expect(check.message).toContain("퇴사일");
  });

  it("경력증명서 회사가 이력서에 없으면 불일치", () => {
    const other = doc("경력.pdf", fields({ docType: "career", careers: [{ company: "다른회사", startDate: "2024-01", endDate: "2024-06", employmentType: "intern" }] }));
    expect(byCode(runCrossChecks([resume(), other], TODAY), "CAREER_COMPANY_MISSING")[0].outcome).toBe("mismatch");
  });

  it("재학 중 정규직 근무는 위조가 아니라 확인 필요(review)", () => {
    const r = resume({ careers: [{ company: "라이언테크", startDate: "2023-01", endDate: "2023-12", employmentType: "full_time" }] });
    const [check] = byCode(runCrossChecks([r], TODAY), "STUDY_WORK_OVERLAP");
    expect(check.outcome).toBe("review");
    expect(check.message).toContain("11개월");
  });

  it("서류마다 이름이 다르면 불일치, 한글·영문 표기 차이는 비교하지 않는다", () => {
    const g = graduation();
    g.fields.name = "김민준";
    expect(byCode(runCrossChecks([resume(), g], TODAY), "NAME_MATCH")[0].outcome).toBe("mismatch");

    const en = graduation();
    en.fields.name = "Kim Minsu";
    expect(byCode(runCrossChecks([resume(), en], TODAY), "NAME_MATCH")[0].outcome).toBe("skipped");
  });

  it("자격증 이름의 단어 순서만 다르면 같은 자격증으로 본다", () => {
    const r = resume({ licenses: [{ name: "Engineer Information Processing", acquiredDate: "2025-06-13", number: null }] });
    const lic = doc("자격증.jpg", fields({ docType: "license", licenses: [{ name: "Information Processing Engineer", acquiredDate: "2025-06-13", number: null }] }));
    const checks = runCrossChecks([r, lic], TODAY);
    expect(byCode(checks, "LICENSE_MISSING")).toEqual([]);
    expect(byCode(checks, "LICENSE_DATE")[0].outcome).toBe("match");
  });

  it("자격증 취득일이 이력서와 다르면 불일치", () => {
    const lic = doc("자격증.jpg", fields({ docType: "license", licenses: [{ name: "정보처리기사", acquiredDate: "2025-06-13", number: "1234" }] }));
    expect(byCode(runCrossChecks([resume(), lic], TODAY), "LICENSE_DATE")[0].outcome).toBe("mismatch");
  });

  it("토익 점수가 다르면 불일치, 응시 2년이 지나면 확인 필요", () => {
    const toeic = doc("토익.pdf", fields({ docType: "language", languageTests: [{ testName: "TOEIC", score: "750", testDate: "2024-10-01" }] }));
    const checks = runCrossChecks([resume(), toeic], TODAY);
    expect(byCode(checks, "LANGUAGE_SCORE")[0].outcome).toBe("mismatch");
    expect(byCode(checks, "LANGUAGE_VALIDITY")[0].outcome).toBe("review");
  });

  it("졸업 뒤 학기 성적이 있으면 불일치", () => {
    const t = transcript(3.5, ["A+", "B+", "B0", "B+"]);
    t.fields.transcript!.courses.push({ year: 2025, term: "2", name: "졸업후과목", credits: 3, grade: "B+" });
    expect(byCode(runCrossChecks([t, graduation("2025-02-20")], TODAY), "TERM_AFTER_GRADUATION")[0].outcome).toBe("mismatch");
  });

  it("비교할 서류가 부족하면 skipped 로 남긴다", () => {
    const checks = runCrossChecks([resume()], TODAY);
    expect(byCode(checks, "GRADUATION_DATE")[0].outcome).toBe("skipped");
    expect(byCode(checks, "CAREER_PERIOD")[0].outcome).toBe("skipped");
  });
});
