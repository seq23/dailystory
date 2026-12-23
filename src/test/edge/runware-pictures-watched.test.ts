// The picture function run as deployed (./harness.ts): what it tells the daily check, what it
// records when a picture fails, who it refuses, and which names ever reach Runware.
// All names here are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route, type Run } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { checkRunware } from "../../../supabase/functions/_shared/runwareHealth";

const CHILD = "Zephyrine";
const SIBLING = "Quillon";
const FRIEND = "Ottoline Vasquine";
const USER_TOKEN = tokenFor("authenticated", "user-1");
const URL_ = "https://project.supabase.test/functions/v1/runware-generate-image";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
  s.tables = { subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }] };
});
afterEach(() => {
  vi.unstubAllGlobals();
});

interface World {
  /** What the scene writer answers; null = it is down. */
  distiller?: string | null;
  runware?: () => Response;
  /** Rows the recent-picture read answers with; an Error = the read fails. */
  recent?: Array<{ status: string; error_message?: string }> | Error;
  insert?: () => Response;
}
const host = (url: string) => new URL(url).hostname;
const picture = () => json({ data: [{ taskType: "imageInference", imageURL: "https://im.runware.test/p.webp" }] });
const account = (balance: number) => () => json({ data: [{ taskType: "accountManagement", balance, email: "acct@example.test" }] });

const route = (w: World): Route => (url, init) => {
  if (host(url) === "api.runware.ai") return (w.runware ?? picture)();
  if (host(url) === "ai.gateway.lovable.dev") {
    return w.distiller === null || w.distiller === undefined
      ? new Response("down", { status: 503 })
      : json({ choices: [{ message: { content: w.distiller }, finish_reason: "stop" }] });
  }
  if (url.includes("/auth/v1/user")) {
    const token = String(new Headers(init?.headers).get("Authorization")).replace("Bearer ", "");
    return token === USER_TOKEN ? json({ id: "user-1", aud: "authenticated" }) : json({ message: "invalid" }, 401);
  }
  if (url.includes("/rest/v1/image_generation_debug") && (init?.method ?? "GET") === "GET") {
    if (w.recent instanceof Error) return json({ message: w.recent.message, code: "57014" }, 500);
    return json(w.recent ?? []);
  }
  if (url.includes("/rest/v1/") && init?.method === "POST") return w.insert?.() ?? new Response(null, { status: 201 });
  return undefined;
};

const run = (req: Request, w: World): Promise<Run> => runFunction("runware-generate-image", req, "routed", route(w));

