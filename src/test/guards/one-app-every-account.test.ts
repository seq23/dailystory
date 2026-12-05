// One app for every account (her ruling 5 Dec 2026: "why are those people getting a different
// app?!"). Family, partner-code, linked and school accounts get the same pictures, read-aloud
// voice, voice helper and text routes; there is no school lane in code. What stays the same for
// everyone: a child's text goes only to Workers AI direct, then (only when it fails) the paid
// OpenAI API direct with store:false, the reader's name masked, then the caller's backup
// content; free and training routes are refused before the request exists.
// Router: supabase/functions/_shared/storyTextProvider.ts. Policy: config/product_inference.json
// text_chain.every_account. Real-path proof: src/test/edge/one-app-every-account.test.ts.
import { describe, it, expect, beforeEach } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  chatCompletionWithFallback,
  resetProviderCircuit,
  assertChildTextRoute,
  TEXT_CHAIN,
  STORY_TEXT_MODEL,
  OPENAI_CHAT_URL,
  OPENAI_TEXT_MODEL,
  cloudflareChatUrl,
} from "../../../supabase/functions/_shared/storyTextProvider";

const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const ALL_KEYS: Record<string, string> = { OPENROUTER_API_KEY: "or-test", CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_WORKERS_AI_TOKEN: "cf-test", OPENAI_API_KEY: "sk-test" };
const env = (n: string) => ALL_KEYS[n];
const CF_URL = cloudflareChatUrl("acc");
const BODY = {
  model: "gpt-5-2025-08-07",
  messages: [{ role: "system", content: "You write for children." }, { role: "user", content: 'A story for Aiden, age 7.\nCharacter Info: {"name":"Aiden","age":7}' }],
  max_completion_tokens: 800,
};
const answer = (text: string) => JSON.stringify({ choices: [{ message: { content: text } }] });

type Call = { url: string; body: any };
function recorder(reply: (url: string, body: any) => Response) {
  const calls: Call[] = [];
  return {
    calls,
    fetchImpl: async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ url, body });
      return reply(url, body);
    },
  };
}
/** A route outside the chain: anything but Workers AI direct or OpenAI direct with store:false. */
const isTrainingRoute = (c: Call) =>
  /:free$/.test(String(c.body.model)) ||
  !((c.url === CF_URL && c.body.model === STORY_TEXT_MODEL) || (c.url === OPENAI_CHAT_URL && c.body.model === OPENAI_TEXT_MODEL && c.body.store === false));

describe("every account: a child's request never reaches a free or training route", () => {
  beforeEach(() => resetProviderCircuit());

  it("Workers AI and OpenAI failing: only those two were tried, in that order, then the caller's backup content", async () => {
    const r = recorder(() => new Response("busy", { status: 503 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env });
    expect(out.response.ok).toBe(false); // the caller serves Backup Mode / the story-text quiz
    expect(r.calls.length).toBeGreaterThan(0);
    expect(r.calls.filter(isTrainingRoute)).toEqual([]);
    expect(r.calls.map((c) => c.url)).toEqual([CF_URL, CF_URL, OPENAI_CHAT_URL]);
    // The child's name leaves on no route.
    expect(r.calls.every((c) => !JSON.stringify(c.body).includes("Aiden"))).toBe(true);
  });

  it("an answer from Workers AI has the names put back", async () => {
    const r = recorder(() => new Response(answer("Kiki flew to the moon."), { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env });
    expect(out.provider).toBe("workers-ai");
    expect((await out.response.json()).choices[0].message.content).toBe("Aiden flew to the moon.");
  });

  it("the door refuses anything that is not Workers AI direct or OpenAI direct with store:false, before it exists", () => {
    expect([...TEXT_CHAIN]).toEqual(["workers-ai", "openai"]);
    // deno-lint-ignore no-explicit-any
    const any = (p: string) => p as any;
    expect(() => assertChildTextRoute(any("openrouter"), "https://openrouter.ai/api/v1/chat/completions", { model: "openai/gpt-4o-mini" })).toThrow(/not a no-training route/);
    expect(() => assertChildTextRoute(any("lovable"), "https://ai.gateway.lovable.dev/v1/chat/completions", { model: "m" })).toThrow(/not a no-training route/);
    expect(() => assertChildTextRoute("openai", "https://openrouter.ai/api/v1/chat/completions", { model: OPENAI_TEXT_MODEL, store: false })).toThrow(/directly/);
    expect(() => assertChildTextRoute("openai", "https://api.openai.com/v1/responses", { model: OPENAI_TEXT_MODEL, store: false })).toThrow(/directly/);
    expect(() => assertChildTextRoute("openai", "https://gateway.ai.cloudflare.com/v1/acc/g/openai/chat/completions", { model: OPENAI_TEXT_MODEL, store: false })).toThrow(/directly/);
    expect(() => assertChildTextRoute("openai", OPENAI_CHAT_URL, { model: OPENAI_TEXT_MODEL, store: true })).toThrow(/store:false/);
    expect(() => assertChildTextRoute("openai", OPENAI_CHAT_URL, { model: OPENAI_TEXT_MODEL })).toThrow(/store:false/);
    expect(() => assertChildTextRoute("openai", OPENAI_CHAT_URL, { model: OPENAI_TEXT_MODEL, store: false })).not.toThrow();
    expect(() => assertChildTextRoute(any("openrouter-paid"), "https://openrouter.ai/api/v1/chat/completions", { model: "m", provider: { zdr: true, data_collection: "deny" } })).toThrow(/not a no-training route/);
    expect(() => assertChildTextRoute("workers-ai", "https://api.openai.com/v1/chat/completions", { model: STORY_TEXT_MODEL })).toThrow(/directly/);
    expect(() => assertChildTextRoute("workers-ai", "https://gateway.ai.cloudflare.com/v1/acc/g/workers-ai/v1/chat/completions", { model: "m" })).toThrow(/directly/);
    expect(() => assertChildTextRoute("workers-ai", CF_URL, { model: "x/y:free" })).toThrow(/free route/);
    expect(() => assertChildTextRoute("workers-ai", CF_URL, { model: STORY_TEXT_MODEL })).not.toThrow();
  });

  it("a request the door refuses is never sent", async () => {
    const r = recorder(() => new Response(answer("Kiki flew to the moon."), { status: 200 }));
    // An account id that would turn the URL into something other than Workers AI direct.
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: (n) => (n === "CLOUDFLARE_ACCOUNT_ID" ? "acc/../../evil" : ALL_KEYS[n]) });
    expect(r.calls.map((c) => c.url)).toEqual([OPENAI_CHAT_URL]);
    expect(out.provider).toBe("openai");
    expect(out.attempts[0].error).toMatch(/directly/);
  });
});

