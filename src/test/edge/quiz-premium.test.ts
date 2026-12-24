// Quizzes are part of Premium (owner, 24 Dec 2026). The server decides from the signed-in
// account: a free account or a guest is refused before the story reaches any model, and a
// plan that cannot be read is neither a yes nor a confirmed no.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, isAiUrl, runFunction, tokenFor, type Run } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

const TOKEN = tokenFor("authenticated", "user-1");
const STORY = "Mina found a small red kite under the old oak tree. She carried it up the hill and the wind lifted it over the pond.";
const PAID = [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }];

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
  s.tables = { subscribers: [] };
  s.tableErrors = {};
});
afterEach(() => vi.unstubAllGlobals());

const ask = (headers: Record<string, string> = { Authorization: `Bearer ${TOKEN}` }, extra: Record<string, unknown> = {}) =>
  runFunction(
    "generate-quiz",
    new Request("https://project.supabase.test/functions/v1/generate-quiz", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ storyText: STORY, grade: 2, ...extra }),
    }),
    "workers-ai-down",
  );
const answer = (r: Run) => JSON.parse(r.text);
const modelCalls = (r: Run) => r.outbound.filter((o) => isAiUrl(o.url));
const refused = (r: Run, status: number, code: string) => {
  expect(r.response.status, r.text).toBe(status);
  expect(answer(r).code).toBe(code);
  expect(answer(r).questions).toBeUndefined();
  expect(modelCalls(r)).toEqual([]);
};
const given = (r: Run) => {
  expect(r.response.status, r.text).toBe(200);
  expect(answer(r).questions.length).toBeGreaterThan(0);
};

describe("generate-quiz gives quizzes to Premium accounts only", () => {
  it("a free account is refused and no model sees the story, whatever the browser says about the plan", async () => {
    refused(await ask(undefined, { isPremium: true, plan: "premium", tier: "premium" }), 402, "QUIZ_NOT_IN_PLAN");
  });

  it("a plan that has ended is free", async () => {
    edgeState().tables.subscribers = [{ subscribed: true, subscription_end: "2000-01-01T00:00:00Z" }];
    refused(await ask(), 402, "QUIZ_NOT_IN_PLAN");
  });

  it("a guest is refused", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    refused(await ask({ Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, "x-t2r-guest": pass }), 402, "QUIZ_NOT_IN_PLAN");
  });

  it("a plan that cannot be read is not a yes", async () => {
    edgeState().tableErrors = { subscribers: "database unavailable" };
    refused(await ask(), 503, "PLAN_UNKNOWN");
  });

  it("a school status that cannot be read is not a confirmed no", async () => {
    edgeState().rpc.institution_ai_lane = new Error("lane unavailable");
    refused(await ask(), 503, "PLAN_UNKNOWN");
  });

  it("a paid account gets a quiz", async () => {
    edgeState().tables.subscribers = PAID;
    given(await ask());
  });

  it("a school account gets a quiz", async () => {
    edgeState().rpc.institution_ai_lane = "school";
    given(await ask());
  });

  it("a site admin gets a quiz", async () => {
    edgeState().env.ADMIN_USER_IDS = "user-1";
    given(await ask());
  });
});

describe("the reading app takes the server's no", () => {
  const load = async (status: number, body: unknown) => {
    const { loadStoryQuiz } = await import("@/lib/quiz");
    return loadStoryQuiz({ storyText: STORY, userInfo: { age: 7 } }, async () => ({
      data: null,
      error: { context: new Response(JSON.stringify(body), { status }) },
    }));
  };

  it("makes no quiz on the device for an account without quizzes", async () => {
    expect(await load(402, { code: "QUIZ_NOT_IN_PLAN" })).toEqual({ questions: [], source: "fallback", refused: "plan" });
  });

  it("makes no quiz on the device when the plan could not be read", async () => {
    expect(await load(503, { code: "PLAN_UNKNOWN" })).toEqual({ questions: [], source: "fallback", refused: "unknown" });
  });

  it("still writes one from the story when the function itself is down", async () => {
    const quiz = await load(503, { code: "OTHER" });
    expect(quiz.refused).toBeUndefined();
    expect(quiz.questions.length).toBeGreaterThan(0);
  });
});
