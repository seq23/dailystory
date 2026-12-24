// voice-to-text run as deployed (./harness.ts): who hears a reader's clip. Every account
// (home, school, linked class, or one the lookup cannot confirm): Workers AI only, never
// OpenAI or anyone else, also when Workers AI fails. Guests: refused.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUEST_PASS_HEADER, issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route } from "./harness";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const ANON = tokenFor("anon", "anon");
const URL_ = "https://project.supabase.test/functions/v1/voice-to-text";
const CLIP = btoa("not really audio");
const SAID = "the fox runs";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const cloudflare = (text: string = SAID) => () =>
  json({ success: true, result: { text: ` ${text}`, segments: [{ avg_logprob: -0.2, words: [] }] } });

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "school", read_aloud_practice_hit: { allowed: true, used: 1, limit: 5 } };
  s.tables = { subscribers: [] }; // unpaid, so read-aloud practice is counted
});
afterEach(() => {
  vi.unstubAllGlobals();
});

interface World { cf?: (init?: RequestInit) => Response | Promise<Response> }

async function send(body: Record<string, unknown>, world: World = {}, token = USER_TOKEN, extra: Record<string, string> = {}) {
  const forms: FormData[] = [];
  const route: Route = (url, init) => {
    const host = new URL(url).hostname;
    if (host === "api.cloudflare.com") return (world.cf ?? cloudflare())(init);
    if (url.includes("/auth/v1/user")) return json({ id: "user-1", aud: "authenticated" });
    return undefined;
  };
  const request = new Request(URL_, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...extra },
    body: JSON.stringify({ audio: CLIP, mimeType: "audio/webm", ...body }),
  });
  const run = await runFunction("voice-to-text", request, "routed", route);
  return {
    ...run,
    body: JSON.parse(run.text),
    // Every host the function called, apart from our own database and sign-in.
    sentTo: run.outbound.map((o) => new URL(o.url).hostname).filter((h) => h !== "project.supabase.test"),
    cf: run.outbound.filter((o) => new URL(o.url).hostname === "api.cloudflare.com"),
  };
}

const costRows = () => (edgeState().inserts ?? []).filter((i) => i.table === "cost_tracking").map((i) => i.row);

// What institution_ai_lane can answer. None of it may change who hears the clip.
const ACCOUNTS: Array<[string, unknown]> = [
  ["a home account", "family"],
  ["a school or linked-class account", "school"],
  ["an account whose lookup errors", new Error("database down")],
  ["an account whose lookup answers nothing", null],
];
const RUN = "https://api.cloudflare.com/client/v4/accounts/cf-account/ai/run/@cf/openai/whisper-large-v3-turbo";

