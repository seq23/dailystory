// server follows docs/PRICING.md for voice and story count: written pages of a free
// account's stories, tested at the story function's own door (./harness.ts). All accounts
// here are invented.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { edgeState } from "./state";
import { ENV, isAiUrl, runFunction, tokenFor, type Run } from "./harness";
import { GUEST_PASS_HEADER, issueGuestPass } from "../../../supabase/functions/_shared/paidCallGuard";
import { FREE_PAGES_PER_ACCOUNT, FREE_PAGES_PER_STORY } from "../../../supabase/functions/_shared/freeStoryRules";

const USER_TOKEN = tokenFor("authenticated", "user-1");
const LATER = "2999-01-01T00:00:00Z";
const STORY_SO_FAR = "The little fox walks to a big tree. A bird sits on a low branch.";
const PAGE = "The fox and the bird walk home. The sun is low and warm. They sit by the door and rest. The bird sings a soft song. The fox is safe and calm. It was a good day for them all.";
const GROUP_PAGE = `${Array.from({ length: 29 }, () => "word").join(" ")} end.`;
const GROUP_STORY = `TITLE: The Crew\n${Array.from({ length: 8 }, () => GROUP_PAGE).join("\n***\n")}`;

/** Written pages by story, standing in for public.free_story_pages. */
let pages: Record<string, number> = {};
let taken: string[] = [];
let givenBack: string[] = [];
type Take = { p_user: string; p_story: string; p_story_max: number; p_total_max: number };
const take = (args: unknown) => {
  const a = args as Take;
  taken.push(a.p_story);
  const total = Object.values(pages).reduce((sum, n) => sum + n, 0);
  if (total >= a.p_total_max || (pages[a.p_story] ?? 0) >= a.p_story_max) return false;
  pages[a.p_story] = (pages[a.p_story] ?? 0) + 1;
  return true;
};
const giveBack = (args: unknown) => {
  const a = args as Take;
  givenBack.push(a.p_story);
  pages[a.p_story] -= 1;
  return null;
};

beforeEach(() => {
  pages = {};
  taken = [];
  givenBack = [];
  const s = edgeState();
  s.env = { ...ENV };
  s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
  s.rpc = { paid_call_hit: null, institution_ai_lane: "family", free_story_page_take: take, free_story_page_give_back: giveBack };
  s.tables = { subscribers: [] };
  s.tableErrors = {};
  s.appMetadata = {};
  s.updateUserError = undefined;
});
afterEach(() => vi.unstubAllGlobals());

const used = (n: number) => {
  edgeState().appMetadata = { free_story_keys: ["story-a", "story-b", "story-c"].slice(0, n) };
};
const counted = () => (edgeState().appMetadata?.free_story_keys ?? []) as string[];

const answer = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { "Content-Type": "application/json" } });
const writes = (content: string) => (url: string) => (isAiUrl(url) ? answer(content) : undefined);
const down = (url: string) => (isAiUrl(url) ? new Response("down", { status: 503 }) : undefined);

