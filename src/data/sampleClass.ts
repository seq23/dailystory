/**
 * The sample class at /schools/sample. Every child, book and number here is invented.
 * It is fixed data in the page: nothing is read from or written to a database.
 * The shape is the real school workspace's (src/lib/institutions/report.ts), so the same
 * tables draw it. One assessment per child per source: no trend or gain can be shown.
 */
import {
  SKILLS,
  type Assessment,
  type Reading,
  type Score,
  type Source,
  type Student,
} from "@/lib/institutions/report";
import type { Grade } from "@/lib/grades";

export const SAMPLE_CLASS_NAME = "Room 4 reading group";

/** correct answers per skill, in SKILLS order, out of QUESTIONS each. */
type Quiz = readonly [number, number, number, number, number];
const QUESTIONS = 10;
type Read = readonly [date: string, title: string, minutes: number, completed: boolean];

interface Invented {
  id: string;
  name: string;
  school: Grade;
  reads: Grade;
  quiz: Quiz;
  stories: readonly Read[];
  /** Only for the children whose app profile is linked in this sample. */
  app?: { quiz: Quiz; stories: readonly Read[] };
}

const CHILDREN: readonly Invented[] = [
  {
    id: "pip", name: "Pip Marigold", school: "2", reads: "2", quiz: [8, 7, 7, 8, 6],
    stories: [
      ["2026-12-01", "The Lantern in the Pear Tree", 14, true],
      ["2026-12-08", "Otto and the Very Long Scarf", 12, true],
    ],
    app: {
      quiz: [8, 6, 8, 8, 6],
      stories: [["2026-12-10", "Story read in the app", 9, true]],
    },
  },
  {
    id: "juniper", name: "Juniper Moonbeam", school: "2", reads: "3", quiz: [9, 8, 9, 9, 8],
    stories: [
      ["2026-12-01", "The Lantern in the Pear Tree", 14, true],
      ["2026-12-08", "Otto and the Very Long Scarf", 12, true],
      ["2026-12-15", "The Snail Who Kept Time", 16, true],
    ],
  },
  {
    id: "bramble", name: "Bramble Kite", school: "2", reads: "1", quiz: [6, 5, 5, 6, 4],
    stories: [
      ["2026-12-01", "The Lantern in the Pear Tree", 14, true],
      ["2026-12-08", "Otto and the Very Long Scarf", 7, false],
    ],
    app: {
      quiz: [6, 5, 6, 7, 4],
      stories: [["2026-12-11", "Story read in the app", 11, true]],
    },
  },
  {
    id: "sunny", name: "Sunny Pebblebrook", school: "2", reads: "2", quiz: [7, 8, 6, 7, 7],
    stories: [["2026-12-08", "Otto and the Very Long Scarf", 12, true]],
  },
  {
    id: "clover", name: "Clover Finch", school: "2", reads: "2", quiz: [8, 6, 8, 7, 7],
    stories: [
      ["2026-12-08", "Otto and the Very Long Scarf", 12, true],
      ["2026-12-15", "The Snail Who Kept Time", 16, true],
    ],
  },
  {
    id: "tumble", name: "Tumble Nightingale", school: "2", reads: "1", quiz: [5, 6, 5, 5, 4],
    stories: [["2026-12-01", "The Lantern in the Pear Tree", 14, true]],
  },
  {
    id: "maple", name: "Maple Thundercloud", school: "2", reads: "3", quiz: [9, 9, 8, 8, 9],
    stories: [
      ["2026-12-01", "The Lantern in the Pear Tree", 14, true],
      ["2026-12-15", "The Snail Who Kept Time", 16, true],
    ],
    app: {
      quiz: [9, 8, 8, 9, 8],
      stories: [["2026-12-16", "Story read in the app", 13, true]],
    },
  },
  {
    id: "fern", name: "Fern Applegate-Wump", school: "2", reads: "2", quiz: [7, 7, 7, 6, 6],
    stories: [["2026-12-15", "The Snail Who Kept Time", 16, true]],
  },
];

const SCHOOL = "sample-school";

export const SAMPLE_STUDENTS: Student[] = CHILDREN.map((c, i) => ({
  id: c.id,
  school_id: SCHOOL,
  external_id: `SAMPLE-${i + 1}`,
  display_name: c.name,
  school_grade: c.school,
  reading_grade: c.reads,
  created_at: "2026-09-01",
}));

const reading = (child: Invented, source: Source, [read_at, story_title, minutes, completed]: Read): Reading => ({
  id: `${child.id}-${source}-${read_at}`,
  school_id: SCHOOL,
  class_id: "sample-class",
  student_id: child.id,
  story_title,
  minutes,
  completed,
  read_at,
  source,
});

export const SAMPLE_READINGS: Reading[] = CHILDREN.flatMap((c) => [
  ...c.stories.map((r) => reading(c, "teacher_recorded", r)),
  ...(c.app?.stories ?? []).map((r) => reading(c, "app", r)),
]);

const checks: { child: Invented; source: Source; quiz: Quiz }[] = CHILDREN.flatMap((child) => [
  { child, source: "teacher_recorded" as Source, quiz: child.quiz },
  ...(child.app ? [{ child, source: "app" as Source, quiz: child.app.quiz }] : []),
]);

export const SAMPLE_ASSESSMENTS: Assessment[] = checks.map(({ child, source }) => ({
  id: `${child.id}-${source}`,
  school_id: SCHOOL,
  class_id: "sample-class",
  student_id: child.id,
  assessed_on: "2026-12-09",
  school_grade: child.school,
  reading_grade: child.reads,
  recorded_at: "2026-12-09T15:00:00Z",
  source,
}));

export const SAMPLE_SCORES: Score[] = checks.flatMap(({ child, source, quiz }) =>
  SKILLS.map((skill, i) => ({
    assessment_id: `${child.id}-${source}`,
    skill,
    correct: quiz[i],
    total: QUESTIONS,
  })),
);
