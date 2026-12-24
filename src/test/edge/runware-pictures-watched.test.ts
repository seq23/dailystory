// The picture function run as deployed (./harness.ts): what it tells the daily check, what it
// records when a picture fails, who it refuses, and which names ever reach Runware.
// All names here are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Route, type Run } from "./harness";
import { issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { checkRunware } from "../../../supabase/functions/_shared/runwareHealth";

// The picture records are written by the real database client, so the fake database below answers
// it as PostgREST does. The shared guards pass client options and keep the usual stand-in.
vi.mock("https://esm.sh/@supabase/supabase-js@2.57.4?target=deno", async (standIn) => {
  const guards = await standIn<typeof import("./stub-supabase")>();
  const real = await import("@supabase/supabase-js");
  return {
    ...guards,
    createClient: (url: string, key: string, options?: unknown) =>
      options ? (guards.createClient as (...a: unknown[]) => unknown)(url, key, options) : real.createClient(url, key),
  };
});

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
  recent?: Array<{ status: string; failure_reason?: string; created_at?: string; context?: { sceneSource?: string } }> | Error;
  /** Story cost rows the "were stories made?" read answers with; an Error = the read fails. */
  stories?: Array<{ id: string }> | Error;
  insert?: () => Response;
  /** The write is accepted and the row is not there afterwards. */
  losesRows?: boolean;
  /** The read of the health check's own row fails. */
  readBackFails?: boolean;
}
const host = (url: string) => new URL(url).hostname;
const picture = () => json({ data: [{ taskType: "imageInference", imageURL: "https://im.runware.test/p.webp" }] });
const account = (balance: number) => () => json({ data: [{ taskType: "accountManagement", balance, email: "acct@example.test" }] });

