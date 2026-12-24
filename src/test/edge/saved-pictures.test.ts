// A saved story keeps its own pictures (Premium): copied into private storage, opened again
// without drawing anything, and gone with the story or the account.
// Real path: story-pictures, delete-user-account and export-user-data, run as deployed
// (./harness.ts) over the storage stub in ./stub-supabase.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor, type Run } from "./harness";

const ONE = "11111111-1111-1111-1111-111111111111";
const TWO = "22222222-2222-2222-2222-222222222222";
const TOKEN_ONE = tokenFor("authenticated", ONE);
const TOKEN_TWO = tokenFor("authenticated", TWO);
const STORY = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const OTHER = "ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee";
const PAGES = ["A fox finds a kite.", "The kite flies over the hill.", "The fox goes home."];
const DRAWN = (n: number) => `https://im.runware.ai/image/ws/0.5/ii/${n}.webp`;
const PICTURES = [0, 1, 2].map((page) => ({ page, url: DRAWN(page) }));
const row = (id: string, user: string, pages = PAGES) => ({ id, user_id: user, content: { segments: pages.map((text) => ({ text })) } });

/** What the drawing service's file host answers. */
let host: (url: string, init?: RequestInit) => Response | Promise<Response>;
let asked: { url: string; init?: RequestInit }[];
const picture = (bytes = 4, type = "image/webp") => new Response(new Uint8Array(bytes).fill(7), { status: 200, headers: { "Content-Type": type } });

beforeEach(() => {
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === TOKEN_ONE ? ONE : t === TOKEN_TWO ? TWO : null);
  s.emailFor = () => "parent@example.test";
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family" };
  s.tables = {
    subscribers: [{ subscribed: true, subscription_end: "2999-01-01T00:00:00Z" }],
    saved_stories: [row(STORY, ONE), row(OTHER, TWO)],
  };
  s.tableErrors = {};
  s.writes = [];
  s.storage = {};
  s.storageErrors = {};
  s.removeIsIgnored = false;
  s.onRemove = undefined;
  s.deletedUsers = [];
  s.getUserError = undefined;
  s.deleteUserError = undefined;
  host = () => picture();
  asked = [];
});
afterEach(() => vi.unstubAllGlobals());

