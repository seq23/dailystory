// What a paid call does when the usage counter is down, run through the real functions
// (./harness.ts), and how a free account's stories are counted. All names here are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route } from "./harness";
import { FREE_ACCOUNT_CALLS_PER_DAY, FREE_STORY_TRIES } from "../../../supabase/functions/_shared/freeStoryRules";

// Loaded by name, as the harness loads functions: the module is Deno code, outside the app's typecheck.
const checkFreeStoryAllowance = async (req: Request, body: unknown) => {
  const name = "freeStoryAllowance";
  const mod = await import(/* @vite-ignore */ `../../../supabase/functions/_shared/${name}.ts`);
  return mod.checkFreeStoryAllowance(req, body);
};

const USER_TOKEN = tokenFor("authenticated", "user-1");
const PAID = [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }];
const DOWN = new Error("connection refused");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** What the counter was asked, and the buckets it says are full. */
let asked: Array<{ bucket: string; max: number }> = [];
let full: string[] = [];
const counter = (args: unknown) => {
  const a = args as { p_buckets: string[]; p_limits: number[] };
  a.p_buckets.forEach((bucket, i) => asked.push({ bucket, max: a.p_limits[i] }));
  return a.p_buckets.find((b) => full.some((f) => b.startsWith(f))) ?? null;
};

beforeEach(() => {
  asked = [];
  full = [];
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: counter, institution_ai_lane: "family", free_story_page_take: true };
  s.tables = { subscribers: [] };
  s.tableErrors = {};
  s.appMetadata = {};
  s.updateUserError = undefined;
  vi.stubGlobal("Deno", { env: { get: (k: string) => s.env[k] } });
});
afterEach(() => vi.unstubAllGlobals());

const route: Route = (url, init) => {
  if (url.includes("/auth/v1/user")) {
    const token = String(new Headers(init?.headers).get("Authorization")).replace("Bearer ", "");
    return token === USER_TOKEN ? json({ id: "user-1", aud: "authenticated" }) : json({ message: "invalid" }, 401);
  }
  if (url.includes("/rest/v1/")) return json([]);
  return undefined;
};