const route = (w: World): Route => {
  let asked = 0;
  // A row an earlier health check left behind: it must never answer for this one.
  const health: Array<{ id: string; session_id: string }> = [{ id: "left-over", session_id: "health-check" }];
  return (url, init) => {
  const method = init?.method ?? "GET";
  if (host(url) === "api.runware.ai") return (w.runware ?? picture)();
  if (host(url) === "api.cloudflare.com") {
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
    const own = new URL(url).searchParams.get("session_id");
    if (own) {
      if (w.readBackFails) return read(new Error("statement timeout"));
      return json(health.filter((row) => `eq.${row.session_id}` === own));
    }
    const now = new Date().toISOString();
    return read(w.recent instanceof Error ? w.recent : (w.recent ?? []).map((r) => ({ created_at: now, ...r })));
  }
  if (url.includes("/rest/v1/cost_tracking") && method === "GET") {
    return read(w.stories ?? []);
  }
  if (url.includes("/rest/v1/") && method === "DELETE") return new Response(null, { status: 204 });
  if (url.includes("/rest/v1/") && method === "POST") {
    if (w.insert) return w.insert();
    const row = { id: "row-1", ...JSON.parse(String(init?.body)) };
    if (row.tier === "health" && !w.losesRows) health.push(row);
    // As the real database answers: rows come back only to a request that asks for them.
    const prefer = String(new Headers(init?.headers).get("Prefer"));
    return prefer.includes("return=representation") && !prefer.includes("return=minimal")
      ? json([row], 201)
      : new Response(null, { status: 201 });
  }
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
const writerCalls = (r: Run) => r.outbound.filter((o) => host(o.url) === "api.cloudflare.com");
/** Every AI host asked, other than the scene writer and the picture maker. */
const otherAi = (r: Run) => r.outbound.map((o) => host(o.url)).filter((h) => /openai|lovable|openrouter|googleapis|anthropic/.test(h));
const rows = (r: Run, table: string) =>
  r.outbound
    .filter((o) => o.url.includes(`/rest/v1/${table}`) && o.body)
    .map((o) => JSON.parse(o.body))
    .flat() as Array<Record<string, unknown>>;
const ANY_NAME = /Zephyrine|Quillon|Ottoline|Vasquine/i;

describe("R-KID-01: no name reaches Runware, and every picture is of the child", () => {
  const draw = async (distiller: World["distiller"], over: Record<string, unknown> = {}) => {
    const r = await run(await post(over), { distiller });
    return { r, body: JSON.parse(r.text) as { success: boolean; error?: string; scene?: string } };
  };
  const reader = (name: string, pageText: string) => ({ pageText, userInfo: { name, age: 7 } });
  /** Our own scene for the default page: fixed words and a setting from the list. */
  const FIXED = "the child hugging with a dragon, setting: tree";
  /** The same scene as the drawing model gets it: a sentence. */
  const sentenced = (scene: string) => `${scene[0].toUpperCase()}${scene.slice(1)}.`;
  /** A lone child is described once, and what they do finishes that same sentence. */
  const FIXED_DRAWN =
    /A small 7-year-old [^."]*, wearing a blue t-shirt, blue jeans and white sneakers, hugging with a dragon, setting: tree\./;
  const asked = (r: Run, ask = 0) => JSON.parse(writerCalls(r)[ask].body).messages as Array<{ content: string }>;

  it("the writer is told to put the child first and to show others by role and look", async () => {
    const { r } = await draw("The child hugs a friend beside a glowing egg");
    expect(asked(r)[0].content).toMatch(/it starts with "the child"/);
    expect(asked(r)[0].content).toMatch(/call each of the others by exactly their "who"/);
    expect(asked(r)[0].content).toMatch(/the exact words copied from the current page/);
    expect(asked(r)[0].content).toMatch(/only what the story itself says about them/);
    expect(asked(r)[0].content).toMatch(/Never write a name or nickname anywhere except in "who" and "action"/);
    expect(writerCalls(r)[0].body).not.toMatch(/Zephyrine/);
  });

  it.each([
    ["a sibling's name from the page", `The child hugs ${SIBLING} beside a glowing egg`, SIBLING],
    ["a surname from the page", "The child waves at Vasquine under an oak tree", "Vasquine"],
    ["a possessive name", `The child holds ${SIBLING}’s glowing egg`, SIBLING],
    ["a name in lower case", "The child hugs quillon beside a glowing egg", "quillon"],
    ["a short name in lower case", "The child runs up a hill with bo", "bo"],
    ["the child's own name", `The child ${CHILD} builds a tall tower of blocks`, CHILD],
    ["a name the writer made up", "The child waves to Tom under an oak tree", "Tom"],
    ["a nickname", "The child called Zephy runs up the hill", "Zephy"],
    ["a friend called Lizzie", "The child runs up a hill with Lizzie", "Lizzie"],
    ["a brother called T.J.", "The child and T.J. run up a hill", "T\\.J"],
    ["Will, beside the word will", "The child and Will watch as they build", "Will"],
    ["Mark", "The child and Mark draw a red kite", "Mark"],
    ["Hope", "The child and Hope sit under a tree", "Hope"],
    ["Rosa", "The child hugs Rosa by the door", "Rosa"],
    ["a name with its accent", "The child hides from Zoë behind a tree", "Zoë"],
  ])("%s: asked once more, then our own scene is drawn", async (_l, scene, name) => {
    const { r, body } = await draw(scene);
    expect(writerCalls(r)).toHaveLength(2);
    expect(body).toMatchObject({ success: true, scene: FIXED });
    expect(runwareCalls(r)).toHaveLength(1);
    expect(runwareCalls(r)[0].body).toMatch(FIXED_DRAWN);
    expect(runwareCalls(r)[0].body.match(/7-year-old/g)).toHaveLength(1);
    expect(runwareCalls(r)[0].body).not.toMatch(new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, "iu"));
    // The second ask points at the words by position and repeats none of them.
    expect(asked(r, 1)[0].content).toMatch(/words number \d/);
    expect(asked(r, 1)[0].content).not.toMatch(new RegExp(`(?<![\\p{L}])${name}(?![\\p{L}])`, "u"));
    expect(rows(r, "image_generation_debug")[0].context).toMatchObject({ sceneSource: "code", sceneFault: "scene-words-refused" });
  });

  it.each(["An", "Rose"])("%s, a name that is also an everyday word, leaves only as that word", async (name) => {
    const { r, body } = await draw(`The child holds ${name} apple under a tree`);
    expect(body.scene).toBe(`the child holds ${name.toLowerCase()} apple under a tree`);
    expect(runwareCalls(r)[0].body).not.toContain(`${name} apple`);
  });

  it("a sentence that leaves the child out is not used", async () => {
    const { r, body } = await draw("A small brown bear holds a red kite");
    expect(writerCalls(r)).toHaveLength(2);
    expect(asked(r, 1)[0].content).toContain('did not say what "the child" is doing');
    expect(body).toMatchObject({ success: true, scene: FIXED });
  });

  it("a second answer that passes is the scene, in lower case", async () => {
    const { r, body } = await draw([`The child hugs ${SIBLING}`, "The child and an older brother hug beside a glowing egg"]);
    expect(writerCalls(r)).toHaveLength(2);
    expect(body.scene).toBe("the child and an older brother hug beside a glowing egg");
    expect(runwareCalls(r)[0].body).toContain(sentenced(body.scene!));
    expect(runwareCalls(r)[0].body).not.toMatch(ANY_NAME);
    expect(rows(r, "image_generation_debug")[0].context).toMatchObject({ sceneSource: "ai" });
  });

  it("a writer that fails once is asked again, and the page still gets its picture", async () => {
    const { r, body } = await draw([null as unknown as string, "The child runs up a big hill"]);
    expect(writerCalls(r)).toHaveLength(2);
    expect(body).toMatchObject({ success: true, scene: "the child runs up a big hill" });
    expect(runwareCalls(r)).toHaveLength(1);
  });

  it("a name in one part of the answer empties that part and keeps the rest of the page", async () => {
    const reply = JSON.stringify({
      action: `The child flies a red kite with ${SIBLING}`,
      place: "a green hill with two trees",
      // Not in the cast, so nothing can stand for this name: the whole part is dropped.
      objects: `${FRIEND}’s red kite`,
      cast: [{ who: SIBLING, kind: "boy", count: 1, on_page: SIBLING, clothes: `${SIBLING}'s green coat` }],
    });
    const { r, body } = await draw([reply, reply]);
    expect(writerCalls(r)).toHaveLength(2);
    expect(body.scene).toBe("the child flies a red kite with the boy; place: a green hill with two trees");
    expect(runwareCalls(r)[0].body).toContain("Place: A green hill with two trees.");
    expect(runwareCalls(r)[0].body).toContain("There are exactly two people in this picture");
    expect(runwareCalls(r)[0].body).not.toMatch(ANY_NAME);
  });

  it("the story so far is read by the scene writer and never reaches the drawing model", async () => {
    const { r } = await draw("The child hugs a soft bear in bed", { storySoFar: "Once a purple lighthouse blinked." });
    expect(asked(r)[1].content).toContain("Story so far:\nOnce a purple lighthouse blinked.");
    expect(runwareCalls(r)[0].body).not.toContain("lighthouse");
  });

  it("what the page says the child wears is what the picture asks for", async () => {
    const reply = JSON.stringify({ action: "The child hugs a soft bear in bed", outfit: "green pajamas with white stars" });
    const { r } = await draw(reply);
    expect(runwareCalls(r)[0].body).toContain("wearing green pajamas with white stars, hugs a soft bear in bed.");
    expect(runwareCalls(r)[0].body).not.toContain("t-shirt");
  });

  it("the stand-in the writer was given is the child", async () => {
    const { r, body } = await draw("Kiki builds a tall tower of blocks");
    expect(writerCalls(r)).toHaveLength(1);
    expect(body.scene).toBe("the child builds a tall tower of blocks");
  });

  it.each([
    ["J.J.", "J.J. ran to the big hill and J.J. laughed."],
    ["Bo Li", "Bo Li ran to the big hill and Bo Li laughed."],
    ["Li-Na", "Li-Na ran to the big hill and Li-Na laughed."],
  ])("the reader's own name %s is kept from the scene writer, as before", async (name, pageText) => {
    const { r, body } = await draw("The child runs up a big hill", reader(name, pageText));
    const sent = asked(r)[1].content;
    expect(sent).toContain("ran to the big hill");
    expect(sent).not.toMatch(/J\.J\.|\bBo\b|\bLi\b|Li-Na/);
    expect(body).toMatchObject({ success: true, scene: "the child runs up a big hill" });
  });

  it("a page in another language still gets the child's picture", async () => {
    const pageText = `${CHILD} y ${SIBLING} corren por la colina verde.`;
    const { r, body } = await draw(`The child y ${SIBLING} corren por la colina`, reader(CHILD, pageText));
    expect(body).toMatchObject({ success: true, scene: "the child" });
    expect(runwareCalls(r)[0].body).not.toMatch(ANY_NAME);
  });

  const noPicture = (r: Run, body: { success: boolean; error?: string }, reason: string) => {
    expect(r.response.status).toBe(200);
    expect(body).toEqual({ success: false, error: reason });
    expect(runwareCalls(r)).toEqual([]);
    expect(otherAi(r)).toEqual([]);
    expect(rows(r, "image_generation_debug")[0]).toMatchObject({ status: "failure", failure_reason: reason });
    expect(rows(r, "cost_tracking")).toEqual([]);
    expect(r.logs.join("\n")).not.toMatch(ANY_NAME);
  };

  it("scene writer down: the same writer is asked three times, then there is no picture and nobody else is asked", async () => {
    expect(edgeState().env.OPENAI_API_KEY).toBeTruthy();
    const { r, body } = await draw(null);
    expect(writerCalls(r)).toHaveLength(3);
    noPicture(r, body, "scene-writer-down");
  });

  it.each([
    ["an empty answer", ""],
    ["talk about the task", `As an AI I cannot describe ${SIBLING} in one sentence`],
    ["two lines", `The child hugs ${SIBLING}\nThe child waves at a dragon`],
  ])("%s: no picture, and nobody else is asked", async (_l, answer) => {
    const { r, body } = await draw(answer);
    noPicture(r, body, "scene-writer-bad-reply");
  });

  it("a writer that fails after its first words were refused makes no picture", async () => {
    const { r, body } = await draw([`The child hugs ${SIBLING}`, ""]);
    noPicture(r, body, "scene-writer-bad-reply");
  });

  it.each(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_WORKERS_AI_TOKEN"])("with no %s nothing is asked and there is no picture", async (secret) => {
    edgeState().env[secret] = "";
    const { r, body } = await draw("The child waves");
    expect(writerCalls(r)).toEqual([]);
    noPicture(r, body, "no-scene-writer-key");
  });

  it("the page goes to Workers AI directly, with the reader's name masked", async () => {
    const { r, body } = await draw("The child hugs a friend beside a glowing egg");
    expect(body.success).toBe(true);
    expect(writerCalls(r).map((o) => o.url)).toEqual(["https://api.cloudflare.com/client/v4/accounts/cf-account/ai/v1/chat/completions"]);
    expect(writerCalls(r)[0].body).toContain("glowing dragon egg");
    expect(writerCalls(r)[0].body).not.toMatch(/Zephyrine/);
    expect(otherAi(r)).toEqual([]);
  });

  it.each(["school", null])("a signed-in account on the lane %s sends its page nowhere", async (lane) => {
    edgeState().rpc = { paid_call_hit: null, institution_ai_lane: lane };
    const r = await run(await post({}, true), { distiller: "The child waves" });
    expect(JSON.parse(r.text)).toMatchObject({ success: false, skipped: "school-privacy" });
    // Only a lane that could not be read says so; the screen then keeps its usual picture.
    expect(JSON.parse(r.text).laneUnread).toBe(lane === null ? true : undefined);
    expect(writerCalls(r)).toEqual([]);
    expect(runwareCalls(r)).toEqual([]);
    expect(otherAi(r)).toEqual([]);
  });

  it("a page too short to describe gets our own scene", async () => {
    const { r, body } = await draw("The child waves", { pageText: "Go now." });
    expect(writerCalls(r)).toEqual([]);
    expect(body).toMatchObject({ success: true, scene: "the child" });
  });

  it("a favourite colour that is not one of ours is left out of the picture request", async () => {
    const { r } = await draw("The child waves under a tree", { userInfo: { name: CHILD, age: 7, favoriteColor: SIBLING } });
    expect(runwareCalls(r)[0].body).not.toMatch(ANY_NAME);
    const blue = await draw("The child waves under a tree", { userInfo: { name: CHILD, age: 7, favoriteColor: "Blue" } });
    expect(runwareCalls(blue.r)[0].body).toContain("wearing a blue t-shirt");
  });

  it("with no picture key, no text is sent anywhere", async () => {
    edgeState().env.RUNWARE_API_KEY = "";
    const { r, body } = await draw("The child waves");
    expect(body).toEqual({ success: false, error: "pictures-off" });
    expect(writerCalls(r)).toEqual([]);
    expect(runwareCalls(r)).toEqual([]);
    expect(rows(r, "image_generation_debug")[0]).toMatchObject({ status: "failure", failure_reason: "pictures-off" });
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
    ["the only tries were turned away while pictures were off", { recent: failed("pictures-off", 6) }],
    ["one failure sits among today's successes", { recent: [...failed("provider-slow"), ...rowsOf("success")] }],
    ["stories were made and pictures were tried", { recent: rowsOf("success"), stories: [{ id: "s1" }] }],
  ] as Array<[string, World]>)("stays healthy when %s", async (_l, world) => {
    expect((await health({ runware: good, ...world })).body).toMatchObject({ success: true, provider: "ok" });
  });

  it.each([
    ["the only picture today failed at the scene writer", failed("scene-writer-down", 1)],
    ["both pictures today failed", failed("scene-writer-bad-reply", 2)],
    ["the last five over a fortnight all failed", failed("scene-writer-down", 5, 3)],
    ["the newest ten hold no success, whatever the reasons", [...failed("provider-slow", 5, 3), ...failed("page-too-short", 5, 3)]],
  ])("goes red when %s", async (_l, recent) => {
    expect((await health({ runware: good, recent })).body).toMatchObject({ success: false, provider: "recent-pictures-failed" });
  });

  /** The newest pictures: how many used our own scene, then how many the writer's. */
  const drawn = (code: number, ai: number) =>
    [...Array(code).fill("code"), ...Array(ai).fill("ai")].map((sceneSource) => ({ status: "success", context: { sceneSource } }));

  it.each([
    ["most of ten", drawn(6, 4), "6 of 10"],
    ["all of the newest twenty, however good the older ones were", [...drawn(20, 0), ...drawn(0, 30)], "20 of 20"],
  ])("goes red when our own scene was used for %s", async (_l, recent, fixedScenes) => {
    expect((await health({ runware: good, recent })).body).toMatchObject({ success: false, provider: "scene-writer-failing", fixedScenes });
  });

  it.each([
    ["half of ten", drawn(5, 5), "5 of 10"],
    ["all of nine", drawn(9, 0), "9 of 9"],
    ["one of many", drawn(1, 30), "1 of 20"],
  ])("stays healthy and reports the share when our own scene was used for %s", async (_l, recent, fixedScenes) => {
    expect((await health({ runware: good, recent })).body).toMatchObject({ success: true, provider: "ok", fixedScenes });
  });

  it("with no key and the switch last set to off, pictures are off on purpose", async () => {
    // Pictures made before the switch-off are still in the log; they do not make it a lost key.
    const { r, body } = await health({ recent: rowsOf("success") }, { RUNWARE_API_KEY: "", STORY_PICTURES: "off" });
    expect(body).toMatchObject({ success: true, status: "healthy", provider: "off" });
    expect(runwareCalls(r)).toEqual([]);
  });

  it("with the switch on and no key, the key is missing", async () => {
    const { body } = await health({}, { RUNWARE_API_KEY: "", STORY_PICTURES: "on" });
    expect(body).toMatchObject({ success: false, provider: "no-key" });
  });

  it.each<[string, string | undefined | Error]>([
    ["missing", undefined],
    ["empty", ""],
    ["off", "off"],
    ["On", "On"],
    ["something else", "yes"],
    ["unreadable", new Error("env read refused")],
  ])("with a key and the switch %s, no picture is made and the check says off", async (_l, value) => {
    const set = () => Object.defineProperty(edgeState().env, "STORY_PICTURES", {
      configurable: true, enumerable: false,
      get: () => { if (value instanceof Error) throw value; return value; },
    });
    set();
    const checked = await health({ runware: good });
    expect(checked.body).toMatchObject({ success: true, provider: "off" });
    expect(runwareCalls(checked.r)).toEqual([]);
    const r = await run(await post({}), { distiller: "The child runs up a hill" });
    expect(JSON.parse(r.text)).toMatchObject({ success: false, error: "pictures-off" });
    expect(runwareCalls(r)).toEqual([]);
    expect(writerCalls(r)).toEqual([]);
  });

  it("goes red when the counter that limits pictures is down", async () => {
    edgeState().rpc = { paid_call_hit: new Error("connection refused") };
    expect((await health({ runware: good })).body).toMatchObject({ success: false, provider: "counter-down" });
  });

  it("goes red when a picture record is refused", async () => {
    const { r, body } = await health({ runware: good, insert: () => json({ code: "23502", message: "null value" }, 400) });
    expect(body).toMatchObject({ success: false, provider: "records-not-written" });
    expect(r.logs.join("\n")).toMatch(/Health probe row not written: 23502 null value/);
  });

  it("goes red when stories were made and no picture was recorded", async () => {
    const { body } = await health({ runware: good, recent: [], stories: [{ id: "s1" }] });
    expect(body).toMatchObject({ success: false, provider: "no-picture-records" });
  });

  it("says records-unreadable when it cannot tell whether stories were made", async () => {
    const { body } = await health({ runware: good, stories: new Error("statement timeout") });
    expect(body).toMatchObject({ success: false, provider: "records-unreadable" });
  });

  it("goes red when a picture record is accepted and then is not there", async () => {
    const { body } = await health({ runware: good, losesRows: true });
    expect(body).toMatchObject({ success: false, provider: "records-not-written" });
  });

  it("says records-unreadable, and still removes its row, when the row cannot be read back", async () => {
    const { r, body } = await health({ runware: good, readBackFails: true });
    expect(body).toMatchObject({ success: false, provider: "records-unreadable" });
    expect(r.outbound.filter((o) => o.method === "DELETE")).toHaveLength(1);
  });

  it("removes its own test row and leaves test rows out of the tries it judges", async () => {
    const { r } = await health({ runware: good });
    const tries = r.outbound.find((o) => o.url.includes("image_generation_debug") && o.method === "GET" && o.url.includes("tier="))!;
    expect(decodeURIComponent(tries.url)).toContain("tier=neq.health");
    const written = rows(r, "image_generation_debug").find((row) => row.tier === "health")!;
    expect(written.session_id).toMatch(/^health-check-[0-9a-f-]{36}$/);
    expect(decodeURIComponent(r.outbound.find((o) => o.method === "DELETE")!.url)).toContain(`session_id=eq.${written.session_id}`);
  });

  it.each([
    ["Runware refuses the key", { runware: () => json({ errors: [{ code: "invalidApiKey", message: "no" }] }, 401) }, "bad-key"],
    ["the account is empty", { runware: account(0) }, "out-of-credit"],
    ["the last pictures tried all failed", { runware: good, recent: rowsOf("failure", "failure", "failure") }, "recent-pictures-failed"],
    ["its own records cannot be read", { runware: good, recent: new Error("statement timeout") }, "records-unreadable"],
  ] as Array<[string, World, string]>)("says success:false when %s", async (_l, world, reason) => {
    expect((await health(world)).body).toMatchObject({ success: false, status: "unhealthy", provider: reason });
  });

  it.each(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_WORKERS_AI_TOKEN"])("says success:false with no %s, since no picture could be made", async (secret) => {
    expect((await health({ runware: good }, { [secret]: "" })).body).toMatchObject({ success: false, provider: "no-scene-writer-key", hasSceneWriterKey: false });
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
  const scene = "The child builds a tower of blocks in a bright room";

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

  it("a refused write is said out loud, not swallowed", async () => {
    const r = await run(await post(), { distiller: scene, insert: () => json({ code: "23502", message: "null value" }, 400) });
    expect(r.logs.join("\n")).toMatch(/image_generation_debug row not written: 23502 null value/);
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

describe("the admin tools obey the picture switch", () => {
  beforeEach(() => {
    edgeState().env.ADMIN_USER_IDS = "admin-1";
    edgeState().userIdFor = () => "admin-1";
  });
  const asAdmin = (fn: string, body?: unknown) =>
    new Request(`https://project.supabase.test/functions/v1/${fn}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${tokenFor("authenticated", "admin-1")}` },
      body: body ? JSON.stringify(body) : undefined,
    });

  it.each([["off", 503], ["on", 200]])("prompt-studio with the switch %s answers %i to an admin", async (value, status) => {
    edgeState().env.STORY_PICTURES = value;
    const r = await runFunction("prompt-studio", asAdmin("prompt-studio", {}), "routed", route({}));
    expect(r.response.status).toBe(status);
  });

  it.each([["off", 0], ["on", 1]])("the picture diagnostic with the switch %s makes %i Runware calls", async (value, calls) => {
    edgeState().env.STORY_PICTURES = value;
    const r = await runFunction("system-diagnostics", asAdmin("system-diagnostics?operation=runware-diagnostic"), "routed", route({ runware: account(12.5) }));
    expect(runwareCalls(r), r.text.slice(0, 400) + r.logs.join(" ").slice(0, 600)).toHaveLength(calls);
    // The diagnostic asks for the model a reader's picture is drawn with, not an older one.
    for (const call of runwareCalls(r)) expect(call.body).toContain('"model":"runware:400@6"');
  });
});
