// voice-to-text run as deployed (./harness.ts): who hears a child's clip. A school or
// linked-class account: Workers AI only, never OpenAI (her ruling 5 Dec 2026), also when
// Workers AI or the account lookup fails. A family account: OpenAI, as before. Guests: refused.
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

interface World { cf?: () => Response; openai?: () => Response }

async function send(body: Record<string, unknown>, world: World = {}, token = USER_TOKEN, extra: Record<string, string> = {}) {
  const forms: FormData[] = [];
  const route: Route = (url, init) => {
    const host = new URL(url).hostname;
    if (host === "api.cloudflare.com") return (world.cf ?? cloudflare())();
    if (host === "api.openai.com") {
      forms.push(init?.body as FormData);
      return (world.openai ?? (() => json({ text: SAID, segments: [{ avg_logprob: -0.1 }] })))();
    }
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
    forms,
    openai: run.outbound.filter((o) => new URL(o.url).hostname === "api.openai.com"),
    cf: run.outbound.filter((o) => new URL(o.url).hostname === "api.cloudflare.com"),
  };
}

const costRows = () => (edgeState().inserts ?? []).filter((i) => i.table === "cost_tracking").map((i) => i.row);

describe("a school or linked-class account is heard by Workers AI only", () => {
  it("read-aloud practice: one Workers AI call, nothing to OpenAI", async () => {
    const r = await send({ sentence: "The fox runs." });
    expect(r.openai).toEqual([]);
    expect(r.cf.map((o) => o.url)).toEqual([
      "https://api.cloudflare.com/client/v4/accounts/cf-account/ai/run/@cf/openai/whisper-large-v3-turbo",
    ]);
    expect(JSON.parse(r.cf[0].body)).toEqual({ audio: CLIP, task: "transcribe" });
    expect(r.response.status).toBe(200);
    expect(r.body).toMatchObject({ text: SAID, originalText: SAID, practice: { used: 1, limit: 5 } });
    expect(r.body.confidence).toBeCloseTo(Math.exp(-0.2));
  });

  it("a spoken command: the language and prompt go with it, and only a command comes back", async () => {
    const r = await send({ mode: "command", language: "es" }, { cf: cloudflare("siguiente") });
    expect(r.openai).toEqual([]);
    expect(JSON.parse(r.cf[0].body)).toMatchObject({ language: "es", initial_prompt: expect.any(String) });
    expect(r.body.text).not.toBe("");
    expect(r.body).not.toHaveProperty("segments");
  });

  it("nothing but a cost record is written, with no words in it", async () => {
    const r = await send({ sentence: "The fox runs." });
    expect((edgeState().inserts ?? []).map((i) => i.table)).toEqual(["cost_tracking"]);
    expect(JSON.stringify(costRows())).toContain('"workers-ai"');
    expect(JSON.stringify(costRows())).not.toContain(SAID);
    expect(r.logs.join("\n")).not.toContain(SAID);
    expect(r.logs.join("\n")).not.toContain(CLIP);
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
  ];
  it.each(failures)("%s: 'try again', and OpenAI is not tried", async (_name, cf, arrange) => {
    arrange?.();
    for (const body of [{ sentence: "The fox runs." }, { mode: "command", language: "en" }]) {
      const r = await send(body, { cf });
      expect(r.openai).toEqual([]);
      expect(r.response.status).toBe(503);
      expect(r.body).toEqual({ error: "We couldn't hear that clip. Please try again in a minute.", code: "HEARING_UNAVAILABLE" });
      expect(r.response.headers.get("Retry-After")).toBe("60");
      expect(costRows()).toEqual([]);
    }
  });

  it.each([
    ["the lane lookup errors", new Error("database down")],
    ["the lane lookup answers nothing", null],
    ["the lane lookup answers something unknown", "maybe"],
  ])("%s: treated as a school account", async (_name, answer) => {
    edgeState().rpc.institution_ai_lane = answer;
    const up = await send({ sentence: "The fox runs." });
    expect(up.openai).toEqual([]);
    expect(up.cf).toHaveLength(1);
    const down = await send({ sentence: "The fox runs." }, { cf: () => new Response("down", { status: 503 }) });
    expect(down.openai).toEqual([]);
    expect(down.response.status).toBe(503);
  });
});

describe("unchanged", () => {
  it("a guest is refused, with or without a guest pass, and nothing hears the clip", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    for (const headers of [{}, { [GUEST_PASS_HEADER]: pass }]) {
      const r = await send({ sentence: "The fox runs." }, {}, ANON, headers);
      expect(r.response.status).toBe(401);
      expect(r.body.code).toBe("SIGN_IN_REQUIRED");
      expect([...r.openai, ...r.cf]).toEqual([]);
    }
  });

  it("a family account's read-aloud clip goes to OpenAI twice, as before", async () => {
    edgeState().rpc.institution_ai_lane = "family";
    const r = await send({ sentence: "The fox runs." });
    expect(r.cf).toEqual([]);
    expect(r.openai.map((o) => o.url)).toEqual(Array(2).fill("https://api.openai.com/v1/audio/transcriptions"));
    expect(r.forms.map((f) => [f.get("model"), f.get("response_format")])).toEqual([["whisper-1", null], ["whisper-1", "verbose_json"]]);
    expect(r.body).toMatchObject({ text: SAID, practice: { used: 1, limit: 5 } });
    expect(r.body.confidence).toBeCloseTo(Math.exp(-0.1));
  });

  it("a family account's command goes to OpenAI once, with its language and prompt", async () => {
    edgeState().rpc.institution_ai_lane = "family";
    const r = await send({ mode: "command", language: "fr" });
    expect(r.cf).toEqual([]);
    expect(r.forms).toHaveLength(1);
    expect(r.forms[0].get("language")).toBe("fr");
    expect(String(r.forms[0].get("prompt")).length).toBeGreaterThan(0);
  });

  it("a family account still works when Workers AI is down", async () => {
    edgeState().rpc.institution_ai_lane = "family";
    const r = await send({ mode: "command", language: "en" }, { cf: () => new Response("down", { status: 503 }) });
    expect(r.response.status).toBe(200);
  });
});
