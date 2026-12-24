// Server follows docs/PRICING.md for the voice: paid status, linked and school accounts hear the
// server voice; everyone else gets the refusal the app turns into the browser voice. Run at both
// voice functions' own doors (./harness.ts). All accounts here are invented.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Run } from "./harness";
import { GUEST_PASS_HEADER, issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { SCHOOL_VOICE } from "../../../supabase/functions/_shared/readAloudVoice";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const STORY = "The fox ran home before the rain began.";
const LATER = "2999-01-01T00:00:00Z";
const PAST = "2001-01-01T00:00:00Z";

/** Every argument set the school lookup was asked with. */
let laneAsked: unknown[] = [];
const lane = (answer: string | Error) => (args: unknown) => {
  laneAsked.push(args);
  return answer;
};

beforeEach(() => {
  laneAsked = [];
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: lane("family") };
  s.tables = { subscribers: [] };
  s.tableErrors = {};
  s.storage = {};
});
afterEach(() => vi.unstubAllGlobals());

const account = (row: Record<string, unknown> | null) => {
  edgeState().tables = { subscribers: row ? [{ user_id: "user-1", ...row }] : [] };
};

const SITE = "https://time-2-read.com";
const post = (fn: string, headers: Record<string, string>, body: unknown) =>
  new Request(`https://project.supabase.test/functions/v1/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: SITE, ...headers },
    body: JSON.stringify(body),
  });

const signedIn = { Authorization: `Bearer ${USER_TOKEN}` };
const spoke = (r: Run) => r.outbound.filter((o) => o.url.endsWith(`/ai/run/${SCHOOL_VOICE.model}`));

describe.each([
  { fn: "elevenlabs-tts", audioOf: (j: Record<string, unknown>) => j.audio },
  { fn: "elevenlabs-tts-smart", audioOf: (j: Record<string, unknown>) => j.audio_base64 },
])("$fn", ({ fn, audioOf }) => {
  const read = (headers: Record<string, string> = signedIn, extra: Record<string, unknown> = {}) =>
    runFunction(fn, post(fn, headers, { text: STORY, ...extra }), "audio");

  const heard = async (r: Run) => {
    expect(r.response.status).toBe(200);
    expect(spoke(r)).toHaveLength(1);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeTruthy();
  };
  const refused = (r: Run) => {
    expect(r.response.status).toBe(402);
    // Without these the browser reports a network error and never reads the answer.
    expect(r.response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(r.response.headers.get("access-control-allow-headers")).toContain("authorization");
    expect(JSON.parse(r.text)).toMatchObject({ success: false, useFallback: true, code: "SERVER_VOICE_NOT_IN_PLAN" });
    expect(spoke(r)).toEqual([]);
    expect(audioOf(JSON.parse(r.text) as Record<string, unknown>)).toBeUndefined();
  };

  it.each([
    ["a subscription", { subscribed: true, subscription_end: LATER }],
    ["a trial (7 days, or a code's own length)", { subscribed: true, subscription_end: new Date(Date.now() + 86_400_000).toISOString() }],
    ["a Premium override", { subscribed: false, override_premium: true, override_end: LATER }],
    ["an override with no end", { override_premium: true, override_end: null }],
  ])("%s hears the server voice", async (_name, row) => {
    account(row);
    await heard(await read());
  });

  it("a linked or school account with no paid status hears the server voice", async () => {
    edgeState().rpc.institution_ai_lane = lane("school");
    await heard(await read());
  });

  it.each([
    ["a free account with no record", null],
    ["a free account", { subscribed: false }],
    ["a subscription that ended", { subscribed: true, subscription_end: PAST }],
    ["an override that ended", { override_premium: true, override_end: PAST }],
  ])("%s gets the refusal and nothing is spoken", async (_name, row) => {
    account(row);
    refused(await read());
  });

  it("a named admin with no paid record hears the server voice", async () => {
    edgeState().env = { ...ENV, ADMIN_USER_IDS: "someone-else, user-1" };
    await heard(await read());
  });

  it("an account that is not a named admin is still refused", async () => {
    edgeState().env = { ...ENV, ADMIN_USER_IDS: "someone-else" };
    refused(await read());
  });

  it("a guest gets the refusal and nothing is spoken", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    refused(await read({ [GUEST_PASS_HEADER]: pass }));
  });

  it("another account's paid record does not count", async () => {
    edgeState().tables = { subscribers: [{ user_id: "someone-else", subscribed: true, subscription_end: LATER }] };
    refused(await read());
  });

  it("a child the browser names does not make a free account a school one", async () => {
    refused(await read(signedIn, { childProfileId: "11111111-1111-1111-1111-111111111111" }));
    expect(laneAsked.filter((a) => (a as { p_child: unknown }).p_child === null)).toHaveLength(1);
  });

  it("audio already saved for the account is not handed to a free reader", async () => {
    const hash = createHash("sha256").update(`${STORY}|${SCHOOL_VOICE.speaker}|${SCHOOL_VOICE.model}`).digest("hex");
    edgeState().storage![`tts-cache/users/user-1/${hash}.mp3`] = new Uint8Array([9, 9, 9]);
    refused(await read());
  });

  it("paid status that cannot be read: the refusal (browser voice), and it is logged", async () => {
    account({ subscribed: true, subscription_end: LATER });
    edgeState().tableErrors = { subscribers: "connection refused" };
    const r = await read();
    refused(r);
    expect(r.logs.some((l) => l.includes("paid status not readable"))).toBe(true);
  });

  it("paid status that cannot be read does not silence a school account", async () => {
    edgeState().tableErrors = { subscribers: "connection refused" };
    edgeState().rpc.institution_ai_lane = lane("school");
    await heard(await read());
  });

  it("school status that cannot be read: the refusal, and it is logged", async () => {
    edgeState().rpc.institution_ai_lane = lane(new Error("connection refused"));
    const r = await read();
    refused(r);
    expect(r.logs.some((l) => l.includes("school status not readable"))).toBe(true);
  });
});
