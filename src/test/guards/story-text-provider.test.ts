// Children's text (her ruling 5 Dec 2026): Cloudflare Workers AI direct (Gemma 4 26B,
// thinking off), then only when it fails the paid OpenAI API direct (GPT-6 Luna, store:false),
// then the caller's own backup content (Backup Mode). No OpenRouter, no Gemini, no other
// host, on any lane. A child's name is masked before it leaves and put back in the answer.
// 26 Oct 2026 history: every live story fell into Backup Mode on an OpenAI 429
// "credit_balance_exhausted"; the refusal shapes it taught are kept in isDeadKeyRefusal.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  chatCompletionWithFallback,
  resetProviderCircuit,
  isDeadKeyRefusal,
  STORY_TEXT_MODEL,
  WORKERS_AI_TRIES,
  cloudflareChatUrl,
  OPENAI_CHAT_URL,
  OPENAI_TEXT_MODEL,
  OPENAI_RESERVE_MS,
  PROVIDER_HEADER,
  SCHOOL_SAFE_PROVIDERS,
  TEXT_CHAIN,
  modelOf,
  textChainConfigured,
} from "../../../supabase/functions/_shared/storyTextProvider";
import { deidentify, namesFromCharacterInfo, genderOf } from "../../../supabase/functions/_shared/deidentify";
import { storyTextProblem, stripReasoning, jsonAnswerProblem, plainAnswerProblem, midSentenceStart, wholeStoryTextProblem } from "../../../supabase/functions/_shared/storyOutputCheck";
import { livePageProblem } from "../../../supabase/functions/_shared/livePage";
import { quizAnswerProblem } from "../../../supabase/functions/_shared/quiz";
import { MIN_THIRD_PARTY_TOKENS } from "../../../supabase/functions/_shared/storyTextProvider";
import { parseModelJson, builtInWordEntry, freeDictionaryLookup } from "../../../supabase/functions/_shared/wordFallback";
import { estimateTextCost } from "../../../supabase/functions/_shared/costLogger";

const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

const NO_CREDIT = JSON.stringify({ error: { type: "insufficient_quota", code: "credit_balance_exhausted", message: "You have no credits remaining." } });
const answer = (text: string) => JSON.stringify({ choices: [{ message: { content: text } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
const OK = answer("Kiki the dog looked up at the moon.");
// Every key the old chain read is set, so a test fails if any of them is still used.
const ALL_KEYS: Record<string, string> = { OPENROUTER_API_KEY: "or-test", CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_WORKERS_AI_TOKEN: "cf-test", OPENAI_API_KEY: "sk-test" };
const envOf = (keys: Record<string, string>) => (n: string) => keys[n];
const STORY_PROMPT = 'Create a never-ending story for Aiden, age 7. Theme: space.\nCharacter Info: {"name":"Aiden","age":7}';
const BODY = { model: "gpt-5-2025-08-07", messages: [{ role: "system", content: "You write for children." }, { role: "user", content: STORY_PROMPT }], max_completion_tokens: 800 };
const CF_URL = cloudflareChatUrl("acc");

type Call = { url: string; body: any };
function scripted(answers: (url: string, body: any, n: number) => Response) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, body });
    return answers(url, body, calls.length);
  };
  return { calls, fetchImpl };
}

const OA = OPENAI_CHAT_URL;
const hosts = (calls: Call[]) => calls.map((c) => (c.url === CF_URL ? "workers-ai" : c.url === OA ? "openai" : c.url));
const FAILURES = [
  ["down (503)", () => new Response("upstream error", { status: 503 })],
  ["rate-limited (429)", () => new Response('{"errors":[{"message":"Capacity temporarily exceeded"}]}', { status: 429 })],
  ["bad token (401)", () => new Response('{"errors":[{"code":10000,"message":"Authentication error"}]}', { status: 401 })],
  ["no credit (429 quota)", () => new Response(NO_CREDIT, { status: 429 })],
  ["a 200 with no text", () => new Response(answer(""), { status: 200 })],
  ["network failure", () => { throw new TypeError("fetch failed"); }],
] as const;

