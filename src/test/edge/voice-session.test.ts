// The live voice helper is switched off (23 Dec 2026): ElevenLabs does not allow a live voice agent
// for under-18s on any plan. Every caller is refused before anything else happens, run through the
// real function (./harness.ts). All names invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { voiceRefusalMessage } from "../../lib/voiceRefusal";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const PAID = [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }];
const WORDS = "The talking reading helper is switched off. Read to me still reads your story aloud.";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV, ELEVENLABS_API_KEY: "test-voice-key", ELEVENLABS_AGENT_ID: "agent_test" };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
  s.tables = { subscribers: PAID };
  s.tableErrors = {};
  vi.stubGlobal("Deno", { env: { get: (k: string) => s.env[k] } });
});
afterEach(() => vi.unstubAllGlobals());

// Everything outside would answer happily: only the switch stops a session.
const route: Route = (url, init) => {
  if (url.includes("get_signed_url")) return json({ signed_url: "wss://api.elevenlabs.io/v1/convai/conversation?token=test" });
  if (new URL(url).hostname === "api.elevenlabs.io") return json({});
  if (url.includes("/auth/v1/user")) {
    const token = String(new Headers(init?.headers).get("Authorization")).replace("Bearer ", "");
    return token === USER_TOKEN ? json({ id: "user-1", aud: "authenticated" }) : json({ message: "invalid" }, 401);
  }
  if (url.includes("/rest/v1/")) return json([]);
  return undefined;
};

const call = (headers: Record<string, string>, body: unknown = {}) =>
  runFunction(
    "elevenlabs-agent-signed-url",
    new Request("https://project.supabase.test/functions/v1/elevenlabs-agent-signed-url", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    "echo",
    route,
  );
const signedIn = { Authorization: `Bearer ${USER_TOKEN}` };

async function expectSwitchedOff(r: Awaited<ReturnType<typeof call>>) {
  expect(r.response.status).toBe(403);
  expect(JSON.parse(r.text)).toEqual({ error: WORDS, code: "VOICE_HELPER_OFF" });
  expect(r.outbound).toEqual([]);
}

describe("starting a voice session", () => {
  it.each(["family", "school"])("a paying, signed-in %s account is refused and nothing outside is called", async (lane) => {
    edgeState().rpc.institution_ai_lane = lane;
    await expectSwitchedOff(await call(signedIn));
  });

  it("a guest with a valid pass gets the same answer", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    await expectSwitchedOff(await call({ Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, "x-t2r-guest": pass }));
  });

  it("a browser sending its own agent id and agent settings is refused the same", async () => {
    await expectSwitchedOff(await call(signedIn, { agentId: "agent_theirs", agent_id: "agent_theirs", language: "es" }));
  });

  it("no database, no ElevenLabs key and no caller at all still answer by name", async () => {
    const s = edgeState();
    s.rpc = { paid_call_hit: new Error("connection refused"), institution_ai_lane: new Error("connection refused") };
    delete s.env.ELEVENLABS_API_KEY;
    await expectSwitchedOff(await call({}));
  });

  it("an app loaded before the switch can read the function's own words", async () => {
    const r = await call(signedIn);
    expect(await voiceRefusalMessage({ context: new Response(r.text, { status: r.response.status }) })).toBe(WORDS);
  });
});

// The admin dictionary tool still calls ElevenLabs. It once took the dictionary's name from the browser.
describe("the admin dictionary tool", () => {
  it("sends its own fixed name, never one the browser typed", async () => {
    edgeState().env.ADMIN_USER_IDS = "user-1";
    const sent: string[] = [];
    const r = await runFunction(
      "elevenlabs-dictionary-manager",
      new Request("https://project.supabase.test/functions/v1/elevenlabs-dictionary-manager", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...signedIn },
        body: JSON.stringify({ action: "upload", dictionaryName: "Pip Invented" }),
      }),
      "echo",
      (url, init) => {
        if (!url.includes("add-from-file")) return route(url, init);
        const form = init?.body as FormData;
        sent.push(String(form.get("name")), (form.get("file") as File).name);
        return json({ id: "dict-1", name: "x" });
      },
    );
    expect(sent).toEqual(["charlotte-learning-lexicon", "charlotte-learning-lexicon.pls"]);
    expect(r.outbound.map((o) => o.url + o.body).join(" ")).not.toContain("Pip");
  });
});