const post = (body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${USER_TOKEN}` }) =>
  new Request("https://project.supabase.test/functions/v1/generate-adaptive-story", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const bundle = {
  storyContent: "Write about a fox and a bird.",
  systemSettings: { gradeLevel: 1, complianceTarget: 0.8 },
  userInfo: { name: "Pip", age: 6, grade: "1", readingGrade: "1", difficultyLevel: "beginner" },
};
const firstPage = (config: Record<string, unknown> = {}) => ({ bundle, config: { sessionType: "free", pageNumber: 1, difficulty: "beginner", ...config } });
const laterPage = (config: Record<string, unknown> = {}) => firstPage({ pageNumber: 4, existingStory: STORY_SO_FAR, ...config });

const run = (body: unknown, route = writes(PAGE), headers?: Record<string, string>) =>
  runFunction("generate-adaptive-story", post(body, headers), "routed", route);
const asked = (r: Run) => r.outbound.filter((o) => isAiUrl(o.url));
const json = (r: Run) => JSON.parse(r.text) as Record<string, unknown>;
const written = (r: Run) => {
  expect(r.response.status, r.text.slice(0, 200)).toBe(200);
  expect(json(r).success).toBe(true);
};
const paywall = (r: Run) => {
  expect(r.response.status).toBe(402);
  expect(json(r)).toMatchObject({ success: false, code: "FREE_LIMIT_REACHED" });
  expect(asked(r)).toEqual([]);
};

describe("a free account's written pages", () => {
  it.each([0, 2])("with %i stories used, a new story is written and one page is kept", async (n) => {
    used(n);
    written(await run(firstPage({ sessionId: "new-one" })));
    expect(counted()).toHaveLength(n + 1);
    expect(taken).toEqual([counted()[n]]);
    expect(pages[counted()[n]]).toBe(1);
    expect(givenBack).toEqual([]);
  }, 30_000);

  it("with 3 stories used, a new story gets the paywall and no page is taken", async () => {
    used(3);
    paywall(await run(firstPage({ sessionId: "a-fourth" })));
    expect(taken).toEqual([]);
  }, 30_000);

  it.each([
    ["a later page", laterPage()],
    ["a repair", firstPage({ sessionType: "repair" })],
    ["a page said to continue a story", firstPage({ existingStory: STORY_SO_FAR })],
    ["a later page from an older tab that sends no id", laterPage({ sessionId: undefined })],
  ])("%s is written and counted against the current story", async (_name, body) => {
    used(3);
    written(await run(body));
    expect(taken).toEqual(["story-c"]);
    expect(pages["story-c"]).toBe(1);
  }, 30_000);

  it("a later page on an account with no counted story is counted too", async () => {
    written(await run(laterPage()));
    expect(pages).toEqual({ none: 1 });
  }, 30_000);

  it("a new story from an older tab that sends no id is counted and written", async () => {
    used(1);
    written(await run(firstPage()));
    expect(counted()).toHaveLength(2);
    expect(pages[counted()[1]]).toBe(1);
  }, 30_000);

  it("the last page under a story's ceiling is written; the next one gets the paywall", async () => {
    used(1);
    pages = { "story-a": FREE_PAGES_PER_STORY - 1 };
    written(await run(laterPage()));
    paywall(await run(laterPage()));
    expect(pages["story-a"]).toBe(FREE_PAGES_PER_STORY);
  }, 30_000);

  it("at the account's ceiling across stories, the paywall", async () => {
    used(3);
    pages = { "story-a": FREE_PAGES_PER_ACCOUNT - 1, "story-c": 1 };
    paywall(await run(laterPage()));
  }, 30_000);

  it("the ceiling is far above an ordinary story", () => {
    expect(FREE_PAGES_PER_STORY).toBe(60);
    expect(FREE_PAGES_PER_ACCOUNT).toBe(180);
  });

  it("a call that writes no page does not use one up", async () => {
    used(1);
    pages = { "story-a": 5 };
    const r = await run(laterPage(), down);
    expect(json(r).success).toBe(false);
    expect(givenBack).toEqual(["story-a"]);
    expect(pages["story-a"]).toBe(5);
  }, 60_000);

  it.each([
    ["fails", new Error("count is down")],
    ["answers nothing", null],
  ])("when the page count %s, a free account is refused and no model is asked", async (_name, reply) => {
    used(1);
    edgeState().rpc.free_story_page_take = reply;
    const r = await run(laterPage());
    expect(r.response.status).toBe(503);
    expect(json(r)).toMatchObject({ code: "RATE_CHECK_UNAVAILABLE" });
    expect(asked(r)).toEqual([]);
  }, 30_000);
});

describe("accounts outside the page count", () => {
  const untouched = async (r: Run) => {
    written(r);
    expect(taken).toEqual([]);
    expect(givenBack).toEqual([]);
  };

  it.each([
    ["a subscription", { subscribed: true, subscription_end: LATER }],
    ["a trial, a HOMESCHOOL15 sign-up included", { subscribed: true, subscription_end: new Date(Date.now() + 86_400_000).toISOString() }],
    ["a Premium override", { subscribed: false, override_premium: true, override_end: LATER }],
    ["an override with no end", { override_premium: true, override_end: null }],
  ])("%s never touches it", async (_name, row) => {
    edgeState().tables = { subscribers: [row] };
    used(3);
    pages = { "story-c": FREE_PAGES_PER_STORY };
    await untouched(await run(laterPage()));
  }, 30_000);

  it("a linked or school account never touches it", async () => {
    edgeState().rpc.institution_ai_lane = "school";
    used(3);
    pages = { "story-c": FREE_PAGES_PER_STORY };
    await untouched(await run(laterPage()));
  }, 30_000);

  it("a guest never touches it", async () => {
    const { pass } = await issueGuestPass(ENV.SUPABASE_SERVICE_ROLE_KEY);
    await untouched(await run(firstPage(), writes(PAGE), { Authorization: `Bearer ${ENV.SUPABASE_ANON_KEY}`, [GUEST_PASS_HEADER]: pass }));
  }, 30_000);
});

describe("Read to a group on a free account", () => {
  const group = { group: { topic: "ocean", level: "3" }, config: { sessionId: "11111111-2222-3333-4444-555555555555" } };

  it("a story that comes out keeps one page", async () => {
    written(await run(group, writes(GROUP_STORY)));
    expect(pages[counted()[0]]).toBe(1);
    expect(givenBack).toEqual([]);
  }, 30_000);

  it("a story that does not come out keeps none", async () => {
    const r = await run(group, down);
    expect(r.response.status).toBe(503);
    expect(givenBack).toEqual([counted()[0]]);
    expect(pages[counted()[0]]).toBe(0);
  }, 60_000);

  it("at the ceiling, the paywall", async () => {
    used(1);
    pages = { "story-a": FREE_PAGES_PER_ACCOUNT };
    paywall(await run(group, writes(GROUP_STORY)));
  }, 30_000);
});

// The database step itself: read here as text, not run (no Postgres in the tests).
describe("the page count's migration", () => {
  const sql = readFileSync("supabase/migrations/20261224120000_free_story_page_ceiling.sql", "utf8");

  it("only the server can read or write it", () => {
    expect(sql).toContain("alter table public.free_story_pages enable row level security;");
    expect(sql).toContain("revoke all on public.free_story_pages from anon, authenticated;");
    expect(sql).not.toMatch(/create policy/i);
    for (const fn of ["free_story_page_take(uuid, text, integer, integer)", "free_story_page_give_back(uuid, text)"]) {
      expect(sql).toContain(`revoke all on function public.${fn} from public, anon, authenticated;`);
      expect(sql).toContain(`grant execute on function public.${fn} to service_role;`);
    }
  });

  it("a page is taken in one step, one account at a time", () => {
    const body = sql.slice(sql.indexOf("free_story_page_take"), sql.indexOf("free_story_page_give_back(p_user uuid"));
    const lock = body.indexOf("perform pg_advisory_xact_lock(");
    expect(lock).toBeGreaterThan(0);
    expect(body.indexOf("select coalesce(sum(pages), 0)")).toBeGreaterThan(lock);
    expect(body.indexOf("insert into public.free_story_pages")).toBeGreaterThan(lock);
  });

  it("changes nothing that exists", () => {
    expect(sql).not.toMatch(/\b(drop|truncate|delete from|alter column)\b/i);
  });
});
