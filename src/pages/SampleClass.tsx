import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { uiText } from "@/i18n/uiText";
import { skillSummary, studentReport, type Source } from "@/lib/institutions/report";
import { GRADE_PROFILES, type Grade } from "@/lib/grades";
import { SchoolTable } from "@/components/SchoolTable";
import { PageByline } from "@/components/PageByline";
import { usePageHead } from "@/hooks/usePageHead";
import {
  SAMPLE_ASSESSMENTS,
  SAMPLE_CLASS_NAME,
  SAMPLE_READINGS,
  SAMPLE_SCORES,
  SAMPLE_STUDENTS,
} from "@/data/sampleClass";
import "./Institutions.css";

/*
 * The sample class: what a school sees, filled with invented children.
 * It must stay free of the database client and the school API: everything on screen comes from
 * src/data/sampleClass.ts (guard: src/test/guards/sample-class.test.tsx).
 */
const gradeLabel = (value: Grade | null) => (value ? GRADE_PROFILES[value].shortLabel : "—");

function QuizTable({ source, studentId }: { source: Source; studentId?: string }) {
  const { t } = useTranslation();
  const assessments = studentId
    ? SAMPLE_ASSESSMENTS.filter((a) => a.student_id === studentId)
    : SAMPLE_ASSESSMENTS;
  return (
    <SchoolTable
      caption={t(source === "app" ? "sampleClass.appQuiz" : "sampleClass.teacherQuiz")}
      title={t("sampleClass.skill")}
      columns={[t("sampleClass.correct"), t("sampleClass.score")]}
      rows={skillSummary(assessments, SAMPLE_SCORES, source).map((s) => ({
        key: s.skill,
        title: t(`sampleClass.skills.${s.skill}`),
        cells: [`${s.correct} / ${s.total}`, `${s.percent}%`],
      }))}
    />
  );
}

/** The way out to the real thing, under every view. */
function RealThing() {
  const { t } = useTranslation();
  return (
    <section className="school-panel sample-real">
      <h2>{t("sampleClass.realTitle")}</h2>
      <p>{t("sampleClass.readOnly")}</p>
      <p>
        {t("sampleClass.realText")}{" "}
        <a href="mailto:privacy@time-2-read.com">privacy@time-2-read.com</a>
      </p>
      <p className="sample-screen-only">
        <Link to="/auth">{t("schoolDoors.signIn")}</Link>
      </p>
      <p className="sample-screen-only">
        <Link to="/schools">{t("sampleClass.leave")}</Link>
      </p>
    </section>
  );
}

export default function SampleClass() {
  const { t, i18n } = useTranslation();
  const [params] = useSearchParams();
  usePageHead("/schools/sample", t("sampleClass.metaTitle"), t("sampleClass.metaDescription"));
  const student = SAMPLE_STUDENTS.find((s) => s.id === params.get("child"));
  const heading = useRef<HTMLHeadingElement>(null);
  const firstView = useRef(true);
  // A new view starts at its heading: on screen and for a screen reader.
  useEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, [student?.id]);

  const report = (id: string, source: Source) =>
    studentReport(
      SAMPLE_STUDENTS.find((s) => s.id === id)!,
      SAMPLE_READINGS,
      SAMPLE_ASSESSMENTS,
      SAMPLE_SCORES,
      source,
    );
  const totals = (source: Source, ids: string[]) => {
    const reports = ids.map((id) => report(id, source));
    return {
      stories: reports.reduce((n, r) => n + r.stories, 0),
      minutes: reports.reduce((n, r) => n + r.minutes, 0),
    };
  };
  const ids = student ? [student.id] : SAMPLE_STUDENTS.map((s) => s.id);
  const linked = SAMPLE_READINGS.some((r) => r.source === "app" && ids.includes(r.student_id));
  const day = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(i18n.language);

  return (
    <main className="school-workspace sample-class">
      <p className="sample-banner">{t("sampleClass.banner")}</p>
      <div className="sample-body">
        <nav className="sample-ways" aria-label={t("sampleClass.ways")}>
          {student ? (
            <Link to="/schools/sample">{t("sampleClass.toClass")}</Link>
          ) : (
            <Link to="/schools">{t("sampleClass.leave")}</Link>
          )}
        </nav>
        <header>
          <p className="school-eyebrow">{t("sampleClass.label")}</p>
          <h1 ref={heading} tabIndex={-1}>
            {student ? student.display_name : SAMPLE_CLASS_NAME}
          </h1>
          {student ? (
            <p>
              {t("sampleClass.gradeLine", {
                school: gradeLabel(student.school_grade),
                reads: gradeLabel(student.reading_grade),
              })}
            </p>
          ) : (
            <p>{t("sampleClass.intro")}</p>
          )}
        </header>

        <p>{t("sampleClass.sources")}</p>
        <p>{t("sampleClass.teacherTotals", totals("teacher_recorded", ids))}</p>
        <p>
          {linked ? t("sampleClass.appTotals", totals("app", ids)) : t("sampleClass.noApp")}
        </p>

        <QuizTable source="teacher_recorded" studentId={student?.id} />
        {linked && <QuizTable source="app" studentId={student?.id} />}

        {student ? (
          <section className="school-panel">
            <h2>{t("sampleClass.history")}</h2>
            <ul className="sample-history">
              {SAMPLE_READINGS.filter((r) => r.student_id === student.id)
                .sort((a, b) => b.read_at.localeCompare(a.read_at))
                .map((r) => (
                  <li key={r.id}>
                    {day(r.read_at)} — <bdi>{r.story_title}</bdi>:{" "}
                    {t("sampleClass.min", { minutes: r.minutes })} ·{" "}
                    {t(r.completed ? "sampleClass.completed" : "sampleClass.inProgress")} ·{" "}
                    {t(r.source === "app" ? "sampleClass.fromApp" : "sampleClass.teacherRecorded")}
                  </li>
                ))}
            </ul>
          </section>
        ) : (
          <section className="school-panel">
            <h2>{t("sampleClass.students")}</h2>
            <SchoolTable
              caption={t("sampleClass.pick")}
              title={t("sampleClass.student")}
              columns={[
                uiText("School grade"),
                uiText("Reads at"),
                uiText("Stories"),
                uiText("Minutes"),
                t("sampleClass.appStories"),
                t("sampleClass.appMinutes"),
              ]}
              rows={SAMPLE_STUDENTS.map((s) => {
                const r = report(s.id, "teacher_recorded");
                const a = report(s.id, "app");
                return {
                  key: s.id,
                  title: (
                    <Link className="school-student" to={`/schools/sample?child=${s.id}`}>
                      {s.display_name}
                    </Link>
                  ),
                  cells: [
                    gradeLabel(r.schoolGrade),
                    gradeLabel(r.readingGrade),
                    r.stories,
                    r.minutes,
                    a.stories,
                    a.minutes,
                  ],
                };
              })}
            />
          </section>
        )}
        <RealThing />
        <PageByline />
      </div>
    </main>
  );
}
