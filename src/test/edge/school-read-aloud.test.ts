// Read-aloud on the real path: both voice functions, run as deployed
// (supabase/functions/<fn>/index.ts through ./harness.ts).
//  - Every account (her pick 5 Dec 2026, "Cora works", for schools; home accounts moved 23 Dec 2026)
//    is read by Workers AI, Deepgram Aura-2 English, voice Cora, called directly on
//    api.cloudflare.com. ElevenLabs is never called: not on a miss, not on a retry, not when Workers
//    AI fails or its key is missing, not when the browser asks for a Charlotte voice id or another
//    language, and audio it made earlier is never served.
// Route door: supabase/functions/_shared/readAloudVoice.ts.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, FAKE_MP3, runFunction, tokenFor, type AiMode, type Run } from "./harness";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const STORY = "Axel looked up at the night sky. A tiny silver rocket was blinking on the roof of the school.";
const CORA_URL = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/cf-account\/ai\/run\/@cf\/deepgram\/aura-2-en$/;
const elevenLabs = (run: Run) => run.outbound.filter((o) => /elevenlabs/i.test(o.url));
const workersAi = (run: Run) => run.outbound.filter((o) => CORA_URL.test(o.url));
const voiceHosts = (run: Run) => run.outbound.filter((o) => !o.url.startsWith(ENV.SUPABASE_URL)).map((o) => o.url);
const elevenAudio = (url: string) =>
  /api\.elevenlabs\.io\/v1\/text-to-speech\//.test(url)
    ? new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), { status: 200, headers: { "Content-Type": "audio/mpeg" } })
    : undefined;

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV, ELEVENLABS_API_KEY: "el-test" };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "school" };
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
  s.storage = {};
});
afterEach(() => vi.unstubAllGlobals());

const post = (fn: string, body: unknown) =>
  new Request(`https://project.supabase.test/functions/v1/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${USER_TOKEN}` },
    body: JSON.stringify(body),
  });

// Each function with the body the app sends: narration asks for Charlotte by id, as the app does.
const CALLS = [
  { fn: "elevenlabs-tts-smart", body: { text: STORY, voice_id: "XB0fDUnXU5powFXDhCwa", model_id: "eleven_flash_v2_5", context: "learning" }, audioOf: (j: Record<string, unknown>) => j.audio_base64 },
  { fn: "elevenlabs-tts", body: { text: STORY, voice: "XB0fDUnXU5powFXDhCwa", model: "eleven_turbo_v2_5", language: "en" }, audioOf: (j: Record<string, unknown>) => j.audio },
] as const;

const run = (fn: string, body: unknown, mode: AiMode) => runFunction(fn, post(fn, body), mode, elevenAudio);

describe.each(["school", "family"])("a %s account", (lane) => {
beforeEach(() => {
  edgeState().rpc = { paid_call_hit: null, institution_ai_lane: lane };
});

describe.each(CALLS)("$fn", ({ fn, body, audioOf }) => {
  it("Cora on Workers AI reads it, called directly, and ElevenLabs is never called", async () => {
    const r = await run(fn, body, "audio");
    expect(elevenLabs(r)).toEqual([]);
    expect(workersAi(r)).toHaveLength(1);
    const sent = JSON.parse(workersAi(r)[0].body);
    expect(sent).toEqual({ text: STORY, speaker: "cora", encoding: "mp3" });
    expect(voiceHosts(r).every((u) => CORA_URL.test(u))).toBe(true);
    const j = JSON.parse(r.text);
    expect(Buffer.from(String(audioOf(j)), "base64")).toEqual(Buffer.from(FAKE_MP3));
  });

  it("Workers AI down: no ElevenLabs, and the app's browser-voice fallback answers", async () => {
    const r = await run(fn, body, "fail");
    expect(workersAi(r).length).toBeGreaterThan(0);
    expect(elevenLabs(r)).toEqual([]);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeUndefined();
    if (fn === "elevenlabs-tts-smart") expect(JSON.parse(r.text)).toMatchObject({ success: false, useFallback: true });
    else expect(r.response.status).toBe(500);
  });

  it("a retry after a failure is the same route, never ElevenLabs", async () => {
    await run(fn, body, "fail");
    const retry = await run(fn, { ...body, context: "conversation" }, "fail");
    expect(elevenLabs(retry)).toEqual([]);
    expect(workersAi(retry).length).toBeGreaterThan(0);
  });

  it("Workers AI secrets missing: no request to any voice service, the fallback answers", async () => {
    const s = edgeState();
    delete s.env.CLOUDFLARE_WORKERS_AI_TOKEN;
    const r = await run(fn, body, "audio");
    expect(voiceHosts(r)).toEqual([]);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeUndefined();
  });

  it("the ElevenLabs key missing does not stop the reader hearing Cora", async () => {
    delete edgeState().env.ELEVENLABS_API_KEY;
    const r = await run(fn, body, "audio");
    expect(workersAi(r)).toHaveLength(1);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeTruthy();
  });

  it("an account the database cannot confirm is read the same way", async () => {
    edgeState().rpc = { paid_call_hit: null };
    // The lane RPC answering nothing is not "family": privacyLane.ts fails closed.
    const r = await run(fn, body, "audio");
    expect(elevenLabs(r)).toEqual([]);
    expect(workersAi(r)).toHaveLength(1);
  });

  it("the child's first name is spoken as written", async () => {
    const r = await run(fn, { ...body, text: "Goodnight, Axel.", userInfo: { firstName: "Axel" } }, "audio");
    expect(JSON.parse(workersAi(r)[0].body).text).toBe("Goodnight, Axel.");
    expect(elevenLabs(r)).toEqual([]);
  });

  it.each(["es", "ur", "ar", "zh"])("a browser asking for language %s is still read by Cora only", async (language) => {
    const r = await run(fn, { ...body, language }, "audio");
    expect(elevenLabs(r)).toEqual([]);
    expect(workersAi(r)).toHaveLength(1);
  });

  it("a page longer than one Cora request goes to Cora in pieces, losing no words", async () => {
    const long = Array.from({ length: 150 }, (_, i) => `Axel counted star ${i}.`).join(" "); // over 1,900, under 4,000
    expect(long.length).toBeGreaterThan(1900);
    expect(long.length).toBeLessThan(4000);
    const r = await run(fn, { ...body, text: long }, "audio");
    expect(elevenLabs(r)).toEqual([]);
    const pieces = workersAi(r).map((o) => JSON.parse(o.body).text as string);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= 1900)).toBe(true);
    expect(pieces.join(" ")).toBe(long);
  });
});

