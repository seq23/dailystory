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
  /** What the scene writer answers; null = it is down; a list answers call by call. */
  distiller?: string | null | string[];
  runware?: () => Response;
  /** Rows the recent-picture read answers with; an Error = the read fails. */
  recent?: Array<{ status: string; failure_reason?: string; created_at?: string }> | Error;
  /** Story cost rows the "were stories made?" read answers with; an Error = the read fails. */
  stories?: Array<{ id: string }> | Error;
  insert?: () => Response;
}
const host = (url: string) => new URL(url).hostname;
const picture = () => json({ data: [{ taskType: "imageInference", imageURL: "https://im.runware.test/p.webp" }] });
const account = (balance: number) => () => json({ data: [{ taskType: "accountManagement", balance, email: "acct@example.test" }] });

const route = (w: World): Route => {
  let asked = 0;
  return (url, init) => {
  const method = init?.method ?? "GET";
  if (host(url) === "api.runware.ai") return (w.runware ?? picture)();
  if (host(url) === "ai.gateway.lovable.dev") {
    const reply = Array.isArray(w.distiller) ? w.distiller[Math.min(asked++, w.distiller.length - 1)] : w.distiller;
    return reply === null || reply === undefined
      ? new Response("down", { status: 503 })
      : json({ choices: [{ message: { content: reply }, finish_reason: "stop" }] });
  }
  if (url.includes("/auth/v1/user")) {
    const token = String(new Headers(init?.headers).get("Authorization")).replace("Bearer ", "");
    return token === USER_TOKEN ? json({ id: "user-1", aud: "authenticated" }) : json({ message: "invalid" }, 401);
  }
  const read = (rows: unknown[] | Error) =>
    rows instanceof Error ? json({ message: rows.message, code: "57014" }, 500) : json(rows);
  if (url.includes("/rest/v1/image_generation_debug") && method === "GET") {
    const now = new Date().toISOString();
    return read(w.recent instanceof Error ? w.recent : (w.recent ?? []).map((r) => ({ created_at: now, ...r })));
  }
  if (url.includes("/rest/v1/cost_tracking") && method === "GET") return read(w.stories ?? []);
  if (url.includes("/rest/v1/") && method === "DELETE") return new Response(null, { status: 204 });
  if (url.includes("/rest/v1/") && method === "POST") return w.insert?.() ?? json([{ id: "row-1" }], 201);
  return undefined;
  };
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
const writerCalls = (r: Run) => r.outbound.filter((o) => host(o.url) === "ai.gateway.lovable.dev");
const rows = (r: Run, table: string) =>
  r.outbound
    .filter((o) => o.url.includes(`/rest/v1/${table}`) && o.body)
    .map((o) => JSON.parse(o.body))
    .flat() as Array<Record<string, unknown>>;
const ANY_NAME = /Zephyrine|Quillon|Ottoline|Vasquine/i;

describe("R-KID-01: no name reaches Runware", () => {
  const draw = async (distiller: World["distiller"], over: Record<string, unknown> = {}) => {
    const r = await run(await post(over), { distiller });
    return { r, body: JSON.parse(r.text) as { success: boolean; error?: string; scene?: string } };
  };
  const reader = (name: string, pageText: string) => ({ pageText, userInfo: { name, age: 7 } });

  it("scene writer down: the raw page is never sent to the picture maker, so no picture", async () => {
    const { r, body } = await draw(null);
    expect(runwareCalls(r)).toEqual([]);
    expect(body).toEqual({ success: false, error: "scene-writer-down" });
  });

  it("the writer is told to show people by role and look, never by name", async () => {
    const { r } = await draw("A child hugs a friend beside a glowing egg");
    expect(writerCalls(r)[0].body).toMatch(/role and look/);
    expect(writerCalls(r)[0].body).not.toMatch(/Zephyrine/);
  });

  it.each([
    ["a name from the page opens the sentence", `${SIBLING} hugs a friend beside a glowing egg`, {}],
    ["a name from the page sits inside it", "A child waves at Vasquine under an oak tree", {}],
    ["the name is possessive", `A child holds ${SIBLING}’s glowing egg`, {}],
    ["the child's own name", `${CHILD} builds a tall tower of blocks`, {}],
    ["the child's own name in lower case", "A child called zephyrine builds a tower", {}],
    ["the stand-in the writer was given", "Kiki builds a tall tower of blocks", {}],
    ["a nickname only the page knows", "A child called Zeph runs up the hill", reader(CHILD, `${CHILD} ran up the hill. Everyone calls ${CHILD} by the name Zeph.`)],
    ["an accent dropped", "A child hides from Zoe behind a tree", reader(CHILD, `${CHILD} counted to ten while Zo\u00eb hid. Then Zo\u00eb giggled.`)],
    ["an accent written as two characters", "A child hides from Zoe\u0308 behind a tree", reader(CHILD, `${CHILD} counted to ten while Zoe hid. Then Zoe giggled.`)],
    ["a child who typed the name in lower case", "A child called maisie runs up a hill", reader("maisie", "maisie ran up the green hill and then maisie rolled down.")],
  ] as Array<[string, string, Record<string, unknown>]>)("%s: asked once more, then no picture", async (_l, scene, over) => {
    const { r, body } = await draw(scene, over);
    expect(writerCalls(r)).toHaveLength(2);
    expect(runwareCalls(r)).toEqual([]);
    expect(body).toEqual({ success: false, error: "names-in-scene" });
  });

  it("a second answer with no name is used, word for word", async () => {
    const clean = "A child and an older brother hug beside a glowing egg";
    const { r, body } = await draw([`${SIBLING} hugs a child beside a glowing egg`, clean]);
    expect(writerCalls(r)).toHaveLength(2);
    expect(body).toMatchObject({ success: true, scene: clean });
    expect(runwareCalls(r)[0].body).toContain(clean);
    expect(runwareCalls(r)[0].body).not.toMatch(ANY_NAME);
  });

  it("an accented name is kept from the writer however the page spells it", async () => {
    const { r } = await draw("A child runs up a hill", reader("Jos\u00e9", "Jose ran to the big hill. Jose laughed all the way up."));
    expect(writerCalls(r)[0].body).not.toMatch(/Jos[e\u00e9]/);
    expect(runwareCalls(r)[0].body).not.toMatch(/Jos[e\u00e9]/);
  });

  it.each([
    ["a character called Benny Bear", CHILD, "Benny Bear woke up early. Then Benny Bear found a red kite.", "A small brown bear holds a red kite"],
    ["a character called Max the Dog", CHILD, "Max the Dog dug in the garden. Soon Max the Dog found the old key.", "A shaggy dog digs in the garden near the old key"],
    ["a child called Rose and a red rose", "Rose", "Rose picked a red rose. The rose smelled sweet, so Rose smiled.", "A child holds a red rose in the garden"],
    ["a child called Will and the word will", "Will", "Will said he will build a raft. Then Will began to tie the logs.", "A child who will soon float ties logs on a raft"],
  ])("%s keeps the ordinary words", async (_l, name, pageText, scene) => {
    const { r, body } = await draw(scene, reader(name, pageText));
    expect(body).toMatchObject({ success: true, scene });
    expect(runwareCalls(r)[0].body).toContain(scene);
    const asked = JSON.parse(writerCalls(r)[0].body).messages[1].content as string;
    expect(asked).not.toMatch(new RegExp(`\\b${name}\\b`));
    for (const word of ["red rose", "he will build"]) if (pageText.includes(word)) expect(asked).toContain(word);
  });

  it("a scene that opens like the one before it is not read as naming somebody", async () => {
    const scene = "Beside the same fire a fox curls up asleep";
    const { body } = await draw(scene, {
      ...reader(CHILD, "The fox sat by the warm fire. He was very sleepy that night."),
      previousScene: "Beside a crackling fire a fox sits on a rug",
    });
    expect(body).toMatchObject({ success: true, scene });
  });

  it("a page too short to draw is its own reason", async () => {
    const { r, body } = await draw("A child waves", { pageText: "Go now." });
    expect(body).toEqual({ success: false, error: "page-too-short" });
    expect(writerCalls(r)).toEqual([]);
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

  const failed = (failure_reason: string, n = 1, daysAgo = 0) =>
    Array.from({ length: n }, () => ({
      status: "failure",
      failure_reason,
      created_at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
    }));

  it.each([
    ["nothing was tried and no story was made", { recent: [] }],
    ["pages only fell back for a name or a short page", { recent: [...failed("names-in-scene", 3), ...failed("page-too-short", 3)] }],
    ["one failure sits among today's successes", { recent: [...failed("provider-slow"), ...rowsOf("success")] }],
    ["stories were made and pictures were tried", { recent: rowsOf("success"), stories: [{ id: "s1" }] }],
  ] as Array<[string, World]>)("stays healthy when %s", async (_l, world) => {
    expect((await health({ runware: good, ...world })).body).toMatchObject({ success: true, provider: "ok" });
  });

  it.each([
    ["the only picture today failed at the scene writer", failed("scene-writer-down", 1)],
    ["both pictures today failed", failed("scene-writer-bad-reply", 2)],
    ["the last five over a fortnight all failed", failed("scene-writer-down", 5, 3)],
  ])("goes red when %s", async (_l, recent) => {
    expect((await health({ runware: good, recent })).body).toMatchObject({ success: false, provider: "recent-pictures-failed" });
  });

  it("goes red when the counter that limits pictures is down", async () => {
    edgeState().rpc = { paid_call_hit: new Error("connection refused") };
    expect((await health({ runware: good })).body).toMatchObject({ success: false, provider: "counter-down" });
  });

  it("goes red when a picture record is refused", async () => {
    const { body } = await health({ runware: good, insert: () => json({ code: "23502", message: "null value" }, 400) });
    expect(body).toMatchObject({ success: false, provider: "records-not-written" });
  });

  it("goes red when stories were made and no picture was recorded", async () => {
    const { body } = await health({ runware: good, recent: [], stories: [{ id: "s1" }] });
    expect(body).toMatchObject({ success: false, provider: "no-picture-records" });
  });

  it("says records-unreadable when it cannot tell whether stories were made", async () => {
    const { body } = await health({ runware: good, stories: new Error("statement timeout") });
    expect(body).toMatchObject({ success: false, provider: "records-unreadable" });
  });

  it("removes its own test row and leaves test rows out of the tries it judges", async () => {
    const { r } = await health({ runware: good });
    const tries = r.outbound.find((o) => o.url.includes("image_generation_debug") && o.method === "GET")!;
    expect(decodeURIComponent(tries.url)).toContain("tier=neq.health");
    expect(r.outbound.find((o) => o.method === "DELETE")?.url).toContain("id=eq.row-1");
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
  const scene = "A tower of blocks stands in a bright room";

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

  it("a picture stopped at the scene writer is recorded as that", async () => {
    const r = await run(await post(), { distiller: null });
    expect(rows(r, "image_generation_debug")[0]).toMatchObject({ status: "failure", failure_reason: "scene-writer-down" });
  });

  it("a refused write is said out loud, not swallowed", async () => {
    const r = await run(await post(), { distiller: scene, insert: () => json({ code: "23502", message: "null value" }, 400) });
    expect(r.logs.join("\n")).toMatch(/image_generation_debug row not written: .*400/);
    expect(JSON.parse(r.text).success).toBe(true);
  });

  it("a good picture's rows keep no prompt, picture or name; only the cost row names the account", async () => {
    const guest = await run(await post(), { distiller: scene });
    expect(rows(guest, "cost_tracking")[0].user_id).toBeNull();

    const signedIn = await run(await post({}, true), { distiller: scene });
    expect(rows(signedIn, "cost_tracking")[0]).toMatchObject({ user_id: "user-1" });

    for (const r of [guest, signedIn]) {
      const picture = rows(r, "image_generation_debug")[0];
      const cost = rows(r, "cost_tracking")[0];
      expect(picture).toMatchObject({ status: "success", success: true });
      // Account deletion does not reach this table, so it holds no account.
      expect(picture).not.toHaveProperty("user_id");
      for (const column of ["positive_prompt", "negative_prompt", "image_url"]) expect(picture).not.toHaveProperty(column);
      for (const row of [picture, cost]) {
        expect(row.session_id).toMatch(/^h-[0-9a-f]{16}$/);
        expect(JSON.stringify(row)).not.toMatch(ANY_NAME);
      }
    }
  });
});