describe.each(ACCOUNTS)("%s is heard by Workers AI only", (_who, account) => {
  beforeEach(() => {
    edgeState().rpc.institution_ai_lane = account;
  });

  it("read-aloud practice: one Workers AI call, nobody else", async () => {
    const r = await send({ sentence: "The fox runs." });
    expect(r.sentTo).toEqual(["api.cloudflare.com"]);
    expect(r.cf.map((o) => o.url)).toEqual([RUN]);
    expect(JSON.parse(r.cf[0].body)).toEqual({ audio: CLIP, task: "transcribe" });
    expect(r.response.status).toBe(200);
    expect(r.body).toMatchObject({ text: SAID, originalText: SAID, practice: { used: 1, limit: 5 } });
    expect(r.body.segments).toEqual([{ avg_logprob: -0.2, words: [] }]);
    expect(r.body.confidence).toBeCloseTo(Math.exp(-0.2));
  });

  it("a spoken command: the language and prompt go with it, and only a command comes back", async () => {
    const r = await send({ mode: "command", language: "es" }, { cf: cloudflare("siguiente") });
    expect(r.sentTo).toEqual(["api.cloudflare.com"]);
    expect(JSON.parse(r.cf[0].body)).toMatchObject({ language: "es", initial_prompt: expect.any(String) });
    expect(r.body.text).not.toBe("");
    expect(r.body).not.toHaveProperty("segments");
    expect(r.body.practice).toBeNull();
  });

  const echo = "ECHOED-CLIP-DETAIL";
  const failures: Array<[string, () => Response, (() => void)?]> = [
    ["Workers AI answers 500", () => new Response(echo, { status: 500 })],
    ["Workers AI is over its limit (429)", () => new Response(echo, { status: 429 })],
    ["Workers AI says it failed", () => json({ success: false, errors: [{ message: echo }] })],
    ["Workers AI answers with no transcript", () => json({ success: true, result: {} })],
    ["Workers AI answers with a page, not JSON", () => new Response(`<html>${echo}</html>`, { status: 200 })],
    ["the request never gets there", () => { throw new TypeError(echo); }],
    ["the Cloudflare token is missing", cloudflare(), () => { delete edgeState().env.CLOUDFLARE_WORKERS_AI_TOKEN; }],
    ["the Cloudflare account id is missing", cloudflare(), () => { delete edgeState().env.CLOUDFLARE_ACCOUNT_ID; }],
  ];
  it.each(failures)("%s: 'try again', and nobody else is tried", async (_name, cf, arrange) => {
    arrange?.();
    for (const body of [{ sentence: "The fox runs." }, { mode: "command", language: "en" }]) {
      const r = await send(body, { cf });
      expect(r.sentTo.filter((h) => h !== "api.cloudflare.com")).toEqual([]);
      expect(r.response.status).toBe(503);
      expect(r.body).toEqual({ error: "We couldn't hear that clip. Please try again in a minute.", code: "HEARING_UNAVAILABLE" });
      expect(r.response.headers.get("Retry-After")).toBe("60");
      expect(costRows()).toEqual([]);
    }
  });
});

describe("what a caller cannot change, and what is kept", () => {
  it("claiming to be a home account, or naming a provider, changes nothing", async () => {
    const r = await send({ sentence: "The fox runs.", lane: "family", provider: "openai", model: "whisper-1" });
    expect(r.sentTo).toEqual(["api.cloudflare.com"]);
    expect(JSON.parse(r.cf[0].body)).toEqual({ audio: CLIP, task: "transcribe" });
  });

  it("a clip over the 8 MB cap is refused before anything hears it", async () => {
    const r = await send({ sentence: "The fox runs.", audio: "A".repeat(9 * 1024 * 1024), lane: "family" });
    expect(r.response.status).toBe(413);
    expect(r.sentTo).toEqual([]);
  });

  it("Workers AI hangs: given up after 20 seconds, then 'try again'", async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => real(ms === 20_000 ? 20 : ms));
    const r = await send({ sentence: "The fox runs." }, {
      cf: (init) => new Promise<Response>((_, reject) => {
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason));
      }),
    });
    expect(timeout).toHaveBeenCalledWith(20_000);
    expect(r.response.status).toBe(503);
    expect(r.body.code).toBe("HEARING_UNAVAILABLE");
    expect(r.sentTo).toEqual(["api.cloudflare.com"]);
    timeout.mockRestore();
  });

  it("nothing but a cost record is written, with no words in it", async () => {
    const r = await send({ sentence: "The fox runs." });
    expect((edgeState().inserts ?? []).map((i) => i.table)).toEqual(["cost_tracking"]);
    expect(costRows()).toHaveLength(1);
    expect(JSON.stringify(costRows())).toContain('"workers-ai"');
    expect(JSON.stringify(costRows())).not.toContain(SAID);
    expect(r.logs.join("\n")).not.toContain(SAID);
    expect(r.logs.join("\n")).not.toContain(CLIP);
  });

  it("a guest is refused, with or without a guest pass, and nothing hears the clip", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    for (const headers of [{}, { [GUEST_PASS_HEADER]: pass }]) {
      const r = await send({ sentence: "The fox runs." }, {}, ANON, headers);
      expect(r.response.status).toBe(401);
      expect(r.body.code).toBe("SIGN_IN_REQUIRED");
      expect(r.sentTo).toEqual([]);
    }
  });
});
