// R-KID-01 on the real path (22 Nov 2026): each AI function, run as deployed
// (supabase/functions/<fn>/index.ts through ./harness.ts).
//  - Every call that carries a child's writing, a story or a child's name (story pages,
//    quizzes, spelling, translation, definitions) reaches one route: Workers AI called
//    directly (4 Dec 2026, the model plan). Never OpenAI, never OpenRouter, never an unknown
//    host, even with their keys set. Fixed by routing, not by masking (her ruling, 22 Nov 2026).
//  - Workers AI down or its secrets missing: each function's own child-safe answer, no other model.
//  - No function writes a child's name to its logs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { edgeState } from "./state";
import { ENV, isAiUrl, runFunction, tokenFor, type AiMode, type Outbound, type Run } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";

const CHILD = "Zephyrine";
const SIBLING = "Quillon";
const NAMES = [CHILD, SIBLING];
const USER_TOKEN = tokenFor("authenticated", "user-1");

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const post = (fn: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://project.supabase.test/functions/v1/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${USER_TOKEN}`, ...headers },
    body: JSON.stringify(body),
  });

const CF_DIRECT = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[^/]+\/ai\/v1\/chat\/completions$/;
/** Why this model call is not a safe route for a child's text (null = safe): only Workers AI direct is. */
function unsafeRoute(o: Outbound): string | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = {};
  try { body = JSON.parse(o.body); } catch { return `unreadable body to ${o.url}`; }
  if (/:free$/.test(String(body.model ?? ""))) return `free model ${body.model}`;
  return CF_DIRECT.test(o.url) ? null : `not Workers AI direct: ${o.url}`;
}
const modelCalls = (run: Run) => run.outbound.filter((o) => o.body.includes('"messages"') || isAiUrl(o.url));
const nameLogs = (run: Run) => run.logs.filter((l) => NAMES.some((n) => new RegExp(n, "i").test(l)));

const NAME_CALLS: Array<{ label: string; fn: string; body: Record<string, unknown> }> = [
  { label: "spelling (the name field)", fn: "correct-spelling", body: { text: CHILD, gradeLevel: "2", context: "user_form_input" } },
  { label: "spelling (a story idea)", fn: "correct-spelling", body: { text: `${CHILD} and her brothr ${SIBLING} went to the park`, gradeLevel: "2" } },
  { label: "translate to English", fn: "translate-universal", body: { text: `${CHILD} quiere un cuento sobre ${SIBLING} y un dragón`, targetLanguage: "en", mode: "to-english" } },
  { label: "translate a word with its sentence", fn: "translate-universal", body: { text: "dragon", targetLanguage: "es", mode: "from-english", context: `${CHILD} and ${SIBLING} saw a dragon` } },
  { label: "define a tapped name", fn: "word-dictionary", body: { word: SIBLING, userLevel: "easy", userLanguage: "en" } },
];

describe.each(["echo", "fail"] as AiMode[])("a call that may carry a child's name takes only safe routes (models %s)", (mode) => {
  it.each(NAME_CALLS.map((c) => [c.label, c] as const))("%s, signed in", async (_l, c) => {
    const run = await runFunction(c.fn, post(c.fn, c.body), mode);
    const calls = modelCalls(run);
    expect(calls.length, `${c.fn} reached no model: ${run.text.slice(0, 200)}`).toBeGreaterThan(0);
    expect(calls.map(unsafeRoute).filter(Boolean)).toEqual([]);
    expect(nameLogs(run)).toEqual([]);
    // Models answering: a real answer. Models down: each function's own refusal or fallback.
    if (mode === "echo") expect(run.response.status).toBe(200);
  }, 30000);

  it.each(NAME_CALLS.map((c) => [c.label, c] as const))("%s, as a guest", async (_l, c) => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    const run = await runFunction(c.fn, post(c.fn, c.body, { Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, "x-t2r-guest": pass }), mode);
    const calls = modelCalls(run);
    expect(calls.length, `${c.fn} reached no model: ${run.text.slice(0, 200)}`).toBeGreaterThan(0);
    expect(calls.map(unsafeRoute).filter(Boolean)).toEqual([]);
  }, 30000);
});