// The keys elevenlabs-tts-smart builds: sha256 of `text|voice|model`, in the account's own folder.
// Files under audio/ were shared by everyone before saved audio belonged to an account.
const hashOf = (voice: string, model: string) => createHash("sha256").update(`${STORY}|${voice}|${model}`).digest("hex");
const cacheKey = (voice: string, model: string) => `tts-cache/users/user-1/${hashOf(voice, model)}.mp3`;
const sharedKey = (voice: string, model: string) => `tts-cache/audio/${hashOf(voice, model)}.mp3`;

describe("stored audio", () => {
  const OLD = new Uint8Array([0x45, 0x4c, 0x45, 0x56]);
  const heard = (r: Run) => Buffer.from(String(JSON.parse(r.text).audio_base64), "base64");

  it("audio ElevenLabs made earlier for the same page is never served", async () => {
    const s = edgeState();
    s.storage![cacheKey("XB0fDUnXU5powFXDhCwa", "eleven_flash_v2_5")] = OLD;
    s.storage![sharedKey("cora", "@cf/deepgram/aura-2-en")] = OLD;
    const r = await run("elevenlabs-tts-smart", CALLS[0].body, "audio");
    expect(workersAi(r)).toHaveLength(1);
    expect(heard(r)).toEqual(Buffer.from(FAKE_MP3));
    // Nothing is deleted: the old recording is still there.
    expect(s.storage![cacheKey("XB0fDUnXU5powFXDhCwa", "eleven_flash_v2_5")]).toEqual(OLD);
  });

  it("Cora's own stored audio is served, with no voice service called", async () => {
    const stored = new Uint8Array([9, 9, 9]);
    edgeState().storage![cacheKey("cora", "@cf/deepgram/aura-2-en")] = stored;
    const r = await run("elevenlabs-tts-smart", CALLS[0].body, "audio");
    expect(voiceHosts(r)).toEqual([]);
    expect(heard(r)).toEqual(Buffer.from(stored));
  });
});
});

describe("cost rows name the service that was really used", () => {
  it.each(["school", "family"])("a %s read-aloud is logged as Workers AI at $0.03 per 1,000 characters", async (lane) => {
    edgeState().rpc = { paid_call_hit: null, institution_ai_lane: lane };
    edgeState().storage = {};
    const r = await run("elevenlabs-tts-smart", CALLS[0].body, "audio");
    expect(elevenLabs(r)).toEqual([]);
    const rows = (edgeState().inserts ?? []).filter((i) => i.table === "cost_tracking").map((i) => i.row as Record<string, unknown>);
    expect(rows).toEqual([expect.objectContaining({ provider: "cloudflare-workers-ai", model_used: "@cf/deepgram/aura-2-en", quantity_used: STORY.length, unit_cost: 0.03 / 1000 })]);
  });
});