const call = (name: string, body: unknown, token: string | null = TOKEN_ONE) =>
  runFunction(
    name,
    new Request(`https://project.supabase.test/functions/v1/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }),
    "fail",
    async (url, init) => {
      if (!/runware|evil/.test(url)) return undefined;
      asked.push({ url, init });
      return host(url, init);
    },
  );
const pictures = (action: string, extra: Record<string, unknown> = {}, token: string | null = TOKEN_ONE) =>
  call("story-pictures", { action, storyId: STORY, ...extra }, token);
const keep = (list: unknown[] = PICTURES, token: string | null = TOKEN_ONE) => pictures("keep", { pictures: list }, token);
const answer = (r: Run) => JSON.parse(r.text);
const files = () => Object.keys(edgeState().storage!).sort();
const filesOf = (user: string) => files().filter((f) => f.startsWith(`story-pictures/${user}/`));
const storyDeletes = () => (edgeState().writes ?? []).filter((w) => w.table === "saved_stories" && w.op === "delete");
/** Another account's kept pictures, which nothing done here may touch. */
const theirs = `story-pictures/${TWO}/${OTHER}-0-0123456789ab.webp`;
const seedTheirs = () => (edgeState().storage![theirs] = new Uint8Array([1]));

describe("keeping a saved story's pictures", () => {
  it("copies each one into this account's private folder and draws nothing", async () => {
    const r = await keep();
    expect(r.response.status).toBe(200);
    expect(answer(r)).toEqual({ kept: [0, 1, 2] });
    expect(filesOf(ONE)).toHaveLength(3);
    expect(filesOf(ONE)[0]).toMatch(new RegExp(`^story-pictures/${ONE}/${STORY}-0-[0-9a-f]{12}$`));
    expect(r.outbound.filter((o) => /api\.runware\.ai|api\.cloudflare\.com/.test(o.url))).toEqual([]);
  });

  it.each([
    ["another site", "https://evil.test/a.webp"],
    ["a look-alike site", "https://im.runware.ai.evil.test/a.webp"],
    ["no encryption", "http://im.runware.ai/a.webp"],
    ["another port", "https://im.runware.ai:8443/a.webp"],
    ["a sign-in in the address", "https://user:pass@im.runware.ai/a.webp"],
    ["not an address", "data:image/png;base64,AAAA"],
  ])("fetches nothing from %s", async (_what, url) => {
    const r = await keep([{ page: 0, url }]);
    expect(answer(r)).toEqual({ kept: [] });
    expect(asked).toEqual([]);
    expect(files()).toEqual([]);
  });

  it("never follows the file host somewhere else", async () => {
    await keep([PICTURES[0]]);
    expect(asked[0].init?.redirect).toBe("error");
  });

  it("keeps nothing for a page the story does not have", async () => {
    const r = await keep([{ page: 3, url: DRAWN(3) }, { page: -1, url: DRAWN(4) }, { page: "0", url: DRAWN(0) }]);
    expect(answer(r)).toEqual({ kept: [] });
    expect(asked).toEqual([]);
  });

  it.each([
    ["is not a picture", () => picture(4, "text/html")],
    ["is too large", () => picture(5 * 1024 * 1024 + 1)],
    ["is empty", () => picture(0)],
    ["is gone", () => new Response("gone", { status: 404 })],
  ])("does not claim a picture whose file %s", async (_what, reply) => {
    host = (url) => (url === DRAWN(1) ? reply() : picture());
    expect(answer(await keep())).toEqual({ kept: [0, 2] });
    expect(filesOf(ONE)).toHaveLength(2);
  });

  it("does not claim a picture that storage refused", async () => {
    edgeState().storageErrors = { upload: 1 };
    const kept: number[] = answer(await keep()).kept;
    expect(kept).toHaveLength(2);
    expect(filesOf(ONE)).toHaveLength(2);
  });

  it("claims none while storage is down", async () => {
    edgeState().storageErrors = { upload: Infinity };
    expect(answer(await keep())).toEqual({ kept: [] });
  });

  it("is Premium: a free account gets a plain refusal and nothing is copied", async () => {
    edgeState().tables.subscribers = [];
    const r = await keep();
    expect(r.response.status).toBe(402);
    expect(answer(r).code).toBe("PICTURES_NOT_IN_PLAN");
    expect(asked).toEqual([]);
    expect(files()).toEqual([]);
  });

  it("counts a school account as Premium", async () => {
    edgeState().tables.subscribers = [];
    edgeState().rpc.institution_ai_lane = "school";
    expect(answer(await keep())).toEqual({ kept: [0, 1, 2] });
  });

  it("does not take a plan it cannot read as a yes", async () => {
    edgeState().tableErrors = { subscribers: "database unavailable" };
    edgeState().rpc.institution_ai_lane = new Error("database unavailable");
    expect((await keep()).response.status).toBe(402);
    expect(files()).toEqual([]);
  });

  it("keeps nothing of a story deleted while its pictures were being copied", async () => {
    host = () => {
      edgeState().tables.saved_stories = [];
      return picture();
    };
    const r = await keep();
    expect(r.response.status).toBe(404);
    expect(files()).toEqual([]);
  });
});

describe("opening a saved story's pictures", () => {
  it("hands back links to the stored files and draws or fetches nothing", async () => {
    await keep();
    asked = [];
    const r = await pictures("open");
    const list: { page: number; url: string }[] = answer(r).pictures;
    expect(list.map((p) => p.page)).toEqual([0, 1, 2]);
    expect(list[0].url).toContain(`/sign/story-pictures/${ONE}/${STORY}-0-`);
    expect(asked).toEqual([]);
    expect(r.outbound.filter((o) => /runware|api\.cloudflare\.com/.test(o.url))).toEqual([]);
  });

  it("still works for an account whose Premium has ended", async () => {
    await keep();
    edgeState().tables.subscribers = [];
    expect(answer(await pictures("open")).pictures).toHaveLength(3);
  });

  it("never shows a picture beside words it was not saved with", async () => {
    await keep();
    edgeState().tables.saved_stories = [row(STORY, ONE, [PAGES[0], "The kite is now a boat.", PAGES[2]])];
    expect(answer(await pictures("open")).pictures.map((p: { page: number }) => p.page)).toEqual([0, 2]);
  });

  it.each([
    ["storage cannot be listed", () => (edgeState().storageErrors = { list: Infinity })],
    ["links cannot be made", () => (edgeState().storageErrors = { sign: Infinity })],
    ["the story cannot be read", () => (edgeState().tableErrors = { saved_stories: "database unavailable" })],
  ])("says so, and does not answer 'no pictures', when %s", async (_what, broken) => {
    await keep();
    broken();
    expect((await pictures("open")).response.status).toBe(503);
  });
});

describe("another account and a signed-out caller", () => {
  it.each(["keep", "open", "delete"])("cannot %s this story", async (action) => {
    await keep();
    asked = [];
    const before = files();
    const r = await pictures(action, { pictures: PICTURES, userId: ONE }, TOKEN_TWO);
    expect(r.response.status).toBe(404);
    expect(files()).toEqual(before);
    expect(asked).toEqual([]);
    expect(storyDeletes()).toEqual([]);
  });

  it.each([null, ENV.SUPABASE_ANON_KEY])("is refused when not signed in (%s)", async (token) => {
    const r = await keep(PICTURES, token);
    expect(r.response.status).toBe(401);
    expect(files()).toEqual([]);
  });

  it("cannot reach a folder through a made-up story id", async () => {
    const r = await call("story-pictures", { action: "delete", storyId: `../${TWO}` });
    expect(r.response.status).toBe(400);
  });
});

describe("deleting a saved story", () => {
  it("removes its pictures, then the story, and nothing else", async () => {
    seedTheirs();
    edgeState().storage![`story-pictures/${ONE}/${OTHER}-0-0123456789ab`] = new Uint8Array([1]);
    await keep();
    const r = await pictures("delete");
    expect(answer(r)).toEqual({ deleted: true });
    expect(files()).toEqual([`story-pictures/${ONE}/${OTHER}-0-0123456789ab`, theirs].sort());
    expect(storyDeletes()).toHaveLength(1);
    expect(storyDeletes()[0].filters).toEqual([["id", STORY], ["user_id", ONE]]);
  });

  it.each([
    ["refuses the removal", () => (edgeState().storageErrors = { remove: Infinity })],
    ["says nothing and keeps the files", () => (edgeState().removeIsIgnored = true)],
    ["cannot be listed", () => (edgeState().storageErrors = { list: Infinity })],
  ])("keeps the story, to try again, when storage %s", async (_what, broken) => {
    await keep();
    broken();
    const r = await pictures("delete");
    expect(r.response.status).toBe(503);
    expect(storyDeletes()).toEqual([]);
  });
});

describe("the account's own delete and data copy", () => {
  it("deleting the account removes its pictures and no one else's", async () => {
    seedTheirs();
    await keep();
    const r = await call("delete-user-account", {});
    expect(answer(r).success).toBe(true);
    expect(files()).toEqual([theirs]);
  });

  it("an account whose pictures cannot be removed is not reported deleted", async () => {
    await keep();
    edgeState().storageErrors = { remove: Infinity };
    const r = await call("delete-user-account", {});
    expect(answer(r).success).toBe(false);
    expect(edgeState().deletedUsers).toEqual([]);
  });

  it("the data copy links every kept picture of this account only", async () => {
    seedTheirs();
    await keep();
    const r = await call("export-user-data", {});
    const list: { file: string; url: string }[] = answer(r).data.saved_story_pictures;
    expect(list).toHaveLength(3);
    expect(list.every((p) => p.url.includes(`/sign/story-pictures/${ONE}/`))).toBe(true);
  });

  it("the data copy says it could not read the pictures, never that there are none", async () => {
    await keep();
    edgeState().storageErrors = { list: Infinity };
    const r = await call("export-user-data", {});
    expect(r.response.status).toBe(200);
    expect(answer(r).data.saved_story_pictures).toBeNull();
  });
});