describe("no school lane: nothing in the code can give a school account a different app", () => {
  const FUNCTIONS = "supabase/functions";
  const sources = () => {
    const out: Array<[string, string]> = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const p = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|js|mjs)$/.test(e.name)) out.push([p, read(p)]);
      }
    };
    walk(FUNCTIONS);
    return out;
  };

  it("the lane module is gone and nothing imports it", () => {
    expect(existsSync(join(ROOT, FUNCTIONS, "_shared/privacyLane.ts"))).toBe(false);
    const all = sources();
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter(([, src]) => /privacyLane|withPrivacyLane|PrivacyLane\b/.test(src)).map(([p]) => p)).toEqual([]);
  });

  it("only the lifecycle emails read institution_ai_lane; no function routes on it", () => {
    const readers = sources().filter(([, src]) => /institution_ai_lane/.test(src)).map(([p]) => p).sort();
    expect(readers).toEqual([
      "supabase/functions/_shared/lifecycleEmail/core.ts",
      "supabase/functions/_shared/lifecycleEmail/deps.ts",
      "supabase/functions/_shared/lifecycleEmail/rules.ts",
    ]);
  });

  it("the institution_ai_lane RPC the lifecycle emails read is still callable by the service role only", () => {
    const sql = read("supabase/migrations/20261031210000_institution_app_reading.sql");
    expect(sql).toContain("revoke all on function public.institution_ai_lane(uuid, uuid) from public, anon, authenticated;");
    expect(sql).toContain("grant execute on function public.institution_ai_lane(uuid, uuid) to service_role;");
  });

  it("no picture, voice or text function answers differently for a school account", () => {
    for (const [p, src] of sources()) {
      if (p.includes("/lifecycleEmail/")) continue;
      expect(src, p).not.toMatch(/school-privacy|Pictures are off for school|lane\s*===?\s*['"]school['"]|['"]school['"]\s*===?\s*lane|speakForSchool|SCHOOL_VOICE|school_lane/);
    }
  });
});

describe("the recorded policy matches the code", () => {
  it("one block for every account: the same routes, the refusals, pictures and voice on", () => {
    const cfg = JSON.parse(read("config/product_inference.json"));
    const chain = cfg.paid_lanes[0].text_chain;
    expect(chain.school_lane).toBeUndefined();
    const every = chain.every_account;
    expect(chain.order.map((o: any) => o.tier).filter((t: string) => t !== "backup-content")).toEqual([...TEXT_CHAIN]);
    expect(every.refused_routes.map((e: any) => e.tier)).toEqual(expect.arrayContaining(["openrouter-free", "openrouter-paid"]));
    expect(every.enforced_in).toContain("assertChildTextRoute()");
    expect(every.images.decision).toMatch(/^On for every account/);
    expect(every.images.terms).toMatch(/Runware's DPA is in progress, not signed/);
    expect(every.read_aloud_and_voice_mode.decision).toMatch(/^ElevenLabs for every account/);
    expect(every.fail_closed).toMatch(/backup/i);
  });
});
