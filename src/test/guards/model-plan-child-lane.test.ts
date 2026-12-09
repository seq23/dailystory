// Guard: a child's name or writing never reaches a lane of the model plan that may train on it.
//
// The model plan (boss-os src/shared/models/chains.json, her yes 4 Dec 2026) is read in this repo
// only by scripts/llm/free_router.mjs through search-loop's free reader, whose lanes are free
// tiers (Gemini AI Studio free, OpenRouter :free) that may log or train on what they are sent.
// Children's names never go to such a route (her ruling 8 Nov 2026; risk R-KID-01). The
// product's child text keeps its own no-training chain (supabase/functions/_shared/
// storyTextProvider.ts, her ruling 5 Dec 2026). This guard pins the line between the two:
// the door refuses every free-reader endpoint, the chain never reaches one even when every
// free-lane key is set, and no product function can import the plan reader.
import { describe, it, expect, beforeEach } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GEMINI_ENDPOINT, OPENROUTER_ENDPOINT } from "search-loop/free-reader";
import {
  assertSchoolSafeRequest,
  chatCompletionWithFallback,
  cloudflareChatUrl,
  OPENAI_CHAT_URL,
  resetProviderCircuit,
  SCHOOL_SAFE_PROVIDERS,
  type Provider,
} from "../../../supabase/functions/_shared/storyTextProvider";

const ROOT = join(__dirname, "../../..");
const FREE_LANE_URLS = [GEMINI_ENDPOINT, OPENROUTER_ENDPOINT];
const BODY = { model: "x", messages: [{ role: "user", content: "TEST: write a page about Aiden and the moon." }], store: false };

describe("the door refuses every lane of the plan's free reader", () => {
  it("refuses the free-reader endpoints for every product provider, before a request exists", () => {
    expect(FREE_LANE_URLS.every((u) => /^https:\/\//.test(u))).toBe(true);
    for (const provider of SCHOOL_SAFE_PROVIDERS as readonly Provider[]) {
      for (const url of FREE_LANE_URLS) {
        expect(() => assertSchoolSafeRequest(provider, url, { ...BODY, model: "any" }), `${provider} -> ${url}`).toThrow(/child text/);
      }
    }
  });
});

describe("the child-text chain never reaches a free lane, even with every free-lane key set", () => {
  beforeEach(() => resetProviderCircuit());

  it("tries only Workers AI on the product account and the paid OpenAI API, then serves backup", async () => {
    const keys: Record<string, string> = {
      CLOUDFLARE_ACCOUNT_ID: "acc",
      CLOUDFLARE_WORKERS_AI_TOKEN: "cf-test",
      OPENAI_API_KEY: "sk-test",
      // Every key the plan's free lanes would use: none of them may open a route.
      OPENROUTER_API_KEY: "or-test",
      GEMINI_API_KEY: "g-test",
      T2R_GEMINI_API_KEY: "g2-test",
      CF2_ACCOUNT_ID: "cf2",
      CF2_WORKERS_AI_TOKEN: "cf2-test",
    };
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(String(url));
      return new Response("down", { status: 503 });
    }) as unknown as typeof fetch;
    for (const lane of ["school", "family"] as const) {
      urls.length = 0;
      resetProviderCircuit();
      const out = await chatCompletionWithFallback(BODY, { fetchImpl, env: (n: string) => keys[n], lane });
      expect(out.response.ok).toBe(false);
      expect(urls.length).toBeGreaterThan(0);
      const allowed = new Set([cloudflareChatUrl("acc"), OPENAI_CHAT_URL]);
      expect(urls.filter((u) => !allowed.has(u)), `${lane}: routes outside the no-training chain`).toEqual([]);
    }
  });
});

describe("no product function can reach the plan's free reader", () => {
  const files = execSync("git ls-files -- supabase/functions", { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(ts|js|mjs)$/.test(f));

  it("no file under supabase/functions imports the free reader or router, or names a free lane", () => {
    expect(files.length).toBeGreaterThan(20);
    const refused = [
      /search-loop/,
      /free_router/,
      /chains\.json/,
      /\b(gemini_free|openrouter_free|workers_ai_cf2)\b/,
      /generativelanguage\.googleapis\.com/,
      /openrouter\.ai\/api/,
    ];
    const hits: string[] = [];
    for (const f of files) {
      const text = readFileSync(join(ROOT, f), "utf8");
      for (const re of refused) if (re.test(text)) hits.push(`${f}: ${re}`);
    }
    expect(hits).toEqual([]);
  });

  it("no product function is allowlisted as a plan reader", () => {
    const allow = JSON.parse(readFileSync(join(ROOT, "model-plan.allow.json"), "utf8")).allow as { glob: string; group: string }[];
    expect(allow.length).toBeGreaterThan(0);
    expect(allow.filter((a) => a.glob.startsWith("supabase/") && a.group === "R")).toEqual([]);
  });
});