const post = async (over: Record<string, unknown> = {}, signedIn = false) => {
  const headers: Record<string, string> = signedIn
    ? { Authorization: `Bearer ${USER_TOKEN}` }
    : {
        Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`,
        "x-t2r-guest": (await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY)).pass,
      };
  return new Request(URL_, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({
      pageText: `${CHILD} hugged ${SIBLING} beside the glowing dragon egg. ${FRIEND} waved from the old oak tree.`,
      pageNumber: 1,
      sessionId: `story_${CHILD}_7_1700000000`,
      userInfo: { name: CHILD, age: 7 },
      ...over,
    }),
  });
};
const runwareCalls = (r: Run) => r.outbound.filter((o) => host(o.url) === "api.runware.ai");
const rows = (r: Run, table: string) =>
  r.outbound
    .filter((o) => o.url.includes(`/rest/v1/${table}`) && o.body)
    .map((o) => JSON.parse(o.body))
    .flat() as Array<Record<string, unknown>>;
const ANY_NAME = /Zephyrine|Quillon|Ottoline|Vasquine/i;

describe("R-KID-01: no name reaches Runware", () => {
  it("scene writer down: the raw page is never sent to the picture maker, so no picture", async () => {
    const r = await run(await post(), { distiller: null });
    expect(runwareCalls(r)).toEqual([]);
    expect(JSON.parse(r.text)).toEqual({ success: false, error: "names-unchecked" });
  });

  it("scene writer answers without its name list: unchecked, so no picture", async () => {
    const r = await run(await post(), { distiller: `${SIBLING} and a friend hug beside a glowing egg` });
    expect(runwareCalls(r)).toEqual([]);
    expect(JSON.parse(r.text).error).toBe("names-unchecked");
  });

  it("every name the scene writer lists is masked, sibling and friend included", async () => {
    // A boy reader goes to the scene writer as "Milo".
    const r = await run(await post({ userInfo: { name: CHILD, age: 7, avatar: { type: "boy" } } }), {
      distiller: `Milo and ${SIBLING} hug beside a glowing egg while Vasquine waves from an oak tree\nNAMES: Milo, ${SIBLING}, ${FRIEND}`,
    });
    const [call] = runwareCalls(r);
    expect(call.body).not.toMatch(ANY_NAME);
    expect(call.body).not.toMatch(/\bMilo\b/);
    expect(call.body).toContain("the child and a friend hug beside a glowing egg while a friend waves from an oak tree");
    expect(call.body).not.toContain("NAMES");
    expect(JSON.parse(r.text).success).toBe(true);
  });

  it("the reader's own name is masked even when the list says none", async () => {
    const r = await run(await post(), { distiller: `${CHILD} builds a tall tower of blocks\nNAMES: none` });
    expect(runwareCalls(r)[0].body).not.toMatch(ANY_NAME);
    expect(JSON.parse(r.text).scene).toBe("the child builds a tall tower of blocks");
  });
});

describe("the picture limits stay on when the counter is down", () => {
  it.each([["a guest", false], ["a signed-in reader", true]])("%s is asked to take a break, and nothing is bought", async (_l, signedIn) => {
    edgeState().rpc = { paid_call_hit: new Error("connection refused"), institution_ai_lane: "family" };
    const r = await run(await post({}, signedIn as boolean), { distiller: "A tower of blocks stands in a room\nNAMES: none" });
    expect(r.response.status).toBe(503);
    expect(JSON.parse(r.text)).toMatchObject({ success: false, code: "RATE_CHECK_UNAVAILABLE" });
    expect(runwareCalls(r)).toEqual([]);
  });
});

describe("the daily check's answer", () => {
  const health = async (w: World, env: Record<string, string> = {}) => {
    Object.assign(edgeState().env, env);
    const r = await run(new Request(URL_, { headers: { Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}` } }), w);
    return { r, body: JSON.parse(r.text) };
  };
  const rowsOf = (...statuses: string[]) => statuses.map((status) => ({ status }));
  const good = account(12.5);

  it("is healthy when the key works, there is credit, and pictures are not all failing", async () => {
    const { r, body } = await health({ runware: good, recent: rowsOf("failure", "success", "failure") });
    expect(body).toMatchObject({ success: true, status: "healthy", provider: "ok" });
    expect(r.text).not.toContain("12.5");
    expect(r.text).not.toContain("acct@example.test");
    expect(runwareCalls(r)[0].body).not.toContain("imageInference");
  });

  it.each([
    ["nothing was tried today", []],
    ["only two tries, both failed", ["failure", "failure"]],
  ])("stays healthy when %s: too little to call it broken", async (_l, statuses) => {
    expect((await health({ runware: good, recent: rowsOf(...statuses) })).body).toMatchObject({ success: true, provider: "ok" });
  });

  it.each([
    ["Runware refuses the key", { runware: () => json({ errors: [{ code: "invalidApiKey", message: "no" }] }, 401) }, "bad-key"],
    ["the account is empty", { runware: account(0) }, "out-of-credit"],
    ["the last pictures tried all failed", { runware: good, recent: rowsOf("failure", "failure", "failure") }, "recent-pictures-failed"],
    ["its own records cannot be read", { runware: good, recent: new Error("statement timeout") }, "records-unreadable"],
  ] as Array<[string, World, string]>)("says success:false when %s", async (_l, world, reason) => {
    expect((await health(world)).body).toMatchObject({ success: false, status: "unhealthy", provider: reason });
  });

  it("says success:false with no scene writer key, since no picture could be made", async () => {
    expect((await health({ runware: good }, { LOVABLE_API_KEY: "" })).body).toMatchObject({ success: false, provider: "no-scene-writer-key" });
  });

  it("asks Runware once a minute at most, however often it is called", async () => {
    const { r } = await health({ runware: good });
    const again = await edgeState().handler!(new Request(URL_));
    expect(await again.json()).toMatchObject({ success: true });
    expect(vi.mocked(fetch).mock.calls.filter(([u]) => host(String(u)) === "api.runware.ai")).toHaveLength(1);
    expect(runwareCalls(r)).toHaveLength(1);
  });
});

