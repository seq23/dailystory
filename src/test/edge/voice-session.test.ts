// Who may start a voice session, run through the real function (./harness.ts). All names invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const PAID = [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }];
const SIGNED = "wss://api.elevenlabs.io/v1/convai/conversation?token=test";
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

const route: Route = (url, init) => {
  if (url.includes("get_signed_url")) return json({ signed_url: SIGNED });
  if (url.includes("/auth/v1/user")) {
    const token = String(new Headers(init?.headers).get("Authorization")).replace("Bearer ", "");
    return token === USER_TOKEN ? json({ id: "user-1", aud: "authenticated" }) : json({ message: "invalid" }, 401);
  }
  if (url.includes("/rest/v1/")) return json([]);
  return undefined;
};

const start = async (headers: Record<string, string>) => {
  const r = await runFunction(
    "elevenlabs-agent-signed-url",
    new Request("https://project.supabase.test/functions/v1/elevenlabs-agent-signed-url", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: "{}",
    }),
    "echo",
    route,
  );
  return { status: r.response.status, body: JSON.parse(r.text), toVoice: r.outbound.filter((o) => new URL(o.url).hostname === "api.elevenlabs.io") };
};
const signedIn = { Authorization: `Bearer ${USER_TOKEN}` };

describe("starting a voice session", () => {
  it("a guest with a valid pass is refused and ElevenLabs is never asked", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    const r = await start({ Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, "x-t2r-guest": pass });
    expect(r.status).toBe(401);
    expect(r.toVoice).toEqual([]);
  });

  it.each([
    ["the lookup fails", new Error("connection refused")],
    ["the lookup answers nothing", null],
  ])("does not start when the account's lane cannot be read: %s", async (_name, lane) => {
    edgeState().rpc.institution_ai_lane = lane;
    const r = await start(signedIn);
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ code: "LANE_UNKNOWN" });
    expect(r.toVoice).toEqual([]);
  });

  // As available as before for both kinds of account: whether schools get voice mode is the owner's call.
  it.each(["family", "school"])("starts for a signed-in %s account", async (lane) => {
    edgeState().rpc.institution_ai_lane = lane;
    const r = await start(signedIn);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ signed_url: SIGNED });
    expect(r.toVoice).toHaveLength(1);
  });
});