describe("two routes, in this order: Workers AI direct, then the paid OpenAI API direct, then Backup Mode", () => {
  beforeEach(() => resetProviderCircuit());

  it("the chain is exactly Workers AI, then OpenAI", () => {
    expect(TEXT_CHAIN).toEqual(["workers-ai", "openai"]);
    expect(SCHOOL_SAFE_PROVIDERS).toEqual(["workers-ai", "openai"]);
  });

  it("an answer comes from Workers AI direct, with the measured model and thinking off; OpenAI is not called", async () => {
    const r = scripted(() => new Response(OK, { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) });
    expect(out.response.ok).toBe(true);
    expect(out.provider).toBe("workers-ai");
    expect(out.response.headers.get(PROVIDER_HEADER)).toBe("workers-ai");
    expect(hosts(r.calls)).toEqual(["workers-ai"]);
    expect(r.calls[0].body.model).toBe(STORY_TEXT_MODEL);
    expect(STORY_TEXT_MODEL).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(r.calls[0].body.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it.each(FAILURES)("Workers AI %s: OpenAI answers next, direct, store:false, the measured model", async (_l, fail) => {
    const r = scripted((url) => (url === CF_URL ? (fail as () => Response)() : new Response(OK, { status: 200 })));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) });
    expect(out.response.ok).toBe(true);
    expect(out.provider).toBe("openai");
    expect(out.response.headers.get(PROVIDER_HEADER)).toBe("openai");
    const h = hosts(r.calls);
    expect(h[h.length - 1]).toBe("openai");
    expect(h.slice(0, -1).every((x) => x === "workers-ai")).toBe(true);
    expect(h.slice(0, -1).length).toBeGreaterThan(0);
    const oa = r.calls[r.calls.length - 1].body;
    expect(oa.model).toBe(OPENAI_TEXT_MODEL);
    expect(OPENAI_TEXT_MODEL).toBe("gpt-6-luna");
    expect(oa.store).toBe(false);
    expect(oa.reasoning_effort).toBe("low");
    expect(oa.max_completion_tokens).toBeGreaterThanOrEqual(MIN_THIRD_PARTY_TOKENS);
    expect(oa.max_tokens).toBeUndefined();
    expect(oa.chat_template_kwargs).toBeUndefined();
  });

  it.each(FAILURES)("both fail (OpenAI %s too): a refusal, Backup Mode, and no third host", async (_l, fail) => {
    const r = scripted(fail as () => Response);
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) });
    expect(out.response.ok).toBe(false);
    const h = hosts(r.calls);
    expect(h).toContain("workers-ai");
    expect(h.filter((x) => x === "openai")).toEqual(["openai"]);
    expect(h.every((x) => x === "workers-ai" || x === "openai")).toBe(true);
    expect(h.indexOf("openai")).toBe(h.length - 1);
  });

  it("a passing outage gets one more try of the same model; a refused token is not retried and is skipped for 10 minutes", async () => {
    const env = envOf({ CLOUDFLARE_ACCOUNT_ID: "acc", CLOUDFLARE_WORKERS_AI_TOKEN: "cf-test" });
    const r = scripted((_u, _b, n) => (n === 1 ? new Response("busy", { status: 503 }) : new Response(OK, { status: 200 })));
    expect((await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env })).response.ok).toBe(true);
    expect(r.calls.length).toBe(WORKERS_AI_TRIES);
    const bad = scripted(() => new Response("Authentication error", { status: 401 }));
    await chatCompletionWithFallback(BODY, { fetchImpl: bad.fetchImpl, env, now: () => 1000 });
    expect(bad.calls.length).toBe(1);
    const later = scripted(() => new Response(OK, { status: 200 }));
    const skipped = await chatCompletionWithFallback(BODY, { fetchImpl: later.fetchImpl, env, now: () => 2000 });
    expect(later.calls.length).toBe(0);
    expect(skipped.response.ok).toBe(false);
    expect(skipped.attempts[0].error).toMatch(/refused in the last 10 minutes/);
  });

  it("a refused OpenAI key is skipped for 10 minutes; Workers AI is still tried first", async () => {
    const r = scripted(() => new Response("Incorrect API key", { status: 401 }));
    await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf({ OPENAI_API_KEY: "sk-test" }), now: () => 1000 });
    expect(hosts(r.calls)).toEqual(["openai"]);
    const later = scripted((url) => (url === CF_URL ? new Response("busy", { status: 503 }) : new Response(OK, { status: 200 })));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: later.fetchImpl, env: envOf(ALL_KEYS), now: () => 2000 });
    expect(hosts(later.calls)).toEqual(["workers-ai", "workers-ai"]);
    expect(out.response.ok).toBe(false);
    expect(out.attempts.map((a) => a.error).join(" ")).toMatch(/key was refused in the last 10 minutes/);
  });

  it("missing Workers AI secrets: straight to OpenAI; missing both: refused without a single request", async () => {
    const r = scripted(() => new Response(OK, { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf({ OPENROUTER_API_KEY: "or-test", OPENAI_API_KEY: "sk-test", CLOUDFLARE_ACCOUNT_ID: "acc" }) });
    expect(out.response.ok).toBe(true);
    expect(hosts(r.calls)).toEqual(["openai"]);
    const none = scripted(() => new Response(OK, { status: 200 }));
    const refused = await chatCompletionWithFallback(BODY, { fetchImpl: none.fetchImpl, env: envOf({ OPENROUTER_API_KEY: "or-test", CLOUDFLARE_ACCOUNT_ID: "acc" }) });
    expect(refused.response.ok).toBe(false);
    expect(refused.response.status).toBe(503);
    expect(none.calls).toEqual([]);
    expect(refused.attempts.map((a) => a.error).join(" ")).toMatch(/OPENAI_API_KEY is not set/);
  });

  it("a Workers AI that hangs leaves OpenAI time inside the story deadline", async () => {
    let clock = 0;
    const r = scripted((url) => {
      if (url === CF_URL) { clock += 25_000; throw new DOMException("The operation timed out.", "TimeoutError"); }
      return new Response(OK, { status: 200 });
    });
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS), now: () => clock, deadline: 40_000 });
    expect(hosts(r.calls)).toEqual(["workers-ai", "openai"]);
    expect(out.response.ok).toBe(true);
    expect(OPENAI_RESERVE_MS).toBeGreaterThanOrEqual(10_000);
  });

  it("the 26 Oct refusal (429 credit_balance_exhausted) is a dead key; a plain 429 is not", () => {
    expect(isDeadKeyRefusal(429, NO_CREDIT)).toBe(true);
    expect(isDeadKeyRefusal(402, "")).toBe(true);
    expect(isDeadKeyRefusal(429, '{"error":{"type":"requests"}}')).toBe(false);
  });

  it("the provider source names no other model host: one OpenAI URL, no OpenRouter, Gemini or Lovable gateway", () => {
    const src = read("supabase/functions/_shared/storyTextProvider.ts").split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
    expect(src).not.toMatch(/openrouter\.ai|generativelanguage\.googleapis|ai\.gateway\.lovable|"google\/gemini/);
    expect(src.match(/https:\/\/api\.openai\.com[^"]*/g)).toEqual(["https://api.openai.com/v1/chat/completions"]);
  });
});

// The exact text a child saw as page 1 on 26 Oct 2026 (a free reasoning model's planning).
const LIVE_BAD_PAGE = "Let me analyze the requirements carefully: Continuous narrative with";
const GOOD_PAGE = "Aiden found a big green egg in the sand. It wiggled and cracked open. A tiny dinosaur blinked up at him and said, \"Rawr!\" Aiden laughed and gave it a gentle pat.";

describe("only real story text reaches a page", () => {
  beforeEach(() => resetProviderCircuit());

  it("the live 26 Oct planning text is rejected; a real page passes", () => {
    expect(storyTextProblem(LIVE_BAD_PAGE, "stop")).toMatch(/planning text/);
    expect(storyTextProblem(GOOD_PAGE, "stop")).toBeNull();
  });

  it("rejects truncation, too-short text, markdown, JSON, and meta talk anywhere", () => {
    expect(storyTextProblem(GOOD_PAGE, "length")).toMatch(/truncated/);
    expect(storyTextProblem("Aiden found a big green egg in the sand and it", "stop")).toMatch(/cut off/);
    expect(storyTextProblem("Aiden ran.", "stop")).toMatch(/too short/);
    expect(storyTextProblem("# Page 1\n" + GOOD_PAGE, "stop")).toMatch(/markdown/);
    expect(storyTextProblem('{"page":"' + GOOD_PAGE + '"}', "stop")).toMatch(/JSON/);
    expect(storyTextProblem("Here is the story: " + GOOD_PAGE, "stop")).toMatch(/planning/);
    expect(storyTextProblem(GOOD_PAGE + " As an AI, I hope you liked it.", "stop")).toMatch(/planning/);
  });

  it("strips <think> blocks, closed or not", () => {
    expect(stripReasoning("<think>plan the plot</think>" + GOOD_PAGE)).toBe(GOOD_PAGE);
    expect(stripReasoning(GOOD_PAGE + "<think>more planning")).toBe(GOOD_PAGE);
    expect(storyTextProblem("<think>Let me analyze</think>" + GOOD_PAGE, "stop")).toBeNull();
  });

  it("a rejected answer gets one more try of the same model, and the page gets the real story", async () => {
    const r = scripted((_u, _b, n) => new Response(answer(n === 1 ? LIVE_BAD_PAGE : GOOD_PAGE.replace(/Aiden/g, "Kiki")), { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS), accept: (t, f) => storyTextProblem(t, f) });
    expect(r.calls.map((c) => [c.url, c.body.model])).toEqual([[CF_URL, STORY_TEXT_MODEL], [CF_URL, STORY_TEXT_MODEL]]);
    expect(out.attempts[0].error).toMatch(/rejected: planning text/);
    expect((await out.response.json()).choices[0].message.content).toBe(GOOD_PAGE);
  });

  it("when every model writes planning text, nothing is served (the caller falls back to Backup Mode)", async () => {
    const r = scripted(() => new Response(answer(LIVE_BAD_PAGE), { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS), accept: (t, f) => storyTextProblem(t, f) });
    expect(out.response.ok).toBe(false);
    expect(hosts(r.calls)).toEqual([...Array(WORKERS_AI_TRIES).fill("workers-ai"), "openai"]);
    expect(out.attempts.every((a) => /rejected/.test(a.error ?? ""))).toBe(true);
  });

  it("Workers AI is asked for no thinking and a budget that cannot cut a page off; reasoning fields never reach the caller", async () => {
    const withReasoning = JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: GOOD_PAGE, reasoning: "Let me analyze" } }] });
    const r = scripted(() => new Response(withReasoning, { status: 200 }));
    const out = await chatCompletionWithFallback({ ...BODY, max_completion_tokens: 150 }, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) });
    expect(r.calls[0].body.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(r.calls[0].body.max_tokens).toBeGreaterThanOrEqual(MIN_THIRD_PARTY_TOKENS);
    expect((await out.response.json()).choices[0].message.reasoning).toBeUndefined();
  });

  it("every caller checks its answers", () => {
    const handler = read("supabase/functions/generate-adaptive-story/streamlined-handler.ts");
    // The story call (whole story: a budget cut keeps its complete pages, guest-story-path.test.ts)
    // and the re-injection call both check every answer.
    // Live pages: livePageProblem (live-page.test.ts) wraps storyTextProblem.
    expect(handler).toMatch(/accept: \(text, finishReason\) => isWholeStory\s*\? \(wholeStoryTextProblem\(text, finishReason\) \?\? wholeStoryProblem\([^\n]*\)\)\s*: livePageProblem\(parseStoryChoices\(text, pageGrade\)\.text, finishReason, \{ minWords, previous: previousPages, maxSentenceWords: maxSentenceWordsForGrade\(pageGrade\) \}\),/);
    expect((handler.match(/accept: \(text, finishReason\) => storyTextProblem\(text, finishReason\)/g) || []).length).toBe(1);
    expect(handler).toMatch(/errorType: 'output_rejected'/);
    // Every successful story says which tier and model wrote it.
    expect((handler.match(/servedBy: servedBy\(\),/g) || []).length).toBe(3);
    expect(read("supabase/functions/word-dictionary/index.ts")).toMatch(/accept: jsonAnswerProblem\('definition'\)/);
    for (const fn of ["translate-universal", "correct-spelling"]) expect(read(`supabase/functions/${fn}/index.ts`), fn).toMatch(/accept: plainAnswerProblem/);
    expect(jsonAnswerProblem("definition")('{"definition":"Sure of yourself."}', "stop")).toBeNull();
    expect(jsonAnswerProblem("definition")(LIVE_BAD_PAGE, "stop")).toBe("not JSON");
  });
});

