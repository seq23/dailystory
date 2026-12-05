// Read-aloud route door (her pick 5 Dec 2026, "Cora works"): linked and school accounts are read
// by Workers AI (Deepgram Aura-2 English, voice Cora) called directly; ElevenLabs is refused
// for them before any request exists. Home accounts keep ElevenLabs.
// Module: supabase/functions/_shared/readAloudVoice.ts. Real path: src/test/edge/school-read-aloud.test.ts.
// Policy record: config/product_inference.json voice_chain.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertVoiceRoute,
  speakForSchool,
  splitForVoice,
  voiceFetch,
  workersAiVoiceUrl,
  SCHOOL_VOICE,
  SCHOOL_VOICE_MAX_CHARS,
  VOICE_ROUTE,
  VoiceRouteRefused,
} from "../../../supabase/functions/_shared/readAloudVoice";

const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CORA = workersAiVoiceUrl("acc");
const EL = "https://api.elevenlabs.io/v1/text-to-speech/XB0fDUnXU5powFXDhCwa";
const env = (vars: Record<string, string>) => (n: string) => vars[n];
const KEYS = { CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_WORKERS_AI_TOKEN: "cf-test" };
const mp3 = (bytes = [1, 2, 3, 4]) => new Response(new Uint8Array(bytes), { status: 200, headers: { "Content-Type": "audio/mpeg" } });

describe("the route door", () => {
  it("school (and an unknown lane) may reach only Workers AI Aura-2 English, called directly", () => {
    expect(() => assertVoiceRoute("school", CORA)).not.toThrow();
    for (const lane of ["school", undefined] as const) {
      for (const url of [
        EL,
        "https://api.elevenlabs.io/v1/convai/conversation/get_signed_url",
        "https://gateway.ai.cloudflare.com/v1/acc/t2r/workers-ai/@cf/deepgram/aura-2-en",
        "https://api.cloudflare.com/client/v4/accounts/acc/ai/run/@cf/deepgram/aura-2-es",
        "https://api.cloudflare.com/client/v4/accounts/acc/ai/run/@cf/deepgram/aura-1",
        `${CORA}?x=1`,
        CORA.replace("https:", "http:"),
        "https://api.cloudflare.com.evil.test/client/v4/accounts/acc/ai/run/@cf/deepgram/aura-2-en",
        "not a url",
      ]) expect(() => assertVoiceRoute(lane, url), `${lane} ${url}`).toThrow(VoiceRouteRefused);
    }
  });

  it("a home account may reach ElevenLabs, and nothing else but Cora", () => {
    expect(() => assertVoiceRoute("family", EL)).not.toThrow();
    expect(() => assertVoiceRoute("family", CORA)).not.toThrow();
    expect(() => assertVoiceRoute("family", "https://api.openai.com/v1/audio/speech")).toThrow(VoiceRouteRefused);
  });

  it("a refused request is never sent", async () => {
    const f = vi.fn(async () => mp3());
    await expect(voiceFetch("school", EL, { method: "POST" }, f)).rejects.toThrow(VoiceRouteRefused);
    expect(f).not.toHaveBeenCalled();
  });

  it("the lanes map as decided: school to Workers AI, home to ElevenLabs", () => {
    expect(VOICE_ROUTE).toEqual({ school: "workers-ai", family: "elevenlabs" });
    expect(SCHOOL_VOICE).toEqual({ model: "@cf/deepgram/aura-2-en", speaker: "cora" });
  });
});

