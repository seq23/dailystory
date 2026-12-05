// One app for every account (her ruling 5 Dec 2026: "why are those people getting a different
// app?!"). Each function a reader uses, run as deployed (supabase/functions/<fn>/index.ts through
// ./harness.ts), once for an account the database calls a school account and once for a family
// account. The two runs must reach the same services with the same requests:
//  - pictures: the scene step, then Runware draws it (no "pictures are off" answer);
//  - read-aloud: ElevenLabs, with the story text as sent;
//  - the voice helper: an ElevenLabs signed URL;
//  - story text and quizzes: Workers AI direct, the reader's name swapped for a stand-in.
// No function reads public.institution_ai_lane to decide a route.
// Text-route door and policy: src/test/guards/one-app-every-account.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Run } from "./harness";

const CHILD = "Zephyrine";
const USER_TOKEN = tokenFor("authenticated", "user-1");
const STORY = `${CHILD} looked up at the night sky. A tiny silver rocket was blinking on the roof of the school.`;
const FAKE_IMAGE = "https://im.runware.ai/image/ws/test/one.jpg";

let laneReads = 0;
function setAccount(kind: "school" | "family") {
  const s = edgeState();
  s.env = { ...ENV, ELEVENLABS_API_KEY: "el-test", ELEVENLABS_AGENT_ID: "agent-test" };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  // The database's answer for this account, and a count of every read of it.
  const rpc: Record<string, unknown> = { paid_call_hit: null, institution_ai_lane: kind };
  s.rpc = new Proxy(rpc, {
    get(target, name) {
      if (name === "institution_ai_lane") laneReads++;
      return target[name as string];
    },
  });
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
}
beforeEach(() => { laneReads = 0; });
afterEach(() => vi.unstubAllGlobals());

const post = (fn: string, body: unknown) =>
  new Request(`https://project.supabase.test/functions/v1/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${USER_TOKEN}` },
    body: JSON.stringify(body),
  });

// Answers for the services the harness does not answer itself.
const vendors = (url: string) => {
  if (/^https:\/\/api\.runware\.ai\//.test(url)) {
    return new Response(JSON.stringify({ data: [{ taskType: "imageInference", imageURL: FAKE_IMAGE }] }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (/^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\//.test(url)) {
    return new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
  }
  if (/^https:\/\/api\.elevenlabs\.io\/v1\/convai\/conversation\/get_signed_url/.test(url)) {
    return new Response(JSON.stringify({ signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?token=test" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return undefined;
};

/** Every request that left for a vendor (our own database calls are left out); a fresh task id per call is not a difference. */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const vendorCalls = (run: Run) =>
  run.outbound.filter((o) => !o.url.startsWith(ENV.SUPABASE_URL)).map((o) => ({ url: o.url, body: o.body.replace(UUID, "<uuid>") }));

const CALLS = [
  { fn: "runware-generate-image", body: { pageText: `${CHILD} found a glowing dragon egg.`, pageNumber: 1, sessionId: "s1", userInfo: { name: CHILD, age: 7 } } },
  { fn: "elevenlabs-tts", body: { text: STORY, voice: "XB0fDUnXU5powFXDhCwa", model: "eleven_turbo_v2_5", language: "en" } },
  { fn: "elevenlabs-tts-smart", body: { text: STORY, voice_id: "XB0fDUnXU5powFXDhCwa", model_id: "eleven_flash_v2_5", context: "learning" } },
  { fn: "elevenlabs-agent-signed-url", body: {} },
  { fn: "generate-quiz", body: { storyText: STORY, grade: 1, childName: CHILD } },
] as const;

async function runAs(kind: "school" | "family", fn: string, body: unknown): Promise<Run> {
  setAccount(kind);
  return runFunction(fn, post(fn, body), "echo", vendors);
}

describe.each(CALLS)("$fn: a school account gets what a family account gets", ({ fn, body }) => {
  it("the same services, the same requests, the same answer, and no lane lookup", async () => {
    const family = await runAs("family", fn, body);
    const school = await runAs("school", fn, body);
    expect(vendorCalls(school).length, `${fn} reached no service: ${school.text.slice(0, 200)}`).toBeGreaterThan(0);
    expect(vendorCalls(school)).toEqual(vendorCalls(family));
    expect(school.response.status).toBe(family.response.status);
    expect(school.text.replace(UUID, "<uuid>")).toBe(family.text.replace(UUID, "<uuid>"));
    expect(laneReads).toBe(0);
  }, 30000);
});

describe("what a school account actually gets", () => {
  it("pictures: Runware draws the page and the picture comes back", async () => {
    const r = await runAs("school", CALLS[0].fn, CALLS[0].body);
    expect(r.outbound.some((o) => o.url.startsWith("https://api.runware.ai/"))).toBe(true);
    const j = JSON.parse(r.text);
    expect(j.success).toBe(true);
    expect(j.imageURL).toBe(FAKE_IMAGE);
    expect(r.text).not.toMatch(/school-privacy|Pictures are off/);
    // Runware never gets the name; the scene step gets a stand-in.
    expect(r.outbound.filter((o) => new RegExp(CHILD).test(o.body)).map((o) => o.url)).toEqual([]);
  }, 30000);

  it.each([CALLS[1], CALLS[2]])("read-aloud ($fn): ElevenLabs reads the story text, and nothing else is called", async ({ fn, body }) => {
    const r = await runAs("school", fn, body);
    const calls = vendorCalls(r);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toMatch(/^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\//);
    expect(JSON.parse(calls[0].body).text).toBe(STORY);
    expect(r.outbound.some((o) => /api\.cloudflare\.com/.test(o.url))).toBe(false);
  }, 30000);

  it("voice helper: an ElevenLabs signed URL is handed back", async () => {
    const r = await runAs("school", CALLS[3].fn, CALLS[3].body);
    expect(r.response.status).toBe(200);
    expect(r.text).toContain("wss://api.elevenlabs.io/");
  }, 30000);
});