describe("a child's name never leaves, even on the no-training route", () => {
  beforeEach(() => resetProviderCircuit());

  it("every outgoing body contains no real name; the returned text has it back", async () => {
    const r = scripted(() => new Response("busy", { status: 503 }));
    await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS), privateNames: ["Aiden"] });
    expect(hosts(r.calls)).toEqual([...Array(WORKERS_AI_TRIES).fill("workers-ai"), "openai"]);
    for (const c of r.calls) {
      expect(JSON.stringify(c.body)).not.toMatch(/aiden/i);
      expect(JSON.stringify(c.body)).toContain("Kiki");
    }
    resetProviderCircuit();
    const r2 = scripted(() => new Response(answer("Kiki and Kiki's dog flew to the moon."), { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r2.fetchImpl, env: envOf(ALL_KEYS) });
    expect(JSON.stringify(r2.calls[0].body)).not.toMatch(/aiden/i); // name found in Character Info without being passed
    expect((await out.response.json()).choices[0].message.content).toBe("Aiden and Aiden's dog flew to the moon.");
  });

  it("a placeholder already in the text is not reused, and multi-word names are hidden whole and in part", () => {
    const d = deidentify(["Kiki met Mary Jane. Mary waved.", 'Character Info: {"name":"Mary Jane"}'], ["Mary Jane"]);
    expect(d.texts.join(" ")).not.toMatch(/Mary|Jane/);
    expect(d.texts[0]).toMatch(/^Kiki met Momo\. Momo waved\.$/);
    expect(d.restore("Momo smiled.")).toBe("Mary Jane smiled.");
  });

  it("the placeholder keeps the child's pronouns (live 26 Oct: 'Kiki' made Aiden 'she')", () => {
    const boy = deidentify(['Story for Aiden.\nCharacter Info: {"name":"Aiden","avatarType":"boy"}'], namesFromCharacterInfo('Character Info: {"name":"Aiden","avatarType":"boy"}'));
    expect(boy.pairs).toEqual([["Milo", "Aiden"]]);
    const girl = deidentify(["Story for Zara."], [{ name: "Zara", gender: "girl" }]);
    expect(girl.pairs[0][0]).toBe("Lulu");
    const unknown = deidentify(["Story for Sam."], ["Sam"]);
    expect(unknown.pairs[0][0]).toBe("Kiki");
    expect(genderOf("prefer-not-to-answer")).toBe("neutral");
  });

  it("a boy's Character Info sends a boy's placeholder", async () => {
    resetProviderCircuit();
    const boyBody = { ...BODY, messages: [{ role: "user", content: 'Story for Aiden.\nCharacter Info: {"name":"Aiden","avatarType":"boy"}' }] };
    const r = scripted(() => new Response(answer("Milo saw his dog. He smiled."), { status: 200 }));
    const out = await chatCompletionWithFallback(boyBody, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS), privateNames: ["Aiden"] });
    expect(JSON.stringify(r.calls[0].body)).toContain("Milo");
    expect(JSON.stringify(r.calls[0].body)).not.toMatch(/aiden|kiki/i);
    expect((await out.response.json()).choices[0].message.content).toBe("Aiden saw his dog. He smiled.");
  });

  it("word parts are not touched: 'Max' is hidden, 'maximum' is not", () => {
    const d = deidentify(["Max saw the maximum number."], ["Max"]);
    expect(d.texts[0]).toBe("Kiki saw the maximum number.");
  });
});

