// One app for schools: an invented school account walks the family app's server calls, each function
// run as deployed (./harness.ts). The question a district asks of the network log: does any one
// request leave for a company the school agreement does not allow?
// All names here are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type AiMode, type Outbound, type Route, type Run } from "./harness";

const PUPIL = "TestPupilMarigold";
const STORY = `${PUPIL} found a small brass key under the library stairs and wondered which door it would open.`;
const TOKEN = tokenFor("authenticated", "test-school-account");

/** The only hosts a school account's story may reach: our database, Workers AI, and the paid OpenAI API. */
const SCHOOL_HOSTS = ["project.supabase.test", "api.cloudflare.com", "api.openai.com"];

const APP_CALLS: Array<{ fn: string; body: Record<string, unknown> }> = [
  {
    fn: "generate-adaptive-story",
    body: {
      bundle: {
        sessionId: "test-session",
        storyContent: `Write page 1. Character Info: ${JSON.stringify({ name: PUPIL, age: 8, gender: "girl" })}\nSpecial request: a story about a brass key.`,
        avatarData: {},
        systemSettings: { gradeLevel: 2, complianceTarget: 90 },
      },
      config: { sessionType: "premium", pageNumber: 1, sessionId: "test-session" },
    },
  },
  { fn: "generate-quiz", body: { storyText: STORY, grade: 2, childName: PUPIL } },
  { fn: "correct-spelling", body: { text: `${PUPIL} and the brss key`, gradeLevel: "2" } },
  { fn: "translate-universal", body: { text: "key", targetLanguage: "es", mode: "from-english", context: STORY } },
  { fn: "word-dictionary", body: { word: "brass", userLevel: "easy", userLanguage: "en" } },
  { fn: "elevenlabs-tts-smart", body: { text: STORY, voice_id: "XB0fDUnXU5powFXDhCwa", model_id: "eleven_flash_v2_5", context: "learning" } },
  { fn: "elevenlabs-tts", body: { text: STORY, voice: "XB0fDUnXU5powFXDhCwa", model: "eleven_turbo_v2_5", language: "en" } },
  { fn: "runware-generate-image", body: { pageText: STORY, sessionId: "test-session", pageNumber: 1, userInfo: { name: PUPIL, age: 8 } } },
];

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
/** The sign-in check and a picture service that would answer, so a call that got through would show. */
const route: Route = (url) => {
  if (url.includes("/auth/v1/user")) return json({ id: "test-school-account", aud: "authenticated" });
  if (new URL(url).hostname === "api.runware.ai") return json({ data: [{ taskType: "imageInference", imageURL: "https://im.runware.test/p.webp" }] });
  // The scene writer, for the picture tests: they run "routed", so a picture can get all the way out.
  if (new URL(url).hostname === "api.cloudflare.com") return json({ choices: [{ message: { content: "The child builds a tower of blocks in a bright room" }, finish_reason: "stop" }] });
  return undefined;
};

const call = (fn: string, body: unknown, mode: AiMode): Promise<Run> =>
  runFunction(
    fn,
    new Request(`https://project.supabase.test/functions/v1/${fn}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify(body),
    }),
    mode,
    route,
  );

/** Voice calls need audio bytes back; everything else gets a model that echoes. */
const answering = (fn: string): AiMode => (fn.startsWith("elevenlabs-") ? "audio" : "echo");
const hosts = (run: Run) => [...new Set(run.outbound.map((o) => new URL(o.url).hostname))];
const strangers = (run: Run) => hosts(run).filter((h) => !SCHOOL_HOSTS.includes(h));
const keptByOpenAi = (o: Outbound) => new URL(o.url).hostname === "api.openai.com" && JSON.parse(o.body).store !== false;

const account = (lane: string | Error) => {
  const s = edgeState();
  // Every key is set and pictures are switched on: only the lane stands between a child and them.
  s.env = { ...ENV, ELEVENLABS_API_KEY: "el-test" };
  s.userIdFor = (t) => (t === TOKEN ? "test-school-account" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: lane };
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe.each([
  ["a school account", "school" as string | Error],
  ["a school account whose lane cannot be read", new Error("database unavailable")],
])("%s uses the family app and stays in the school lane", (_who, lane) => {
  beforeEach(() => account(lane));

  it.each(APP_CALLS)("$fn: answers, and no request leaves for any other company", async ({ fn, body }) => {
    const run = await call(fn, body, answering(fn));
    expect(run.response.status, run.text.slice(0, 300)).toBe(200);
    expect(strangers(run)).toEqual([]);
    expect(run.outbound.filter(keptByOpenAi)).toEqual([]);
  }, 30000);

  it.each(APP_CALLS)("$fn: with Workers AI down, still no other company", async ({ fn, body }) => {
    const run = await call(fn, body, "workers-ai-down");
    expect(strangers(run)).toEqual([]);
    expect(run.outbound.filter(keptByOpenAi)).toEqual([]);
  }, 30000);

  it("is read aloud by Cora on Workers AI, not dropped to the browser voice", async () => {
    const run = await call("elevenlabs-tts-smart", APP_CALLS[5].body, "audio");
    expect(hosts(run)).toContain("api.cloudflare.com");
    expect(strangers(run)).toEqual([]);
    expect(run.text.slice(0, 300)).not.toContain("useFallback");
  });

  it("gets no picture: the picture service is never asked, and the answer says why", async () => {
    const run = await call("runware-generate-image", APP_CALLS[APP_CALLS.length - 1].body, "routed");
    expect(run.outbound.filter((o) => new URL(o.url).hostname === "api.runware.ai")).toEqual([]);
    expect(JSON.parse(run.text)).toMatchObject({ success: false, skipped: "school-privacy" });
  });

  it("cannot start the talking helper: refused before anything is sent anywhere", async () => {
    const run = await call("elevenlabs-agent-signed-url", {}, "audio");
    expect(run.response.status).toBe(403);
    expect(JSON.parse(run.text)).toMatchObject({ code: "VOICE_HELPER_OFF" });
    expect(run.outbound).toEqual([]);
  });
});

describe("the walk can see a request that should not be there", () => {
  beforeEach(() => account("family"));

  it("the same account as a family one reaches the picture service", async () => {
    const run = await call("runware-generate-image", APP_CALLS[APP_CALLS.length - 1].body, "routed");
    expect(strangers(run), run.text.slice(0, 300)).toContain("api.runware.ai");
  });

  // Read-aloud is one voice for every account, so it can no longer tell the two lanes apart.
  it.each(APP_CALLS.slice(5, 7))("$fn: the family account is read to by Cora too, and ElevenLabs is never asked", async ({ fn, body }) => {
    const run = await call(fn, body, "audio");
    expect(run.response.status, run.text.slice(0, 300)).toBe(200);
    expect(hosts(run)).toContain("api.cloudflare.com");
    expect(hosts(run)).not.toContain("api.elevenlabs.io");
  });
});