describe("the name is the child's own, and an outage ends unsure", () => {
  it("spelling keeps the real name (no stand-in), and with every model down returns the text unchanged at low confidence", async () => {
    const ok = await runFunction("correct-spelling", post("correct-spelling", NAME_CALLS[1].body), "echo");
    expect(JSON.parse(ok.text).correctedText).toContain(CHILD);
    const down = await runFunction("correct-spelling", post("correct-spelling", NAME_CALLS[1].body), "fail");
    expect(JSON.parse(down.text)).toMatchObject({ correctedText: NAME_CALLS[1].body.text, hadErrors: false, confidence: 0.1 });
  });

  it("with Workers AI's secrets missing and the OpenAI and OpenRouter keys set, no model is called: the text comes back unchanged, unsure", async () => {
    edgeState().env = { ...ENV, CLOUDFLARE_WORKERS_AI_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" };
    const run = await runFunction("correct-spelling", post("correct-spelling", NAME_CALLS[1].body), "echo");
    expect(modelCalls(run)).toEqual([]);
    expect(JSON.parse(run.text)).toMatchObject({ correctedText: NAME_CALLS[1].body.text, hadErrors: false, confidence: 0.1 });
  });
});

const STORY_CALL = {
  bundle: {
    sessionId: "s1",
    storyContent: `Write page 1. Character Info: ${JSON.stringify({ name: CHILD, age: 7, gender: "girl" })}\nSpecial request: a story where ${CHILD} finds a dragon egg.`,
    avatarData: {},
    systemSettings: { gradeLevel: 1, complianceTarget: 90 },
  },
  config: { sessionType: "premium", pageNumber: 1, sessionId: "s1" },
};
const CHILD_TEXT_CALLS: Array<{ fn: string; body: unknown }> = [
  { fn: "generate-adaptive-story", body: STORY_CALL },
  { fn: "generate-quiz", body: { storyText: `${CHILD} and her brother ${SIBLING} found a shiny dragon egg under the old oak tree and carried it home.`, grade: 1, childName: CHILD } },
  ...NAME_CALLS.map((c) => ({ fn: c.fn, body: c.body })),
];
const OTHER_AI = /api\.openai\.com|openrouter\.ai|ai\.gateway\.lovable\.dev|generativelanguage\.googleapis/;

describe.each(["echo", "fail"] as AiMode[])("children's text reaches Workers AI direct and nothing else (models %s)", (mode) => {
  it.each(CHILD_TEXT_CALLS.map((c, i) => [`${c.fn} #${i}`, c] as const))("%s, with every old key still set", async (_l, c) => {
    const run = await runFunction(c.fn, post(c.fn, c.body), mode);
    const calls = modelCalls(run);
    expect(calls.length, `${c.fn} reached no model: ${run.text.slice(0, 200)}`).toBeGreaterThan(0);
    expect(run.outbound.filter((o) => OTHER_AI.test(o.url)).map((o) => o.url)).toEqual([]);
    expect(calls.every((o) => CF_DIRECT.test(o.url))).toBe(true);
    // An outage ends in each function's own answer, never a crash: a JSON body with no stack trace.
    // Quiz, definitions and spelling answer 200 with their backup (story-text quiz, free dictionary
    // or built-in entry, the text unchanged); a story or translation refuses and the app shows
    // Backup Mode or keeps the original words.
    expect(() => JSON.parse(run.text), run.text.slice(0, 200)).not.toThrow();
    expect(run.text).not.toMatch(/\bat \S+ \(.*:\d+:\d+\)/);
    if (mode === "fail" && ["generate-quiz", "word-dictionary", "correct-spelling"].includes(c.fn)) expect(run.response.status).toBe(200);
  }, 30000);
});

const LOG_CASES: Array<{ fn: string; body: unknown }> = [
  { fn: "generate-quiz", body: { storyText: `${CHILD} and her brother ${SIBLING} found a shiny dragon egg under the old oak tree and carried it home.`, grade: 1, childName: CHILD } },
  { fn: "runware-generate-image", body: { pageText: `${CHILD} hugged ${SIBLING} beside the glowing dragon egg.`, pageNumber: 1, sessionId: "s1", userInfo: { name: CHILD, age: 7 } } },
  {
    fn: "generate-adaptive-story",
    body: {
      bundle: {
        sessionId: "s1",
        storyContent: `Write page 1. Character Info: ${JSON.stringify({ name: CHILD, age: 7, gender: "girl" })}\nSpecial request: a story where ${CHILD} and her brother ${SIBLING} find a dragon egg.`,
        avatarData: {},
        systemSettings: { gradeLevel: 1, complianceTarget: 90 },
      },
      config: { sessionType: "premium", pageNumber: 1, sessionId: "s1" },
    },
  },
];

describe.each(["echo", "fail"] as AiMode[])("no child's name in the function logs (models %s)", (mode) => {
  it.each(LOG_CASES.map((c) => [c.fn, c] as const))("%s", async (_l, c) => {
    const run = await runFunction(c.fn, post(c.fn, c.body), mode);
    expect(modelCalls(run).length, `${c.fn} reached no model: ${run.text.slice(0, 200)}`).toBeGreaterThan(0);
    expect(nameLogs(run)).toEqual([]);
  }, 30000);
});