describe("Runware's failures are named apart", () => {
  const timeout = () => {
    throw new DOMException("took too long", "TimeoutError");
  };
  it.each([
    ["no key", "", picture, "no-key"],
    ["a refused key", "k", () => json({ errors: [{ code: "invalidApiKey" }] }, 401), "bad-key"],
    ["no credit (402)", "k", () => json({ errors: [{ code: "insufficientCredits" }] }, 402), "out-of-credit"],
    ["a balance under one picture", "k", account(0.001), "out-of-credit"],
    ["too many requests", "k", () => json({}, 429), "rate-limited"],
    ["a server error", "k", () => new Response("bad gateway", { status: 502 }), "provider-down"],
    ["a slow answer", "k", timeout, "provider-slow"],
    ["an empty body", "k", () => new Response("", { status: 200 }), "provider-empty"],
    ["an answer with no account", "k", () => json({ data: [] }), "provider-error"],
  ] as Array<[string, string, () => Response, string]>)("%s", async (_l, key, answer, reason) => {
    vi.stubGlobal("fetch", vi.fn(async () => answer()));
    expect(await checkRunware(key, { minBalanceUsd: 0.0038 })).toEqual({ ok: false, reason });
  });
});

describe("a picture that fails leaves a reason behind, and no child's data", () => {
  const refusedKey = () => json({ errors: [{ code: "invalidApiKey", message: `bad key for ${CHILD}` }] }, 401);
  const scene = "A tower of blocks stands in a bright room\nNAMES: none";

  it("a guest's failed picture is recorded: reason, hashed session, no user, prompt or name", async () => {
    const r = await run(await post(), { distiller: scene, runware: refusedKey });
    const [row] = rows(r, "image_generation_debug");
    expect(row).toMatchObject({ status: "failure", success: false, failure_reason: "bad-key (HTTP 401 invalidApiKey)" });
    expect(row).not.toHaveProperty("positive_prompt");
    expect(row).not.toHaveProperty("image_url");
    expect(row.session_id).toMatch(/^h-[0-9a-f]{16}$/);
    expect(row).not.toHaveProperty("user_id");
    expect(JSON.stringify(row)).not.toMatch(ANY_NAME);
    expect(r.text).not.toMatch(ANY_NAME);
    expect(r.logs.join("\n")).not.toMatch(ANY_NAME);
    expect(rows(r, "cost_tracking")).toEqual([]);
  });

  it("a picture stopped for unchecked names is recorded as that", async () => {
    const r = await run(await post(), { distiller: null });
    expect(rows(r, "image_generation_debug")[0]).toMatchObject({ status: "failure", failure_reason: "names-unchecked" });
  });

  it("a refused write is said out loud, not swallowed", async () => {
    const r = await run(await post(), { distiller: scene, insert: () => json({ code: "23502", message: "null value" }, 400) });
    expect(r.logs.join("\n")).toMatch(/image_generation_debug row not written: .*400/);
    expect(JSON.parse(r.text).success).toBe(true);
  });

  it("a good picture's row keeps no prompt or picture for anyone, and names the signed-in account", async () => {
    const guest = rows(await run(await post(), { distiller: scene }), "image_generation_debug")[0];
    expect(guest).toMatchObject({ status: "success", success: true });
    expect(guest).not.toHaveProperty("user_id");

    const signedIn = await run(await post({}, true), { distiller: scene });
    const mine = rows(signedIn, "image_generation_debug")[0];
    expect(mine).toMatchObject({ status: "success", user_id: "user-1" });
    expect(rows(signedIn, "cost_tracking")[0]).toMatchObject({ user_id: "user-1" });

    for (const row of [guest, mine]) {
      expect(row.session_id).toMatch(/^h-[0-9a-f]{16}$/);
      for (const column of ["positive_prompt", "negative_prompt", "image_url"]) expect(row).not.toHaveProperty(column);
    }
  });
});
