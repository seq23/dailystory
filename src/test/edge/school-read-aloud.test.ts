// Read-aloud on the real path (her pick 5 Dec 2026, "Cora works"): both voice functions, run as
// deployed (supabase/functions/<fn>/index.ts through ./harness.ts).
//  - Linked and school accounts (and any account the database cannot confirm) are read by
//    Workers AI, Deepgram Aura-2 English, voice Cora, called directly on api.cloudflare.com.
//    ElevenLabs is never called for them: not on a miss, not on a retry, not when Workers AI
//    fails or its key is missing, not when the browser asks for a Charlotte voice id.
//  - Home accounts are unchanged: ElevenLabs Charlotte.
// Route door: supabase/functions/_shared/readAloudVoice.ts.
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

describe.each(CALLS)("$fn on a linked or school account", ({ fn, body, audioOf }) => {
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

  it("a retry after a failure is the same school route, never ElevenLabs", async () => {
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

  it("the ElevenLabs key missing does not stop a school reader hearing Cora", async () => {
    delete edgeState().env.ELEVENLABS_API_KEY;
    const r = await run(fn, body, "audio");
    expect(workersAi(r)).toHaveLength(1);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeTruthy();
  });

  it("an account the database cannot confirm is treated as school", async () => {
    edgeState().rpc = { paid_call_hit: null };
    // The lane RPC answering nothing is not "family": privacyLane.ts fails closed.
    const r = await run(fn, body, "audio");
    expect(elevenLabs(r)).toEqual([]);
    expect(workersAi(r)).toHaveLength(1);
  });

  it("a home account is unchanged: ElevenLabs reads it, Workers AI is not called", async () => {
    edgeState().rpc = { paid_call_hit: null, institution_ai_lane: "family" };
    const r = await run(fn, body, "audio");
    expect(workersAi(r)).toEqual([]);
    expect(elevenLabs(r).map((o) => o.url)).toEqual(["https://api.elevenlabs.io/v1/text-to-speech/XB0fDUnXU5powFXDhCwa"]);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeTruthy();
  });
});

describe("cost rows name the service that was really used", () => {
  it("a school read-aloud is logged as Workers AI at $0.03 per 1,000 characters", async () => {
    const r = await run("elevenlabs-tts-smart", CALLS[0].body, "audio");
    expect(elevenLabs(r)).toEqual([]);
    const rows = (edgeState().inserts ?? []).filter((i) => i.table === "cost_tracking").map((i) => i.row as Record<string, unknown>);
    expect(rows).toEqual([expect.objectContaining({ provider: "cloudflare-workers-ai", model_used: "@cf/deepgram/aura-2-en", quantity_used: STORY.length, unit_cost: 0.03 / 1000 })]);
  });
});
