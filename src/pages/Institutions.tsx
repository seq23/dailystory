import { useEffect, useState, useRef, type FormEvent, type ChangeEvent } from "react";
import { Link } from "react-router-dom";
import { uiText, useUiLanguage } from "@/i18n/uiText";
import { useTranslation } from "react-i18next";
import { SchoolDoors } from "@/components/SchoolDoors";
import { supabase } from "@/integrations/supabase/client";
import {
  institutionDb,
  institutionRpc,
  loadOwnAppProfiles,
  loadWorkspace,
} from "@/lib/institutions/api";
import {
  EMPTY_WORKSPACE,
  SKILLS,
  classGrowth,
  skillSummary,
  studentReport,
  sourceLabel,
  type Workspace,
  type Student,
} from "@/lib/institutions/report";
import { GRADES, GRADE_PROFILES } from "@/lib/grades";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "./Institutions.css";

/** "1 story", "2 stories": these lines are English-only copy. */
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
import { assessmentScores } from "@/lib/institutions/assessmentForm";
import { InstitutionRosterImport } from "@/components/InstitutionRosterImport";
import { SchoolTable } from "@/components/SchoolTable";

const gradeLabel = (value: string | null) =>
  value
    ? (GRADE_PROFILES[value as keyof typeof GRADE_PROFILES]?.shortLabel ??
      value)
    : "Not recorded";
const date = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString();
function changeObservationStudent(event: ChangeEvent<HTMLSelectElement>) {
  const select = event.currentTarget;
  const student = select.value;
  // Draft observations belong to one child. Keep the new selection, clear the
  // previous child's unsaved scores, grades, story and date.
  select.form?.reset();
  select.value = student;
}
function GradeSelect({
  name,
  label,
  value,
}: {
  name: string;
  label: string;
  value?: string | null;
}) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value ?? ""}>
        <option value="">Not recorded</option>
        {GRADES.map((g) => (
          <option key={g} value={g}>
            {GRADE_PROFILES[g].longLabel}
          </option>
        ))}
      </select>
    </label>
  );
}
function StudentDetail({
  student,
  workspace,
}: {
  student: Student;
  workspace: Workspace;
}) {
  const report = studentReport(
    student,
    workspace.readings,
    workspace.assessments,
    workspace.scores,
  );
  const app = studentReport(
    student,
    workspace.readings,
    workspace.assessments,
    workspace.scores,
    "app",
  );
  const linked = workspace.appLinks.some((l) => l.student_id === student.id);
  return (
    <section aria-label="Student report" className="school-panel">
      <h2>{student.display_name}</h2>
      <p>
        School grade: {gradeLabel(report.schoolGrade)} · Reads at:{" "}
        {gradeLabel(report.readingGrade)}
      </p>
      <p>
        Teacher recorded: {count(report.stories, "story", "stories")} completed · {report.minutes}{" "}
        {uiText("minutes")}
      </p>
      <p>
        From the app: {count(app.stories, "story", "stories")} completed · {app.minutes}{" "}
        {uiText("minutes")} · {count(app.wordsRead, "word read", "words read")}
        {linked ? "" : " · No app profile linked"}
      </p>
      <h3>Growth from teacher-recorded assessments</h3>
      {report.start && report.now ? (
        <p>
          {date(report.start.assessed_on)}:{" "}
          {gradeLabel(report.start.reading_grade)} →{" "}
          {date(report.now.assessed_on)}: {gradeLabel(report.now.reading_grade)}
          .{" "}
          {report.levelDelta === null
            ? "Two observations are needed for a comparison."
            : `${report.levelDelta > 0 ? "+" : ""}${report.levelDelta} grade steps.`}
        </p>
      ) : (
        <p>No reading-level assessments recorded.</p>
      )}
      <SchoolTable
        caption="Quiz growth by skill (percentage points)"
        title="Skill"
        columns={[uiText("Start"), "Latest", "Change"]}
        rows={report.skills.map((s) => ({
          key: s.skill,
          title: s.skill,
          cells: [
            s.first ? `${s.first.correct}/${s.first.total} · ${date(s.first.date)}` : "Not assessed",
            s.last ? `${s.last.correct}/${s.last.total} · ${date(s.last.date)}` : "Not assessed",
            s.delta === null ? "Needs two results" : `${s.delta > 0 ? "+" : ""}${s.delta} pp`,
          ],
        }))}
      />
      <h3>From the app</h3>
      <p>
        Recorded automatically while a linked app profile reads: its Reads-at
        setting and its in-app quizzes. Kept apart from teacher assessments and
        never combined with them.
      </p>
      {app.start && app.now ? (
        <p>
          Reads-at setting {date(app.start.assessed_on)}:{" "}
          {gradeLabel(app.start.reading_grade)} → {date(app.now.assessed_on)}:{" "}
          {gradeLabel(app.now.reading_grade)}.{" "}
          {app.levelDelta === null
            ? "Two changes are needed for a comparison."
            : `${app.levelDelta > 0 ? "+" : ""}${app.levelDelta} grade steps.`}
        </p>
      ) : (
        <p>No Reads-at changes recorded by the app.</p>
      )}
      <SchoolTable
        caption="App quiz results by skill (percentage points)"
        title="Skill"
        columns={[uiText("Start"), "Latest", "Change"]}
        rows={app.skills.map((s) => ({
          key: s.skill,
          title: s.skill,
          cells: [
            s.first ? `${s.first.correct}/${s.first.total} · ${date(s.first.date)}` : "Not assessed",
            s.last ? `${s.last.correct}/${s.last.total} · ${date(s.last.date)}` : "Not assessed",
            s.delta === null ? "Needs two results" : `${s.delta > 0 ? "+" : ""}${s.delta} pp`,
          ],
        }))}
      />
      <details>
        <summary>
          Assessment history ({report.history.length + app.history.length})
        </summary>
        <ul>
          {[...report.history, ...app.history]
            .sort((a, b) => a.assessed_on.localeCompare(b.assessed_on))
            .map((a) => (
              <li key={a.id}>
                {date(a.assessed_on)} — School grade {gradeLabel(a.school_grade)},
                Reads at {gradeLabel(a.reading_grade)} · {sourceLabel(a.source)}
              </li>
            ))}
        </ul>
      </details>
      <details>
        <summary>Reading history</summary>
        <ul>
          {workspace.readings
            .filter((r) => r.student_id === student.id)
            .sort((a, b) => b.read_at.localeCompare(a.read_at))
            .map((r) => (
              <li key={r.id}>
                {date(r.read_at)} — {r.story_title}: {r.minutes} min ·{" "}
                {r.completed ? "Completed" : "In progress"} · {sourceLabel(r.source)}
              </li>
            ))}
        </ul>
      </details>
    </section>
  );
}