describe("speakForSchool fails to 'unsure', never to another voice", () => {
  it("sends the text to Cora and returns the audio", async () => {
    const f = vi.fn(async (_url: string, _init?: RequestInit) => mp3([9, 9, 9]));
    const r = await speakForSchool("Hello there.", { env: env(KEYS), fetchImpl: f });
    expect(r).toEqual({ ok: true, audio: new Uint8Array([9, 9, 9]), characters: 12 });
    expect(f.mock.calls.map((c) => c[0])).toEqual([CORA]);
    expect(JSON.parse(String(f.mock.calls[0][1]?.body))).toEqual({ text: "Hello there.", speaker: "cora", encoding: "mp3" });
  });

  it("a JSON answer with base64 audio is read too", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ result: { audio: Buffer.from([7, 8]).toString("base64") } }), { headers: { "Content-Type": "application/json" } }));
    expect(await speakForSchool("Hi.", { env: env(KEYS), fetchImpl: f })).toMatchObject({ ok: true, audio: new Uint8Array([7, 8]) });
  });

  it.each([
    ["no account id", { CLOUDFLARE_WORKERS_AI_TOKEN: "t" }, async () => mp3(), "workers-ai-key-missing"],
    ["no token", { CLOUDFLARE_ACCOUNT_ID: "acc" }, async () => mp3(), "workers-ai-key-missing"],
    ["a refusal", KEYS, async () => new Response("no", { status: 429 }), "workers-ai-status:429"],
    ["a network error", KEYS, async () => { throw new TypeError("fetch failed"); }, "workers-ai-timeout-or-network"],
    ["an empty answer", KEYS, async () => mp3([]), "workers-ai-no-audio"],
    ["an HTML error page with status 200", KEYS, async () => new Response("<html>oops</html>", { status: 200, headers: { "Content-Type": "text/html" } }), "workers-ai-no-audio"],
    ["JSON without audio", KEYS, async () => new Response(JSON.stringify({ success: false }), { headers: { "Content-Type": "application/json" } }), "workers-ai-no-audio"],
  ] as const)("%s → not ok", async (_label, vars, impl, reason) => {
    const f = vi.fn(impl as () => Promise<Response>);
    expect(await speakForSchool("Hello.", { env: env(vars as Record<string, string>), fetchImpl: f })).toEqual({ ok: false, reason });
  });

  it("empty text sends nothing", async () => {
    const f = vi.fn(async () => mp3());
    expect(await speakForSchool("   ", { env: env(KEYS), fetchImpl: f })).toEqual({ ok: false, reason: "no-text" });
    expect(f).not.toHaveBeenCalled();
  });

  it("long text goes in pieces and one failed piece fails the whole read", async () => {
    const long = "The fox ran. ".repeat(400); // 5,200 characters
    let n = 0;
    const f = vi.fn(async () => (++n === 2 ? new Response("down", { status: 503 }) : mp3()));
    expect(await speakForSchool(long, { env: env(KEYS), fetchImpl: f })).toEqual({ ok: false, reason: "workers-ai-status:503" });
    const ok = vi.fn(async () => mp3([1, 2]));
    const r = await speakForSchool(long, { env: env(KEYS), fetchImpl: ok });
    expect(r.ok).toBe(true);
    expect(ok.mock.calls.length).toBe(splitForVoice(long).length);
    if (r.ok) expect(r.audio.byteLength).toBe(2 * ok.mock.calls.length);
  });
});

describe("splitForVoice", () => {
  const max = SCHOOL_VOICE_MAX_CHARS;
  it("empty, one piece, exactly the limit", () => {
    expect(splitForVoice("")).toEqual([]);
    expect(splitForVoice("One page.")).toEqual(["One page."]);
    const exact = "a".repeat(max);
    expect(splitForVoice(exact)).toEqual([exact]);
  });
  it("one over the limit splits at a sentence end, losing no words", () => {
    const text = `${"b".repeat(max - 10)}. ${"c".repeat(20)}`;
    const parts = splitForVoice(text);
    expect(parts).toEqual([`${"b".repeat(max - 10)}.`, "c".repeat(20)]);
  });
  it("a sentence with no breaks is cut hard, every piece within the limit, all characters kept", () => {
    const text = "d".repeat(max * 2 + 5);
    const parts = splitForVoice(text);
    expect(parts.every((p) => p.length <= max)).toBe(true);
    expect(parts.join("")).toBe(text);
  });
  it("many sentences: every piece within the limit and the words in order", () => {
    const text = Array.from({ length: 300 }, (_, i) => `Sentence ${i} is here.`).join(" ");
    const parts = splitForVoice(text);
    expect(parts.every((p) => p.length <= max)).toBe(true);
    expect(parts.join(" ")).toBe(text);
  });
});

describe("wiring: both read-aloud functions decide the lane and send every voice request through the door", () => {
  for (const fn of ["elevenlabs-tts-smart", "elevenlabs-tts"]) {
    const src = read(`supabase/functions/${fn}/index.ts`).split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
    it(`${fn}`, () => {
      expect(src).toMatch(/privacyLaneForRequest\(req, body\)/);
      expect(src).toMatch(/speakForSchool\(/);
      // The only ElevenLabs call outside the door is smart's service-role credit check (/usage).
      const bare = [...src.matchAll(/[^.\w]fetch\(\s*([^,)]*)/g)].map((m) => m[1].trim());
      expect(bare.filter((u) => !/user\/subscription/.test(u))).toEqual([]);
      expect(src).toMatch(/voiceFetch\(lane, /);
    });
  }

  it("the recorded policy matches the code", () => {
    const lane = JSON.parse(read("config/product_inference.json")).paid_lanes[0];
    expect(lane.provider_model_ids).toContain(SCHOOL_VOICE.model);
    expect(lane.voice_chain.school_lane).toMatchObject({ route: "workers-ai", model: SCHOOL_VOICE.model, speaker: SCHOOL_VOICE.speaker });
    expect(lane.voice_chain.family_lane.route).toBe(VOICE_ROUTE.family);
    expect(lane.voice_chain.school_lane.owner_decision).toBe("her decision 5 Dec 2026: proceed on Cloudflare's published promises; written confirmation requested separately");
  });
});
