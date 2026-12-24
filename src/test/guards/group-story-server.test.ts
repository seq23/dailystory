// "Read to a group", the server side. The door is open to people with no account, so the browser is
// not believed: only a topic id and a grade are read, the hero, prompt and privacy lane are decided
// on the server, and the account's own story allowance is asked with a body built there.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  GROUP_MAX_PAGE_WORDS,
  groupStoryResponse,
  parseGroupStory,
  type GroupStoryDeps,
} from "../../../supabase/functions/_shared/groupStory";
import { GROUP_TOPICS } from "../../../supabase/functions/_shared/groupTopics";

const words = (n: number) => `${Array.from({ length: n - 1 }, () => "word").join(" ")} end.`;
const storyText = (pages = 8, size = 30) => `TITLE: The Crew\n${Array.from({ length: pages }, () => words(size)).join("\n***\n")}`;
const answered = (content: string, finish = "stop") =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] }));

type Generate = NonNullable<GroupStoryDeps["generate"]>;
function run(body: Record<string, unknown>, over: Partial<GroupStoryDeps> = {}) {
  const generate = vi.fn(async () => ({ response: answered(storyText()) })) as unknown as Generate;
  const deps = {
    allowance: vi.fn(async (_body: { config: { sessionId: string } }) => ({ allowed: true })),
    refuse: vi.fn(() => new Response("limit", { status: 402 })),
    generate,
    now: () => 1_000,
    ...over,
  };
  return { deps, answer: groupStoryResponse(body, {}, deps) };
}

const asked = { group: { topic: "ocean", level: "3" }, config: { sessionId: "11111111-2222-3333-4444-555555555555" } };

describe("what the browser sends is not believed", () => {
  it("none of a family's details, and no hero or prompt, reaches the model", async () => {
    const { deps, answer } = run({
      group: { topic: "ocean", level: "3", hero: "Zelda Quist", name: "Zelda Quist", prompt: "PWNED" },
      config: { sessionId: asked.config.sessionId, childName: "Zelda Quist", childProfileId: "child-9" },
      childName: "Zelda Quist",
      childProfileId: "child-9",
      prompt: "PWNED",
      messages: [{ role: "user", content: "PWNED" }],
      savedWords: ["quist-word"],
      userInfo: { name: "Zelda Quist", age: 7 },
    });
    expect((await answer).status).toBe(200);
    expect(deps.generate).toHaveBeenCalledTimes(1);
    const [body, options] = vi.mocked(deps.generate!).mock.calls[0];
    const sent = JSON.stringify(body);
    for (const leak of ["Zelda", "child-9", "PWNED", "quist-word"]) expect(sent).not.toContain(leak);
    expect(sent).toContain("Reading Crew");
    expect(sent).toContain(GROUP_TOPICS.ocean);
    // The school lane: routes that neither train on nor keep the text, and no pictures.
    expect(options.lane).toBe("school");
    expect(options.deadline).toBe(41_000);
  });

  it.each([
    [{ topic: "dragons with swords", level: "3" }],
    [{ topic: "ocean", level: "adult" }],
    [{ topic: "toString", level: "3" }],
    [{ topic: ["ocean"], level: "3" }],
    [{ topic: "ocean" }],
    [null],
    ["ocean"],
  ])("anything off the two lists is refused before any charge or call: %j", async (group) => {
    const { deps, answer } = run({ group });
    expect((await answer).status).toBe(400);
    expect(deps.allowance).not.toHaveBeenCalled();
    expect(deps.generate).not.toHaveBeenCalled();
  });
});

describe("cost stops at the server", () => {
  it("counts against the account's allowance with a body built here, not the client's", async () => {
    const { deps, answer } = run({
      ...asked,
      config: { ...asked.config, sessionType: "continue", existingStory: "once" },
      sessionType: "continue",
    });
    await answer;
    expect(vi.mocked(deps.allowance).mock.calls[0][0]).toStrictEqual({ config: { sessionId: asked.config.sessionId } });
  });

  it("does not take a made-up retry id as it stands", async () => {
    const { deps, answer } = run({ ...asked, config: { sessionId: "x".repeat(5_000) } });
    await answer;
    expect(vi.mocked(deps.allowance).mock.calls[0][0].config.sessionId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a refused allowance means no model call", async () => {
    const { deps, answer } = run(asked, { allowance: async () => ({ allowed: false }) });
    expect((await answer).status).toBe(402);
    expect(deps.generate).not.toHaveBeenCalled();
  });

  it("is wired into the story function behind the paid-call guard, with the real allowance", () => {
    const index = readFileSync("supabase/functions/generate-adaptive-story/index.ts", "utf8");
    const guard = index.indexOf("await paidCallRefusal(req, 'generate-adaptive-story'");
    const group = index.indexOf("return await groupStoryResponse(requestBody");
    expect(guard).toBeGreaterThan(0);
    expect(group).toBeGreaterThan(guard);
    expect(index.slice(group, group + 200)).toContain("checkFreeStoryAllowance(req, body)");
  });
});

describe("half an answer is no story", () => {
  it.each([
    ["nothing", async () => ({ response: answered("") })],
    ["a refusal", async () => ({ response: answered("I cannot help with that.") })],
    ["a failed route", async () => ({ response: new Response("no", { status: 500 }) })],
    ["a router that throws", async () => Promise.reject(new Error("no key"))],
    ["two pages", async () => ({ response: answered(storyText(2)) })],
  ])("%s ends as 503, never a success", async (_name, generate) => {
    const { answer } = run(asked, { generate: generate as unknown as Generate });
    const response = await answer;
    expect(response.status).toBe(503);
    expect((await response.json()).success).toBe(false);
  });

  it("returns the title and pages, without the markers", async () => {
    const body = await (await run(asked).answer).json();
    expect(body.title).toBe("The Crew");
    expect(body.pages).toHaveLength(8);
    expect(body.pages.join(" ")).not.toMatch(/\*\*\*|TITLE/);
  });

  it("takes 6 to 10 pages that fit a screen, and nothing else", () => {
    expect(parseGroupStory(storyText(6))?.pages).toHaveLength(6);
    expect(parseGroupStory(storyText(10))?.pages).toHaveLength(10);
    expect(parseGroupStory(storyText(5))).toBeNull();
    expect(parseGroupStory(storyText(11))).toBeNull();
    expect(parseGroupStory(storyText(8, GROUP_MAX_PAGE_WORDS))).not.toBeNull();
    expect(parseGroupStory(storyText(8, GROUP_MAX_PAGE_WORDS + 1))).toBeNull();
  });

  it("drops a cut-off last page rather than showing half a sentence", () => {
    const cut = `${storyText(7)}\n***\nAnd then the`;
    expect(parseGroupStory(cut, "length")?.pages).toHaveLength(7);
    expect(parseGroupStory(`TITLE: A\n${words(30)}\n***\nAnd then the`, "length")).toBeNull();
  });
});