const call = (name: string, body: unknown, token = USER_TOKEN) =>
  new Request(`https://project.supabase.test/functions/v1/${name}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

describe("the usage counter is down", () => {
  beforeEach(() => {
    edgeState().rpc = { paid_call_hit: DOWN, institution_ai_lane: "family" };
    edgeState().tables = { subscribers: PAID };
  });

  it.each([
    ["generate-quiz", { story: "The fox ran home.", language: "en" }],
    ["correct-spelling", { text: "the fox ran hom", language: "en" }],
    ["translate-universal", { text: "The fox ran home.", targetLanguage: "es" }],
    ["generate-adaptive-story",{ config: { sessionType: "premium", pageNumber: 1 } }],
  ])("%s is refused and nothing paid is called", async (name, body) => {
    const r = await runFunction(name, call(name, body), "echo", route);
    expect(r.response.status).toBe(503);
    expect(JSON.parse(r.text)).toMatchObject({ code: "RATE_CHECK_UNAVAILABLE" });
    expect(r.outbound.filter((o) => /openai|openrouter|elevenlabs|lovable|cloudflare\.com|x\.ai|groq|googleapis/.test(new URL(o.url).hostname))).toEqual([]);
  });

  it("the word dictionary answers without a paid model", async () => {
    const r = await runFunction("word-dictionary", call("word-dictionary", { word: "lantern" }), "echo", route);
    expect(r.outbound.filter((o) => /openai|openrouter|lovable|cloudflare\.com|x\.ai|groq/.test(new URL(o.url).hostname))).toEqual([]);
  });

  it("reading aloud still works for a child mid-story, on Cora and not ElevenLabs", async () => {
    edgeState().env.ELEVENLABS_API_KEY = "test-voice-key";
    const r = await runFunction("elevenlabs-tts-smart", call("elevenlabs-tts-smart", { text: "The fox ran home." }), "audio", route);
    expect(JSON.parse(r.text), r.text.slice(0, 200)).toMatchObject({ success: true });
    const hosts = r.outbound.map((o) => new URL(o.url).hostname);
    expect(hosts).toContain("api.cloudflare.com");
    expect(hosts.filter((h) => /elevenlabs/.test(h))).toEqual([]);
  });

  it("the voice helper's link is refused as switched off, with nothing called", async () => {
    const r = await runFunction("elevenlabs-agent-signed-url", call("elevenlabs-agent-signed-url", {}), "echo", route);
    expect(r.response.status).toBe(403);
    expect(JSON.parse(r.text)).toMatchObject({ code: "VOICE_HELPER_OFF" });
    expect(r.outbound).toEqual([]);
  });
});

const story = (sessionId?: string, config: Record<string, unknown> = {}) => ({ config: { sessionType: "premium", pageNumber: 1, sessionId, ...config } });
const check = async (body: unknown) => {
  full = full.filter((f) => f !== "freenew:");
  return checkFreeStoryAllowance(call("generate-adaptive-story", body), body);
};
const counted = () => (edgeState().appMetadata?.free_story_keys ?? []) as string[];

describe("a free account's stories", () => {
  it("an id of the server's own is counted; the app's id is kept only hashed", async () => {
    expect(await check(story("story-Zephyrine-1"))).toMatchObject({ allowed: true, used: 1 });
    expect(counted()).toHaveLength(1);
    expect(JSON.stringify(edgeState().appMetadata)).not.toContain("Zephyrine");
  });

  it("one story can be asked for again only so often; after that it counts as another", async () => {
    for (let i = 0; i < FREE_STORY_TRIES; i++) expect(await check(story("s1"))).toMatchObject({ allowed: true });
    expect(counted()).toHaveLength(1);
    expect(await check(story("s1"))).toMatchObject({ allowed: true, reason: "free", used: 2 });
    expect(counted()).toHaveLength(2);
  });

  it("stops at three, and a story counted before this change can still be asked for", async () => {
    edgeState().appMetadata = { free_story_keys: ["old-a", "old-b", "old-c"] };
    expect(await check(story("new-one"))).toMatchObject({ allowed: false, reason: "limit" });
    expect(await check(story("old-b"))).toMatchObject({ allowed: true, reason: "same-story" });
    expect(counted()).toEqual(["old-a", "old-b", "old-c"]);
  });

  it("a story that failed to write is asked for again and counted once", async () => {
    const down: Route = (url, init) => (/openai|openrouter|lovable|groq|googleapis|x\.ai|cloudflare\.com/.test(new URL(url).hostname) ? json({ error: "down" }, 500) : route(url, init));
    const body = { ...story("retry-me"), bundle: { storyContent: "a red kite", userInfo: { name: "Zephyrine", age: 6, grade: "1st" }, language: "en" } };
    for (let attempt = 0; attempt < 2; attempt++) {
      full = [];
      const r = await runFunction("generate-adaptive-story", call("generate-adaptive-story", body), "echo", down);
      expect(JSON.parse(r.text), r.text.slice(0, 200)).toMatchObject({ success: false, errorType: "ai_generation_failed" });
      expect(counted()).toHaveLength(1);
    }
  }, 60_000);

  it("a new story is added to the ones already counted, and none is dropped", async () => {
    edgeState().appMetadata = { free_story_keys: ["old-a", "old-b"] };
    expect(await check(story("third"))).toMatchObject({ allowed: true, used: 3 });
    expect(counted().slice(0, 2)).toEqual(["old-a", "old-b"]);
    expect(counted()).toHaveLength(3);
  });

  it("one new story at a time: the second of two sent together is asked to wait", async () => {
    full = ["freenew:"];
    const body = story("s2");
    expect(await checkFreeStoryAllowance(call("generate-adaptive-story", body), body)).toMatchObject({ allowed: false, reason: "busy" });
    expect(counted()).toHaveLength(0);
  });

  it.each([
    ["a new story", story("a")],
    ["a later page", story("a", { pageNumber: 7 })],
    ["a repair", { config: { sessionType: "repair", pageNumber: 1 } }],
    ["a continued story", { config: { existingStory: "Once.", pageNumber: 1 } }],
  ])("%s counts against the daily cap", async (_l, body) => {
    expect(await check(body)).toMatchObject({ allowed: true });
    expect(asked).toContainEqual({ bucket: "freecalls:user-1|86400", max: FREE_ACCOUNT_CALLS_PER_DAY });
    full = ["freecalls:"];
    expect(await check(body)).toMatchObject({ allowed: false, reason: "daily" });
  });

  it.each([
    ["the counter is down", () => { edgeState().rpc = { paid_call_hit: DOWN }; }],
    ["the story cannot be recorded", () => { edgeState().updateUserError = "auth admin down"; }],
  ])("is refused when %s, and a paying family is not", async (_l, breakIt) => {
    breakIt();
    expect(await check(story("s3"))).toMatchObject({ allowed: false, reason: "unavailable" });
    edgeState().tables = { subscribers: PAID };
    expect(await check(story("s3"))).toMatchObject({ allowed: true, reason: "paid" });
  });

  it("an account whose plan cannot be read is not turned away: it may be paying", async () => {
    edgeState().tableErrors = { subscribers: "timeout" };
    expect(await check(story("s4"))).toMatchObject({ allowed: true, reason: "unchecked" });
  });

  it.each([
    ["at the limit", () => { edgeState().appMetadata = { free_story_keys: ["a", "b", "c"] }; }, 402, "FREE_LIMIT_REACHED"],
    ["when the story cannot be recorded", () => { edgeState().updateUserError = "down"; }, 503, "RATE_CHECK_UNAVAILABLE"],
    ["over the daily cap", () => { full = ["freecalls:"]; }, 429, "RATE_LIMITED"],
  ])("the story function itself refuses a free account %s", async (_l, arrange, status, code) => {
    arrange();
    const r = await runFunction("generate-adaptive-story", call("generate-adaptive-story", story("s5")), "echo", route);
    expect(r.response.status).toBe(status);
    expect(JSON.parse(r.text).code).toBe(code);
  });
});