describe("the route is recorded in config", () => {
  it("config/product_inference.json names the same two routes in the same order, their models, measurements and terms checks, and excludes the old routes", () => {
    const cfg = JSON.parse(read("config/product_inference.json"));
    const lane = cfg.paid_lanes.find((l: { id: string }) => l.id === "product-inference");
    const chain = lane.text_chain;
    expect(chain.order.map((t: { tier: string }) => t.tier)).toEqual([...TEXT_CHAIN, "backup-content"]);
    expect(chain.order[0].models).toEqual([STORY_TEXT_MODEL]);
    expect(chain.order[1].models).toEqual([OPENAI_TEXT_MODEL]);
    expect(chain.order[1].endpoint).toContain(OPENAI_CHAT_URL);
    expect(chain.order[1].request).toMatch(/store: false/);
    expect(chain.order[1].terms_check).toMatch(/not used to train/);
    expect(chain.order[1].terms_check).toMatch(/up to 30 days/);
    expect(String(chain.order[0].terms_check).length).toBeGreaterThan(60);
    expect(String(chain.order[0].measured_2026_12_04).length).toBeGreaterThan(60);
    expect(String(chain.order[1].measured_2026_12_05).length).toBeGreaterThan(60);
    expect(chain.excluded.map((e: { provider: string }) => e.provider)).toEqual(expect.arrayContaining(["OpenRouter :free models", "Google Gemini API", "Lovable AI gateway"]));
    expect(chain.excluded.map((e: { provider: string }) => e.provider)).not.toContain("OpenAI API");
    expect(lane.provider_endpoints).not.toContain("openrouter.ai/api");
  });
});