export default function Institutions() {
  useUiLanguage();
  const { t } = useTranslation();
  const principal = useRef<string | null>(null);
  // The account whose school records the last read was for.
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>(EMPTY_WORKSPACE);
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [classId, setClassId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [teacherId, setTeacherId] = useState("");
  async function reload() {
    const expected = userId;
    const next = await loadWorkspace();
    if (principal.current !== expected) return;
    setWorkspace(next);
    setSchoolId((previous) =>
      next.schools.some((s) => s.id === previous)
        ? previous
        : (next.schools[0]?.id ?? ""),
    );
  }
  useEffect(() => {
    let active = true;
    let authEventSeen = false;
    // Clear records on every auth transition; a retained tab must not show the last user's class.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      authEventSeen = true;
      setAuthReady(true);
      setUserId((previous) => {
        const next = session?.user.id ?? null;
        principal.current = next;
        if (previous !== next) {
          setLoadedFor(null);
          setWorkspace(EMPTY_WORKSPACE);
          setSchoolId("");
          setClassId("");
          setStudentId("");
          setTeacherId("");
        }
        return next;
      });
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (active && !authEventSeen) {
        principal.current = data.session?.user.id ?? null;
        setUserId(principal.current);
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (!authReady) return;
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    void loadWorkspace()
      .then((data) => {
        if (active) {
          setWorkspace(data);
          setSchoolId(data.schools[0]?.id ?? "");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setLoadedFor(userId);
        }
      });
    return () => {
      active = false;
    };
  }, [userId, authReady]);
  const member = workspace.members.find(
    (m) => m.school_id === schoolId && m.user_id === userId,
  );
  const admin = member?.role === "school_admin";
  const classes = workspace.classes.filter(
    (c) =>
      c.school_id === schoolId &&
      (!teacherId || c.teacher_user_id === teacherId),
  );
  const selectedClass = classes.find((c) => c.id === classId);
  const enrollments = workspace.enrollments.filter(
    (e) =>
      e.school_id === schoolId &&
      (!selectedClass || e.class_id === selectedClass.id) &&
      classes.some((c) => c.id === e.class_id),
  );
  const ids = new Set(enrollments.map((e) => e.student_id));
  const students = workspace.students.filter((s) => ids.has(s.id));
  const classIds = new Set(
    classes
      .filter((c) => !selectedClass || c.id === selectedClass.id)
      .map((c) => c.id),
  );
  const reportWorkspace = {
    ...workspace,
    readings: workspace.readings.filter((r) => classIds.has(r.class_id)),
    assessments: workspace.assessments.filter((a) => classIds.has(a.class_id)),
  };
  const selectedStudent = students.find((s) => s.id === studentId);
  const summary = skillSummary(reportWorkspace.assessments, workspace.scores);
  const growth = classGrowth(
    students,
    reportWorkspace.readings,
    reportWorkspace.assessments,
    workspace.scores,
  );
  const teacherReadings = reportWorkspace.readings.filter(
    (r) => r.source === "teacher_recorded",
  );
  const appReadings = reportWorkspace.readings.filter((r) => r.source === "app");
  const appSummary = skillSummary(
    reportWorkspace.assessments,
    workspace.scores,
    "app",
  );
  const [appProfiles, setAppProfiles] = useState<
    Array<{ id: string; display_name: string }>
  >([]);
  useEffect(() => {
    let active = true;
    if (!userId || !schoolId) return;
    void loadOwnAppProfiles(userId)
      .then((rows) => {
        if (active) setAppProfiles(rows);
      })
      .catch(() => {
        if (active) setAppProfiles([]);
      });
    return () => {
      active = false;
    };
  }, [userId, schoolId]);
  async function mutate(task: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await task();
      await reload();
      setMessage(success);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  function formData(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    return new FormData(e.currentTarget);
  }
  const schoolChange = (id: string) => {
    setSchoolId(id);
    setClassId("");
    setStudentId("");
    setTeacherId("");
    setMessage("");
    setError("");
  };
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  // "No school records" is said only once a read for this very account came back empty:
  // never while it is loading, retrying or failed.
  const readOwnRecords = !!userId && loadedFor === userId;
  const noRecords = readOwnRecords && !busy && !error && !workspace.schools.length;
  // Until the session is known this stays a loading page, so a school account never sees the doors flash.
  if ((authReady && !userId) || noRecords)
    return <SchoolDoors signedOut={!userId} noRecords={noRecords} />;
  return (
    <main className="school-workspace">
      <header>
        <Link to="/">← Back to reading</Link>
        <p className="school-eyebrow">For educators</p>
        <h1>School reading workspace</h1>
        <p>Classroom records, one reader at a time.</p>
      </header>
      {loading || !readOwnRecords ? (
        <p role="status">Loading school records…</p>
      ) : (
        <>
          {error && (
            <div role="alert">
              <p>{error}</p>
              <Button
                disabled={busy}
                onClick={() => mutate(reload, "Records refreshed.")}
              >
                {uiText("Try again")}
              </Button>
            </div>
          )}
          {busy && <p role="status">Saving school records…</p>}
      {message && <p role="status">{message}</p>}
          {!workspace.schools.length ? (
            // Records could not be read (the alert above), or are being read again.
            <p>
              <Link to="/schools/sample">{t("schoolDoors.sampleDoor")}</Link>
            </p>
          ) : (
            <>
              <nav aria-label="Report filters" className="school-filters">
                <label>
                  School
                  <select
                    value={schoolId}
                    onChange={(e) => schoolChange(e.target.value)}
                  >
                    {workspace.schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {admin && (
                  <label>
                    Teacher
                    <select
                      value={teacherId}
                      onChange={(e) => {
                        setTeacherId(e.target.value);
                        setClassId("");
                        setStudentId("");
                      }}
                    >
                      <option value="">All teachers</option>
                      {workspace.members
                        .filter((m) => m.school_id === schoolId)
                        .map((m) => (
                          <option key={m.user_id} value={m.user_id}>
                            {m.user_id === userId ? "You" : m.user_id}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  Class
                  <select
                    value={selectedClass?.id ?? ""}
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setStudentId("");
                    }}
                  >
                    <option value="">All classes</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </nav>
              <p>
                {admin
                  ? "School administrator · Across assigned teachers"
                  : "Teacher · Your assigned classes"}{" "}
                · {students.length} child profiles
              </p>
              <section className="school-panel">
                <h2>{selectedClass?.name ?? "Across classes"}</h2>
                <p>
                  Two sources, always labelled and never added together:
                  teacher-recorded observations, and reading recorded from the
                  app by a child profile linked to a roster child. Household
                  reading on unlinked profiles is not included. A completed
                  reading record counts as one story session.
                </p>
                <p>
                  Teacher recorded:{" "}
                  <strong>
                    {teacherReadings.filter((r) => r.completed).length}
                  </strong>{" "}
                  {teacherReadings.filter((r) => r.completed).length === 1 ? "story" : "stories"} completed ·{" "}
                  <strong>
                    {Math.round(
                      teacherReadings.reduce(
                        (n, r) => n + Number(r.minutes),
                        0,
                      ) * 100,
                    ) / 100}
                  </strong>{" "}
                  {uiText("minutes")}
                </p>
                <p>
                  From the app:{" "}
                  <strong>{appReadings.filter((r) => r.completed).length}</strong>{" "}
                  {appReadings.filter((r) => r.completed).length === 1 ? "story" : "stories"} completed ·{" "}
                  <strong>
                    {Math.round(
                      appReadings.reduce((n, r) => n + Number(r.minutes), 0) *
                        100,
                    ) / 100}
                  </strong>{" "}
                  {uiText("minutes")} (time the reading page was open, up to 3
                  hours a session)
                </p>
                <SchoolTable
                  caption="Quiz results by skill · all teacher-recorded questions"
                  title="Skill"
                  columns={["Correct / questions", "Score"]}
                  rows={summary.map((s) => ({
                    key: s.skill,
                    title: s.skill,
                    cells: [s.total ? `${s.correct} / ${s.total}` : "Not assessed", s.percent === null ? "—" : `${s.percent}%`],
                  }))}
                />
                <SchoolTable
                  caption="Quiz results by skill · all in-app quiz questions"
                  title="Skill"
                  columns={["Correct / questions", "Score"]}
                  rows={appSummary.map((s) => ({
                    key: s.skill,
                    title: s.skill,
                    cells: [s.total ? `${s.correct} / ${s.total}` : "Not assessed", s.percent === null ? "—" : `${s.percent}%`],
                  }))}
                />
                <p>
                  Growth: {growth.paired} {uiText("of")} {growth.total} students have two
                  teacher-recorded reading levels.{" "}
                  {growth.meanGradeSteps === null
                    ? "No comparison yet."
                    : `Mean change for those same students: ${growth.meanGradeSteps} grade steps.`}{" "}
                  Observational results do not establish that the app caused
                  improvement.
                </p>
                <details>
                  <summary>Dated class growth comparisons</summary>
                  <SchoolTable
                    caption="First and latest recorded level per child"
                    title="Student"
                    columns={[uiText("Start"), "Latest", "Grade steps"]}
                    rows={students.map((s) => {
                      const r = studentReport(s, reportWorkspace.readings, reportWorkspace.assessments, workspace.scores);
                      return {
                        key: s.id,
                        title: s.display_name,
                        cells: [
                          r.start ? `${gradeLabel(r.start.reading_grade)} · ${date(r.start.assessed_on)}` : "Not assessed",
                          r.now ? `${gradeLabel(r.now.reading_grade)} · ${date(r.now.assessed_on)}` : "Not assessed",
                          r.levelDelta ?? "Needs two levels",
                        ],
                      };
                    })}
                  />
                  <SchoolTable
                    caption="Skill growth · same children at both endpoints for each skill"
                    title="Skill"
                    columns={["Paired students", "Start questions / dates", "Latest questions / dates", "Change"]}
                    rows={growth.skills.map((s) => ({
                      key: s.skill,
                      title: s.skill,
                      cells: [
                        `${s.paired}/${students.length}`,
                        s.paired
                          ? `${s.firstCorrect}/${s.firstTotal} · ${date(s.firstDates[0])}–${date(s.firstDates[s.firstDates.length - 1])}`
                          : "Not assessed",
                        s.paired
                          ? `${s.lastCorrect}/${s.lastTotal} · ${date(s.lastDates[0])}–${date(s.lastDates[s.lastDates.length - 1])}`
                          : "Not assessed",
                        s.delta === null ? "Needs two results" : `${s.delta} pp`,
                      ],
                    }))}
                  />
                </details>
              </section>
              <section className="school-panel">
                <h2>Students</h2>
                {!students.length ? (
                  <p>
                    No students in this view. Create a class, then add a child
                    profile.
                  </p>
                ) : (
                  <SchoolTable
                    caption="Select a student for dated reading and skill history"
                    title="Student"
                    columns={[uiText("School grade"), uiText("Reads at"), uiText("Stories"), uiText("Minutes"), "App stories", "App minutes"]}
                    rows={students.map((s) => {
                      const r = studentReport(s, reportWorkspace.readings, reportWorkspace.assessments, workspace.scores);
                      const a = studentReport(s, reportWorkspace.readings, reportWorkspace.assessments, workspace.scores, "app");
                      return {
                        key: s.id,
                        title: (
                          <button className="school-student" onClick={() => setStudentId(s.id)}>
                            {s.display_name}
                          </button>
                        ),
                        cells: [gradeLabel(r.schoolGrade), gradeLabel(r.readingGrade), r.stories, r.minutes, a.stories, a.minutes],
                      };
                    })}
                  />
                )}
              </section>
              {selectedStudent && (
                <StudentDetail
                  student={selectedStudent}
                  workspace={reportWorkspace}
                />
              )}
              <section className="school-panel" key={`entry:${schoolId}:${selectedClass?.id ?? "all"}`}>
                <h2>Manage classroom records</h2>
                <details>
                  <summary>Create a class</summary>
                  <form
                    onSubmit={(e) => {
                      const f = formData(e);
                      void mutate(async () => {
                        const { error } = await institutionDb
                          .from("institution_classes")
                          .insert({
                            school_id: schoolId,
                            teacher_user_id: String(f.get("teacher")),
                            name: String(f.get("name")).trim(),
                          });
                        if (error) throw new Error(error.message);
                      }, "Class created. Choose it in the class filter.");
                    }}
                  >
                    <label>
                      Class name
                      <Input name="name" required maxLength={100} />
                    </label>
                    <label>
                      Teacher
                      <select name="teacher" defaultValue={userId}>
                        {workspace.members
                          .filter(
                            (m) =>
                              m.school_id === schoolId &&
                              (admin || m.user_id === userId),
                          )
                          .map((m) => (
                            <option key={m.user_id} value={m.user_id}>
                              {m.user_id === userId ? "You" : m.user_id}
                            </option>
                          ))}
                      </select>
                    </label>
                    <Button disabled={busy}>Create class</Button>
                  </form>
                </details>
                {admin && (
                  <details>
                    <summary>Assign an existing teacher account</summary>
                    <form
                      onSubmit={(e) => {
                        const f = formData(e);
                        void mutate(
                          () =>
                            institutionRpc("institution_assign_teacher", {
                              p_school: schoolId,
                              p_user: String(f.get("user")),
                            }),
                          "Teacher assigned.",
                        );
                      }}
                    >
                      <label>
                        Existing account UUID
                        <Input
                          name="user"
                          required
                          pattern="[0-9a-fA-F-]{36}"
                        />
                      </label>
                      <p>
                        This assigns school access to an existing adult account.
                        It does not send an invitation.
                      </p>
                      <Button disabled={busy}>Assign teacher</Button>
                    </form>
                  </details>
                )}
                {!selectedClass ? (
                  <p>
                    Choose a specific class above to add students or record
                    work.
                  </p>
                ) : (
                  <>
                    <InstitutionRosterImport
                      key={`${schoolId}:${classId}`}
                      schoolId={schoolId}
                      classId={classId}
                      admin={admin}
                      onSaved={reload}
                    />
                    <details>
                      <summary>Add a child profile</summary>
                      <form
                        onSubmit={(e) => {
                          const f = formData(e);
                          void mutate(
                            () =>
                              institutionRpc("institution_import_roster", {
                                p_class: classId,
                                p_rows: [
                                  {
                                    external_id: String(
                                      f.get("external_id"),
                                    ).trim(),
                                    display_name: String(f.get("name")).trim(),
                                    school_grade: f.get("school_grade") || null,
                                    reading_grade:
                                      f.get("reading_grade") || null,
                                  },
                                ],
                              }),
                            "Student added.",
                          );
                        }}
                      >
                        <label>
                          School roster ID
                          <Input name="external_id" required maxLength={120} />
                        </label>
                        <label>
                          Display name or alias
                          <Input name="name" required maxLength={100} />
                        </label>
                        <GradeSelect name="school_grade" label="School grade" />
                        <GradeSelect name="reading_grade" label="Reads at" />
                        <Button disabled={busy}>Add student</Button>
                      </form>
                    </details>
                    {!!students.length && (
                      <>
                        <details>
                          <summary>Record a reading session</summary>
                          <form
                            onSubmit={(e) => {
                              const f = formData(e);
                              void mutate(async () => {
                                const { error } = await institutionDb
                                  .from("institution_readings")
                                  .insert({
                                    school_id: schoolId,
                                    class_id: classId,
                                    student_id: String(f.get("student")),
                                    story_title: String(f.get("story")).trim(),
                                    minutes: Number(f.get("minutes")),
                                    completed: f.get("completed") === "on",
                                    read_at: String(f.get("date")),
                                  });
                                if (error) throw new Error(error.message);
                              }, "Reading recorded.");
                            }}
                          >
                            <label>
                              Student
                              <select name="student" onChange={changeObservationStudent}>
                                {students.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.display_name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Story title
                              <Input name="story" required maxLength={200} />
                            </label>
                            <label>
                              Minutes read
                              <Input
                                name="minutes"
                                type="number"
                                min="0"
                                max="180"
                                step="0.01"
                                required
                              />
                            </label>
                            <label>
                              Reading date
                              <Input
                                name="date"
                                type="date"
                                max={today}
                                defaultValue={today}
                                required
                              />
                            </label>
                            <label className="school-check">
                              <input
                                name="completed"
                                type="checkbox"
                                defaultChecked
                              />{" "}
                              Story completed
                            </label>
                            <Button disabled={busy}>Save reading</Button>
                          </form>
                        </details>
                        <details>
                          <summary>Record a level and quiz assessment</summary>
                          <form
                            onSubmit={(e) => {
                              const f = formData(e);
                              void mutate(
                                () =>
                                  institutionRpc(
                                    "institution_record_assessment",
                                    {
                                      p_class: classId,
                                      p_student: String(f.get("student")),
                                      p_date: String(f.get("date")),
                                      p_school_grade:
                                        f.get("school_grade") || null,
                                      p_reading_grade:
                                        f.get("reading_grade") || null,
                                      p_scores: assessmentScores(f),
                                    },
                                  ),
                                "Assessment recorded.",
                              );
                            }}
                          >
                            <label>
                              Student
                              <select name="student" onChange={changeObservationStudent}>
                                {students.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.display_name}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Assessment date
                              <Input
                                name="date"
                                type="date"
                                max={today}
                                defaultValue={today}
                                required
                              />
                            </label>
                            <GradeSelect
                              name="school_grade"
                              label="School grade observed"
                            />
                            <GradeSelect
                              name="reading_grade"
                              label="Reads at observed"
                            />
                            <p>
                              Leave an unassessed skill empty. Correct answers
                              and question counts must both come from the actual
                              quiz.
                            </p>
                            {SKILLS.map((skill) => (
                              <fieldset key={skill}>
                                <legend>{skill}</legend>
                                <label>
                                  Correct
                                  <Input
                                    name={`${skill}_correct`}
                                    type="number"
                                    min="0"
                                    max="1000"
                                  />
                                </label>
                                <label>
                                  Questions
                                  <Input
                                    name={`${skill}_total`}
                                    type="number"
                                    min="1"
                                    max="1000"
                                  />
                                </label>
                              </fieldset>
                            ))}
                            <Button disabled={busy}>Save assessment</Button>
                          </form>
                        </details>
                      </>
                    )}
                  </>
                )}
                <details>
                  <summary>Link an app profile to a roster child</summary>
                  <p>
                    Link a child profile on your own account (for example a
                    classroom profile) to a roster child in your class. While
                    linked, that profile's reading sessions, in-app quizzes and
                    Reads-at changes are recorded here as "From the app".
                    Nothing read before the link is copied. Household profiles
                    on other accounts cannot be linked.
                  </p>
                  {/* Where a linked or school reader's text goes (her yes 5 Dec 2026, wording from the
                      review of #198, account settings checked 5 Dec 2026). Matches TEXT_CHAIN in
                      supabase/functions/_shared/storyTextProvider.ts and /subprocessors. Read-aloud:
                      VOICE_ROUTE in supabase/functions/_shared/readAloudVoice.ts (her pick 5 Dec 2026). */}
                  <ul className="list-disc pl-5 space-y-1" data-testid="school-ai-text">
                    <li>
                      For linked and school accounts, story pages and quizzes are written by
                      Cloudflare Workers AI. Cloudflare's published terms say it does not train on
                      this text or keep it after answering.
                    </li>
                    <li>
                      If Workers AI fails or gives an unusable answer, the same request goes to
                      OpenAI's paid API; our account does not share data with OpenAI for training,
                      and OpenAI keeps it for up to 30 days to check for abuse.
                    </li>
                    <li>
                      Before either service sees a story or quiz request, the reader's own first
                      name is swapped for a stand-in. Nothing else is removed: other names, places
                      or details a child types, and any text sent for spelling, translation or word
                      meanings, are sent as written.
                    </li>
                    <li>
                      To read a story or a tapped word aloud, the text, including the reader's first
                      name when the story uses it, goes to Cloudflare's voice service (Workers AI).
                      Cloudflare states it does not keep this text after answering or use it to train
                      AI models.
                    </li>
                    <li>
                      Voice mode, where a reader talks with the reading helper, still uses ElevenLabs,
                      which hears what the reader says and receives the words the reader asks about.
                      The app does not send the story's title, the story's text or the reader's
                      saved name to the voice helper; “that word” is sent in place of a word that
                      matches the saved name. A name said aloud near the microphone, a nickname or
                      another form of the name can still reach the voice helper. The helper runs on
                      Anthropic's Claude through ElevenLabs, and ElevenLabs keeps a text record of
                      the conversation.
                    </li>
                    <li>Pictures are turned off.</li>
                    <li>
                      Every service we use is listed on our{" "}
                      <Link to="/subprocessors" className="underline">Subprocessors page</Link>.
                    </li>
                  </ul>
                  {!students.length || !appProfiles.length ? (
                    <p>
                      {!students.length
                        ? "Add a roster child first."
                        : "Create a child profile on this account first, in the app's profile settings."}
                    </p>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        const f = formData(e);
                        void mutate(
                          () =>
                            institutionRpc("institution_link_app_profile", {
                              p_student: String(f.get("student")),
                              p_child_profile: String(f.get("profile")),
                            }),
                          "App profile linked. New reading will appear here.",
                        );
                      }}
                    >
                      <label>
                        Roster child
                        <select name="student" required>
                          {students
                            .filter(
                              (s) =>
                                !workspace.appLinks.some(
                                  (l) => l.student_id === s.id,
                                ),
                            )
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.display_name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Your app profile
                        <select name="profile" required>
                          {appProfiles
                            .filter(
                              (p) =>
                                !workspace.appLinks.some(
                                  (l) => l.child_profile_id === p.id,
                                ),
                            )
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.display_name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <Button disabled={busy}>Link app profile</Button>
                    </form>
                  )}
                  {workspace.appLinks
                    .filter((l) => students.some((s) => s.id === l.student_id))
                    .map((l) => (
                      <p key={l.child_profile_id}>
                        {students.find((s) => s.id === l.student_id)
                          ?.display_name}{" "}
                        · linked {date(l.linked_at.slice(0, 10))}{" "}
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            void mutate(
                              () =>
                                institutionRpc("institution_unlink_app_profile", {
                                  p_child_profile: l.child_profile_id,
                                }),
                              "Unlinked. Recorded app history stays.",
                            )
                          }
                        >
                          Unlink
                        </Button>
                      </p>
                    ))}
                </details>
                {admin && selectedStudent && (
                  <details>
                    <summary>Delete this institutional child profile</summary>
                    <p>
                      Removes {selectedStudent.display_name}, all school
                      enrollments, readings and assessments permanently. Type
                      the roster ID to confirm.
                    </p>
                    <form
                      onSubmit={(e) => {
                        const f = formData(e);
                        if (f.get("confirm") !== selectedStudent.external_id) {
                          setError("The roster ID did not match.");
                          return;
                        }
                        void mutate(
                          () =>
                            institutionRpc("institution_delete_student", {
                              p_student: selectedStudent.id,
                            }),
                          "Student and institutional records deleted.",
                        );
                      }}
                    >
                      <label>
                        Roster ID
                        <Input name="confirm" required />
                      </label>
                      <Button variant="destructive" disabled={busy}>
                        Delete student records
                      </Button>
                    </form>
                  </details>
                )}
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}
