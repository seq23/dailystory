import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Institutions from "@/pages/Institutions";
import { EMPTY_WORKSPACE } from "@/lib/institutions/report";
import { TEXT_CHAIN } from "../../../supabase/functions/_shared/storyTextProvider";
import { VOICE_ROUTE } from "../../../supabase/functions/_shared/readAloudVoice";
import { VOICE_HELPER_AVAILABLE } from "@/config/voiceHelper";
const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  profiles: vi.fn(async () => [] as Array<{ id: string; display_name: string }>),
  rpc: vi.fn(),
  insert: vi.fn(),
  listener: null as any,
  user: "fixture-adult",
  session: null as Promise<any> | null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: async () => mocks.session ?? ({
        data: { session: mocks.user ? { user: { id: mocks.user } } : null },
      }),
      onAuthStateChange: (listener: any) => {
        mocks.listener = listener;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
    functions: {
      invoke: async () => ({
        data: { classlink: "not_connected" },
        error: null,
      }),
    },
  },
}));
vi.mock("@/lib/institutions/api", () => ({
  loadWorkspace: () => mocks.load(),
  loadOwnAppProfiles: () => mocks.profiles(),
  institutionRpc: (...args: any[]) => mocks.rpc(...args),
  institutionDb: {
    from: () => ({ insert: (...args: any[]) => mocks.insert(...args) }),
  },
}));
const fixture = {
  ...EMPTY_WORKSPACE,
  schools: [{ id: "school-a", name: "Fixture School" }],
  members: [
    { school_id: "school-a", user_id: "fixture-adult", role: "teacher" },
  ],
  classes: [
    {
      id: "class-a",
      school_id: "school-a",
      teacher_user_id: "fixture-adult",
      name: "Fixture Class",
    },
  ],
  students: [
    {
      id: "reader-a",
      school_id: "school-a",
      external_id: "fixture-a",
      display_name: "Reader A",
      school_grade: "2",
      reading_grade: "1",
      created_at: "2026-10-01",
    },
  ],
  enrollments: [
    { class_id: "class-a", school_id: "school-a", student_id: "reader-a" },
  ],
};
beforeEach(() => {
  mocks.user = "fixture-adult";
  mocks.session = null;
  mocks.load.mockResolvedValue(fixture);
  mocks.rpc.mockResolvedValue(1);
  mocks.insert.mockResolvedValue({ error: null });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const show = () =>
  render(
    <MemoryRouter>
      <Institutions />
    </MemoryRouter>,
  );
// The wording agreed for the school page (reviewer's sentence with the 5 Dec 2026 account checks).
const SCHOOL_AI_TEXT = "For linked and school accounts, story pages and quizzes are written by Cloudflare Workers AI. Cloudflare's published terms say it does not train on this text or keep it after answering. If Workers AI fails or gives an unusable answer, the same request goes to OpenAI's paid API; our account does not share data with OpenAI for training, and OpenAI keeps it for up to 30 days to check for abuse. Before either service sees a story or quiz request, the reader's own first name is swapped for a stand-in. Nothing else is removed: other names, places or details a child types, and any text sent for spelling, translation or word meanings, are sent as written. To read a story or a tapped word aloud, the text, including the reader's first name when the story uses it, goes to Cloudflare's voice service (Workers AI). Cloudflare states it does not keep this text after answering or use it to train AI models. The talking reading helper (voice mode) is switched off, and reading aloud no longer uses ElevenLabs. Pictures are turned off. Every service we use is listed on our Subprocessors page.";
describe("school workspace user journeys", () => {
  it("shows the sample class door, with school sign-in below it, without loading student data for a signed-out visitor", async () => {
    mocks.user = "";
    show();
    const signIn = await screen.findByRole("link", { name: "School sign-in" });
    expect(signIn).toHaveAttribute("href", "/auth");
    const door = screen.getByRole("link", { name: /See a sample class/ });
    expect(door).toHaveAttribute("href", "/schools/sample");
    expect(door.compareDocumentPosition(signIn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("School reading workspace")).not.toBeInTheDocument();
    expect(screen.queryByText("For educators")).not.toBeInTheDocument();
    expect(screen.queryByText(/No school records are linked/)).not.toBeInTheDocument();
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("keeps loading until authentication and workspace records have resolved", async () => {
    let resolveSession!: (value: any) => void;
    mocks.session = new Promise((resolve) => { resolveSession = resolve; });
    show();
    expect(screen.getByRole("status")).toHaveTextContent("Loading school records");
    expect(screen.queryByRole("link", { name: /See a sample class/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/No school records are linked/)).not.toBeInTheDocument();
    expect(mocks.load).not.toHaveBeenCalled();
    resolveSession({ data: { session: { user: { id: "fixture-adult" } } } });
    expect(await screen.findByRole("button", { name: "Reader A" })).toBeInTheDocument();
  });
  it("gives an account with no school the sample door and how a school gets set up", async () => {
    mocks.load.mockResolvedValue(EMPTY_WORKSPACE);
    show();
    // The loading line is a status too, so wait for the words and then check their role.
    expect(await screen.findByText(/No school records are linked to this account\./)).toHaveAttribute("role", "status");
    expect(screen.getByRole("link", { name: /See a sample class/ })).toHaveAttribute("href", "/schools/sample");
    expect(screen.getByRole("link", { name: "privacy@time-2-read.com" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "School sign-in" })).not.toBeInTheDocument();
    expect(screen.queryByText("Reader A")).not.toBeInTheDocument();
  });
  it("never says an account has no school records when they could not be read", async () => {
    mocks.load.mockRejectedValue(new Error("read failed"));
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("read failed");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText(/No school records are linked/)).not.toBeInTheDocument();
  });
  it("renders recorded-only class and student reports, and requires a selected class for entry", async () => {
    show();
    await screen.findByRole("button", { name: "Reader A" });
    expect(screen.getByText(/Choose a specific class/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reader A" }));
    expect(
      screen.getByText("No reading-level assessments recorded."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Assign an existing teacher account"),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Class"), {
      target: { value: "class-a" },
    });
    expect(screen.getByText("Record a reading session")).toBeInTheDocument();
  });
  it("saves actual reading values into the chosen class", async () => {
    show();
    await screen.findByRole("button", { name: "Reader A" });
    fireEvent.change(screen.getByLabelText("Class"), {
      target: { value: "class-a" },
    });
    fireEvent.change(screen.getByLabelText("Story title"), {
      target: { value: "Fixture story" },
    });
    fireEvent.change(screen.getByLabelText("Minutes read"), {
      target: { value: "4.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save reading" }));
    await waitFor(() =>
      expect(mocks.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          school_id: "school-a",
          class_id: "class-a",
          student_id: "reader-a",
          story_title: "Fixture story",
          minutes: 4.5,
          completed: true,
        }),
      ),
    );
  });
  it("clears the previous class when the adult signs out", async () => {
    show();
    await screen.findByRole("button", { name: "Reader A" });
    mocks.listener("SIGNED_OUT", null);
    await screen.findByRole("link", { name: "School sign-in" });
    expect(screen.queryByText("Reader A")).not.toBeInTheDocument();
  });
  it("clears unsaved observations when switching classes", async () => {
    mocks.load.mockResolvedValue({ ...fixture, classes: [
      ...fixture.classes, { ...fixture.classes[0], id: "class-b", name: "Fixture Class B" },
    ], enrollments: [...fixture.enrollments, { ...fixture.enrollments[0], class_id: "class-b" }] });
    show();
    await screen.findByRole("button", { name: "Reader A" });
    fireEvent.change(screen.getByLabelText("Class"), { target: { value: "class-a" } });
    fireEvent.change(screen.getByLabelText("Story title"), { target: { value: "Unsaved fixture story" } });
    const inference = within(screen.getByRole("group", { name: "inference" }));
    fireEvent.change(inference.getByLabelText("Correct"), { target: { value: "2" } });
    fireEvent.change(inference.getByLabelText("Questions"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Class"), { target: { value: "class-b" } });
    expect(screen.getByLabelText("Story title")).toHaveValue("");
    expect(within(screen.getByRole("group", { name: "inference" })).getByLabelText("Correct")).toHaveValue(null);
    expect(within(screen.getByRole("group", { name: "inference" })).getByLabelText("Questions")).toHaveValue(null);
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("clears unsaved reading and quiz values when choosing another child", async () => {
    mocks.load.mockResolvedValue({ ...fixture, students: [...fixture.students, {
      ...fixture.students[0], id: "reader-b", external_id: "fixture-b", display_name: "Reader B",
    }], enrollments: [...fixture.enrollments, { ...fixture.enrollments[0], student_id: "reader-b" }] });
    show();
    await screen.findByRole("button", { name: "Reader A" });
    fireEvent.change(screen.getByLabelText("Class"), { target: { value: "class-a" } });
    const story = screen.getByLabelText("Story title");
    fireEvent.change(story, { target: { value: "Unsaved fixture story" } });
    fireEvent.change(screen.getByLabelText("Minutes read"), { target: { value: "12" } });
    fireEvent.change(within(story.closest("form")!).getByLabelText("Student"), { target: { value: "reader-b" } });
    expect(story).toHaveValue("");
    expect(screen.getByLabelText("Minutes read")).toHaveValue(null);
    expect(within(story.closest("form")!).getByLabelText("Student")).toHaveValue("reader-b");
    const inference = within(screen.getByRole("group", { name: "inference" }));
    fireEvent.change(inference.getByLabelText("Correct"), { target: { value: "0" } });
    fireEvent.change(inference.getByLabelText("Questions"), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Reads at observed"), { target: { value: "2" } });
    const assessmentForm = inference.getByLabelText("Correct").closest("form")!;
    fireEvent.change(within(assessmentForm).getByLabelText("Student"), { target: { value: "reader-b" } });
    expect(inference.getByLabelText("Correct")).toHaveValue(null);
    expect(inference.getByLabelText("Questions")).toHaveValue(null);
    expect(screen.getByLabelText("Reads at observed")).toHaveValue("");
    expect(within(assessmentForm).getByLabelText("Student")).toHaveValue("reader-b");
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("keeps records visible on token refresh for the same adult", async () => {
    show();
    await screen.findByRole("button", { name: "Reader A" });
    mocks.listener("TOKEN_REFRESHED", { user: { id: "fixture-adult" } });
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Reader A" }),
      ).toBeInTheDocument(),
    );
  });
  it("lets a school admin filter real reading and skill totals across teachers", async () => {
    mocks.load.mockResolvedValue({ ...fixture,
      members: [
        { school_id: "school-a", user_id: "fixture-adult", role: "school_admin" },
        { school_id: "school-a", user_id: "fixture-teacher-b", role: "teacher" },
      ],
      classes: [...fixture.classes, { ...fixture.classes[0], id: "class-b", teacher_user_id: "fixture-teacher-b", name: "Fixture Class B" }],
      students: [...fixture.students, { ...fixture.students[0], id: "reader-b", display_name: "Reader B" }],
      enrollments: [...fixture.enrollments, { class_id: "class-b", school_id: "school-a", student_id: "reader-b" }],
      readings: [
        { id: "reading-a", class_id: "class-a", student_id: "reader-a", completed: true, minutes: 5, read_at: "2026-10-02", story_title: "Fixture story", source: "teacher_recorded" },
        { id: "reading-b", class_id: "class-b", student_id: "reader-b", completed: true, minutes: 10, read_at: "2026-10-02", story_title: "Fixture story", source: "teacher_recorded" },
        // Recorded by the app for a linked profile: shown on its own line, never added to teacher totals.
        { id: "reading-app", class_id: "class-a", student_id: "reader-a", completed: true, minutes: 7, words_read: 420, read_at: "2026-10-03", story_title: "Fixture app story", source: "app" },
      ],
      assessments: [
        { id: "assessment-a", class_id: "class-a", student_id: "reader-a", assessed_on: "2026-10-01", recorded_at: "2026-10-01", reading_grade: null, school_grade: null, source: "teacher_recorded" },
        { id: "assessment-b", class_id: "class-b", student_id: "reader-b", assessed_on: "2026-10-01", recorded_at: "2026-10-01", reading_grade: null, school_grade: null, source: "teacher_recorded" },
        { id: "assessment-app", class_id: "class-a", student_id: "reader-a", assessed_on: "2026-10-03", recorded_at: "2026-10-03", reading_grade: null, school_grade: null, source: "app" },
      ],
      scores: [
        { assessment_id: "assessment-a", skill: "context", correct: 1, total: 1 },
        { assessment_id: "assessment-b", skill: "context", correct: 0, total: 9 },
        { assessment_id: "assessment-app", skill: "context", correct: 3, total: 3 },
      ],
      appLinks: [{ child_profile_id: "profile-a", school_id: "school-a", student_id: "reader-a", linked_at: "2026-10-02T09:00:00Z" }],
    });
    show();
    await screen.findByRole("button", { name: "Reader A" });
    const totals = () => within(screen.getByRole("heading", { name: "Across classes" }).closest("section")!);
    expect(totals().getByText("2", { selector: "strong" })).toBeInTheDocument();
    expect(totals().getByText("15", { selector: "strong" })).toBeInTheDocument();
    expect(totals().getByRole("row", { name: "context 1 / 10 10%" })).toBeInTheDocument();
    expect(totals().getByText("7", { selector: "strong" })).toBeInTheDocument();
    expect(within(totals().getByRole("table", { name: /all in-app quiz questions/ })).getByRole("row", { name: "context 3 / 3 100%" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reader A" }));
    const detail = within(screen.getByRole("region", { name: "Student report" }));
    expect(detail.getByText(/Teacher recorded: 1 story completed · 5/)).toBeInTheDocument();
    expect(detail.getByText(/From the app: 1 story completed · 7 .* 420 words read/)).toBeInTheDocument();
    expect(detail.getByText(/Fixture app story: 7 min/)).toHaveTextContent("From the app");
    expect(detail.getByText(/Fixture story: 5 min/)).toHaveTextContent("Teacher recorded");
    fireEvent.change(screen.getByLabelText("Teacher", { selector: "nav select" }), { target: { value: "fixture-teacher-b" } });
    expect(screen.queryByRole("button", { name: "Reader A" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reader B" })).toBeInTheDocument();
    expect(totals().getByText("1", { selector: "strong" })).toBeInTheDocument();
    expect(totals().getByText("10", { selector: "strong" })).toBeInTheDocument();
    expect(totals().getByRole("row", { name: "context 0 / 9 0%" })).toBeInTheDocument();
    expect(screen.getByText("Assign an existing teacher account")).toBeInTheDocument();
  });
  // Review of #198 (5 Dec 2026): the panel says, word for word, the agreed account of where a linked
  // or school reader's text goes, as bullets for 320 px. Nothing may say "only to AI services that
  // do not train on or keep it" (OpenAI keeps API data 30 days; ElevenLabs hears voice mode).
  // Read-aloud (her pick 5 Dec 2026): the school lane's voice route is Workers AI, and the page says so.
  it("says where linked and school story text goes, word for word, and links the full list", async () => {
    show();
    await screen.findByRole("button", { name: "Reader A" });
    const list = screen.getByTestId("school-ai-text");
    const said = [...list.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim()).join(" ");
    expect(said).toBe(SCHOOL_AI_TEXT);
    expect(within(list).getByRole("link", { name: "Subprocessors page" }).getAttribute("href")).toBe("/subprocessors");
    expect(document.body.textContent).not.toMatch(/do not\s+train on or keep it/);
    expect(TEXT_CHAIN).toEqual(["workers-ai", "openai"]);
    expect(VOICE_ROUTE.school).toBe("workers-ai");
    // The page says the helper is off, so the switch must be off.
    expect(VOICE_HELPER_AVAILABLE).toBe(false);
    expect(said).not.toMatch(/ElevenLabs receives the finished story/);
  });
  // One app for schools is built but switched off (src/config/schoolsOneApp.ts): the page says
  // nothing about it until the build value is "on".
  it("says nothing about one app for schools while the switch is off", async () => {
    show();
    await screen.findByRole("button", { name: "Reader A" });
    expect(screen.queryByTestId("schools-one-app")).toBeNull();
    expect(document.body.textContent).not.toMatch(/same Time-2-Read app/);
  });
  it("says it, as the first line of the school list, when the switch is on", async () => {
    vi.stubEnv("VITE_SCHOOLS_ONE_APP", "on");
    try {
      show();
      await screen.findByRole("button", { name: "Reader A" });
      const list = screen.getByTestId("school-ai-text");
      const said = list.querySelector("li")!.textContent!.replace(/\s+/g, " ").trim();
      expect(said).toBe(
        "School and linked accounts use the same Time-2-Read app that families use, with the same reading levels and quizzes. Their privacy rules are stricter, and story pictures are turned off.",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