describe("costs are logged as what really ran", () => {
  it("each route is priced at its own rate, and the story page logs the route that wrote it", () => {
    expect(estimateTextCost("workers-ai", 1_000_000, 1_000_000)).toBeCloseTo(0.4, 10);
    expect(estimateTextCost("openai", 1_000_000, 1_000_000)).toBeCloseTo(0.6, 10);
    expect(modelOf("workers-ai")).toBe(STORY_TEXT_MODEL);
    expect(modelOf("openai")).toBe(OPENAI_TEXT_MODEL);
    const handler = read("supabase/functions/generate-adaptive-story/streamlined-handler.ts");
    expect(handler).toMatch(/const servedProvider: Provider = response\.headers\.get\(PROVIDER_HEADER\) === 'openai' \? 'openai' : 'workers-ai';/);
    expect(handler).toMatch(/const modelName = modelOf\(servedProvider\);/);
    expect(handler).toMatch(/operation_type: 'story_generation',\s*provider: servedProvider,/);
    expect(read("supabase/functions/generate-adaptive-story/CostTracker.ts")).toMatch(new RegExp(`'${OPENAI_TEXT_MODEL}': \\{ input: 0\\.0001, output: 0\\.0005 \\}`));
  });
});

describe("generate-adaptive-story wiring", () => {
  const handler = read("supabase/functions/generate-adaptive-story/streamlined-handler.ts");

  it("never calls OpenAI directly: every chat request goes through chatCompletionWithFallback", () => {
    expect(handler).not.toMatch(/api\.openai\.com/);
    expect((handler.match(/chatCompletionWithFallback\(/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it("starts when either route has its secrets, and passes the child's name for masking", () => {
    expect(handler).toMatch(/const hasTextProvider = textChainConfigured\(\(k\) => Deno\.env\.get\(k\)\);/);
    const env = (keys: Record<string, string>) => (n: string) => keys[n];
    expect(textChainConfigured(env({ CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_WORKERS_AI_TOKEN: "t" }))).toBe(true);
    expect(textChainConfigured(env({ OPENAI_API_KEY: "k" }))).toBe(true);
    expect(textChainConfigured(env({ CLOUDFLARE_ACCOUNT_ID: "a", OPENROUTER_API_KEY: "o" }))).toBe(false);
    expect(handler).toMatch(/chatCompletionWithFallback\(apiBody, \{\s*privateNames: \[userInfo\?\.name/);
  });

  it("writes every failed story to story_generation_failures", () => {
    expect(handler).toMatch(/await logStoryFailure\(\{\s*\n?\s*stage: 'edge'/);
    expect(read("supabase/functions/_shared/storyFailureLog.ts")).toMatch(/rest\/v1\/story_generation_failures/);
    const mig = readdirSync(join(ROOT, "supabase/migrations")).find((f) => f.endsWith("_story_generation_failures.sql"));
    expect(mig).toBeTruthy();
    expect(read(`supabase/migrations/${mig}`)).toMatch(/stage in \('edge', 'client_backup'\)/);
  });
});

describe("Backup Mode stays as designed, and is reported", () => {
  const live = read("src/services/LiveGenerationService.ts");
  const netflix = read("src/services/NetflixStyleStoryService.ts");

  it("still shows pre-written stories with the same notice", () => {
    expect(live).toContain("title: uiText('⚠️ Using Pre-Written Content')");
    expect(live).toMatch(/return this\.generateFallbackFirstPage\(userInfo, difficulty, 'unified_system_error'\)/);
  });

  it("every Backup Mode entry point reports itself", () => {
    expect(live).toMatch(/Using fallback first page[^\n]*\n\s*reportBackupModeUsed\(reason, 1\)/);
    expect(live).toMatch(/Using fallback page \$\{pageNumber\}[^\n]*\n\s*reportBackupModeUsed\(reason, pageNumber\)/);
    expect(netflix).toMatch(/Using fallback story generation[^\n]*\n\s*reportBackupModeUsed\(reason, null\)/);
    expect(read("src/lib/reportStoryFailure.ts")).toMatch(/from\('story_generation_failures'\)/);
  });
});

// 27 Oct 2026, live: 9th-10th grade pages were rejected as "planning text" on every model
// for ordinary words ("analyze", "the prompt"), so the request failed (HTTP 500).
describe("upper-grade words are not mistaken for planning text", () => {
  it("real prose with analyze / requirements / constraints / the prompt passes", () => {
    const prose = [
      "Kiki paused to analyze the strange markings on the lighthouse door, tracing each groove with a careful finger. The keeper had said there were requirements for entering after dark, but the constraints of the tide left her no time to wait.",
      "Her teacher had called it the prompt for a mystery, and now Kiki stood inside one. Analyzing the clues, she realized the footprints led toward the cliffs, not the town.",
    ];
    for (const p of prose) expect(storyTextProblem(p, "stop"), p.slice(0, 40)).toBeNull();
  });
  it("planning text is still rejected", () => {
    for (const bad of [
      LIVE_BAD_PAGE,
      "The fog rolled in. Requirements: 300 words, 9th grade.",
      "Kiki ran to the dock. I should analyze the prompt again before the next page.",
      "Kiki ran. The prompt asks for a continuous story at 9th grade.",
      "The waves crashed. Constraints: no violence, ages 5 and up.",
      "Kiki smiled. Word count: 312.",
    ]) expect(storyTextProblem(bad, "stop"), bad).toMatch(/planning text/);
  });
});

// Review of #198 (5 Dec 2026): a rejected answer is logged by its reason only. Reasons go to the
// console and, through the attempts, to story_generation_failures (streamlined-handler.ts builds
// the row's message and provider_attempts from them), so the model's text never does.
describe("a rejected answer is logged by its reason, never the model's text", () => {
  beforeEach(() => resetProviderCircuit());
  const M = "Zorbletta";
  const BAD = [
    `Let me analyze the plan: ${M} the lantern fox finds an egg`,
    `${M} walked home. As an AI, I hope you liked it.`,
    `and ${M} waited by the old lighthouse while the storm rolled in from the bay all night long.`,
    `…and ${M} waited by the old lighthouse while the storm rolled in from the bay all night long.`,
    `And waited, ${M} did, by the old lighthouse while the storm rolled in from the bay all night.`,
    `${M} saw a fox. ${M} saw a fox. The fox ran up the hill. The fox ran down the hill to its den.`,
    `Here is the story: ${M} the fox found an egg.`,
    `# ${M}\n${GOOD_PAGE}`,
  ];
  it("no check's reason carries the answer's text", () => {
    const reasons = BAD.flatMap((b) => [
      storyTextProblem(b, "stop"), plainAnswerProblem(b, "stop"), jsonAnswerProblem("definition")(b, "stop"),
      wholeStoryTextProblem(b, "stop"), midSentenceStart(b), quizAnswerProblem(b, "stop"),
      livePageProblem(b, "stop", { minWords: 5 }),
    ]).filter((r): r is string => !!r);
    expect(reasons.length).toBeGreaterThanOrEqual(BAD.length * 4);
    expect(reasons.filter((r) => r.toLowerCase().includes(M.toLowerCase()))).toEqual([]);
  });
  it("chain: Workers AI and OpenAI both write planning text; the console and the attempts keep only the reason", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const r = scripted(() => new Response(answer(BAD[0]), { status: 200 }));
      const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS), accept: (t, f) => storyTextProblem(t, f) });
      expect(out.response.ok).toBe(false);
      expect(out.attempts.map((a) => a.error)).toEqual([...Array(WORKERS_AI_TRIES + 1).fill("rejected: planning text")]);
      const printed = JSON.stringify([...warn.mock.calls, ...log.mock.calls]);
      expect(printed).toMatch(/Model answer rejected/);
      expect(printed.toLowerCase()).not.toContain(M.toLowerCase());
    } finally {
      warn.mockRestore();
      log.mockRestore();
    }
  });
});
