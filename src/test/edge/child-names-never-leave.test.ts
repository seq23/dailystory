// R-KID-01 on the real path (22 Nov 2026): each AI function, run as deployed
// (supabase/functions/<fn>/index.ts through ./harness.ts).
//  - Every call that carries a child's writing, a story or a child's name (story pages,
//    quizzes, spelling, translation, definitions) reaches Workers AI called directly first,
//    and only when it fails the paid OpenAI API called directly with store:false (her ruling,
//    5 Dec 2026). Never OpenRouter, never an unknown host, even with its key set.
//  - Both down or their secrets missing: each function's own child-safe answer (Backup Mode).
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
const OA_DIRECT = "https://api.openai.com/v1/chat/completions";
/** Why this model call is not a safe route for a child's text (null = safe): Workers AI direct, or OpenAI direct with store:false. */
function unsafeRoute(o: Outbound): string | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = {};
  try { body = JSON.parse(o.body); } catch { return `unreadable body to ${o.url}`; }
  if (/:free$/.test(String(body.model ?? ""))) return `free model ${body.model}`;
  if (CF_DIRECT.test(o.url)) return null;
  if (o.url === OA_DIRECT) return body.store === false ? null : "OpenAI without store:false";
  return `not Workers AI or OpenAI direct: ${o.url}`;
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

describe.each(["echo", "workers-ai-down", "fail"] as AiMode[])("a call that may carry a child's name takes only safe routes (models %s)", (mode) => {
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

  it("with Workers AI's secrets missing, OpenAI answers; with OpenAI's missing too and only the OpenRouter key set, no model is called: the text comes back unchanged, unsure", async () => {
    edgeState().env = { ...ENV, CLOUDFLARE_WORKERS_AI_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" };
    const oa = await runFunction("correct-spelling", post("correct-spelling", NAME_CALLS[1].body), "echo");
    expect(modelCalls(oa).map((o) => o.url)).toEqual([OA_DIRECT]);
    edgeState().env = { ...ENV, CLOUDFLARE_WORKERS_AI_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "", OPENAI_API_KEY: "" };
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
const OTHER_AI = /openrouter\.ai|ai\.gateway\.lovable\.dev|generativelanguage\.googleapis/;
/** The hosts in order, one letter each: W = Workers AI direct, O = OpenAI direct. */
const routeOrder = (run: Run) => modelCalls(run).map((o) => (CF_DIRECT.test(o.url) ? "W" : o.url === OA_DIRECT ? "O" : "?")).join("");

describe.each(["echo", "workers-ai-down", "fail"] as AiMode[])("children's text reaches Workers AI direct, then OpenAI direct only when it fails, and nothing else (models %s)", (mode) => {
  it.each(CHILD_TEXT_CALLS.map((c, i) => [`${c.fn} #${i}`, c] as const))("%s, with every old key still set", async (_l, c) => {
    const run = await runFunction(c.fn, post(c.fn, c.body), mode);
    const calls = modelCalls(run);
    expect(calls.length, `${c.fn} reached no model: ${run.text.slice(0, 200)}`).toBeGreaterThan(0);
    expect(run.outbound.filter((o) => OTHER_AI.test(o.url)).map((o) => o.url)).toEqual([]);
    expect(calls.map(unsafeRoute).filter(Boolean)).toEqual([]);
    // Workers AI answering: Workers AI only. Workers AI down: Workers AI first, then OpenAI (one try per call).
    // (An echo is not a usable story or quiz, so there OpenAI is asked next too.)
    if (mode === "echo") expect(routeOrder(run)).toMatch(/^W(W|OW)*O?$/);
    else expect(routeOrder(run)).toMatch(/^(W+O)+$/);
    // An outage ends in each function's own answer, never a crash: a JSON body with no stack trace.
    // Quiz, definitions and spelling answer 200 with their backup (story-text quiz, free dictionary
    // or built-in entry, the text unchanged); a story or translation refuses and the app shows
    // Backup Mode or keeps the original words.
    expect(() => JSON.parse(run.text), run.text.slice(0, 200)).not.toThrow();
    expect(run.text).not.toMatch(/\bat \S+ \(.*:\d+:\d+\)/);
    if (mode !== "echo" && ["generate-quiz", "word-dictionary", "correct-spelling"].includes(c.fn)) expect(run.response.status).toBe(200);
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

describe("costs are logged as the route that wrote the answer", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const costRows = () => (edgeState().inserts ?? []).filter((i) => i.table === "cost_tracking").map((i) => i.row as any);
  it.each([
    ["Workers AI answering", "echo", "workers-ai", "@cf/google/gemma-4-26b-a4b-it"],
    ["Workers AI down, OpenAI answering", "workers-ai-down", "openai", "gpt-6-luna"],
  ] as const)("%s: spelling, translation and definitions log that route and model", async (_l, mode, provider, model) => {
    for (const c of [NAME_CALLS[1], NAME_CALLS[2], NAME_CALLS[4]]) {
      await runFunction(c.fn, post(c.fn, c.body), mode as AiMode);
      const rows = costRows().flat();
      expect(rows.length, `${c.fn} logged no cost`).toBeGreaterThan(0);
      for (const row of rows) expect({ fn: c.fn, provider: row.provider, model: row.model_used }).toEqual({ fn: c.fn, provider, model });
    }
  }, 30000);
});
