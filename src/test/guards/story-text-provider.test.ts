// Children's text has one route (4 Dec 2026, the model plan): Cloudflare Workers AI,
// called directly, Gemma 4 26B with thinking off. No OpenRouter, no OpenAI, no Gemini,
// on any lane. Workers AI down, rate-limited, refusing the token, missing its secrets or
// answering with nothing usable → a refusal, and the caller serves its own backup
// content. A child's name is masked before it leaves and put back in the answer.
// 26 Oct 2026 history: every live story fell into Backup Mode on an OpenAI 429
// "credit_balance_exhausted"; the refusal shapes it taught are kept in isDeadKeyRefusal.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  chatCompletionWithFallback,
  resetProviderCircuit,
  isDeadKeyRefusal,
  STORY_TEXT_MODEL,
  WORKERS_AI_TRIES,
  cloudflareChatUrl,
} from "../../../supabase/functions/_shared/storyTextProvider";
import { deidentify, namesFromCharacterInfo, genderOf } from "../../../supabase/functions/_shared/deidentify";
import { storyTextProblem, stripReasoning, jsonAnswerProblem } from "../../../supabase/functions/_shared/storyOutputCheck";
import { MIN_THIRD_PARTY_TOKENS } from "../../../supabase/functions/_shared/storyTextProvider";
import { parseModelJson, builtInWordEntry, freeDictionaryLookup } from "../../../supabase/functions/_shared/wordFallback";
import { estimateWorkersAiCost } from "../../../supabase/functions/_shared/costLogger";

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

describe("one route: Workers AI direct, Gemma 4 26B, nothing else", () => {
  beforeEach(() => resetProviderCircuit());

  it("an answer comes from Workers AI direct, with the measured model and thinking off", async () => {
    const r = scripted(() => new Response(OK, { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) });
    expect(out.response.ok).toBe(true);
    expect(out.provider).toBe("workers-ai");
    expect(r.calls.map((c) => c.url)).toEqual([CF_URL]);
    expect(r.calls[0].body.model).toBe(STORY_TEXT_MODEL);
    expect(STORY_TEXT_MODEL).toBe("@cf/google/gemma-4-26b-a4b-it");
    expect(r.calls[0].body.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it.each([
    ["down (503)", () => new Response("upstream error", { status: 503 })],
    ["rate-limited (429)", () => new Response('{"errors":[{"message":"Capacity temporarily exceeded"}]}', { status: 429 })],
    ["bad token (401)", () => new Response('{"errors":[{"code":10000,"message":"Authentication error"}]}', { status: 401 })],
    ["no credit (429 quota)", () => new Response(NO_CREDIT, { status: 429 })],
    ["a 200 with no text", () => new Response(answer(""), { status: 200 })],
    ["network failure", () => { throw new TypeError("fetch failed"); }],
  ] as const)("Workers AI %s: a refusal, and no other host is ever called", async (_l, reply) => {
    const r = scripted(reply as () => Response);
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) });
    expect(out.response.ok).toBe(false);
    expect(out.provider).toBe("workers-ai");
    expect(r.calls.length).toBeGreaterThan(0);
    expect(r.calls.every((c) => c.url === CF_URL)).toBe(true);
  });

  it("a passing outage gets one more try of the same model; a refused token is not retried and is skipped for 10 minutes", async () => {
    const r = scripted((_u, _b, n) => (n === 1 ? new Response("busy", { status: 503 }) : new Response(OK, { status: 200 })));
    expect((await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf(ALL_KEYS) })).response.ok).toBe(true);
    expect(r.calls.length).toBe(WORKERS_AI_TRIES);
    const bad = scripted(() => new Response("Authentication error", { status: 401 }));
    await chatCompletionWithFallback(BODY, { fetchImpl: bad.fetchImpl, env: envOf(ALL_KEYS), now: () => 1000 });
    expect(bad.calls.length).toBe(1);
    const later = scripted(() => new Response(OK, { status: 200 }));
    const skipped = await chatCompletionWithFallback(BODY, { fetchImpl: later.fetchImpl, env: envOf(ALL_KEYS), now: () => 2000 });
    expect(later.calls.length).toBe(0);
    expect(skipped.response.ok).toBe(false);
    expect(skipped.attempts[0].error).toMatch(/refused in the last 10 minutes/);
  });

  it("missing Workers AI secrets: refused without a single request, even with the OpenAI and OpenRouter keys set", async () => {
    const r = scripted(() => new Response(OK, { status: 200 }));
    const out = await chatCompletionWithFallback(BODY, { fetchImpl: r.fetchImpl, env: envOf({ OPENROUTER_API_KEY: "or-test", OPENAI_API_KEY: "sk-test", CLOUDFLARE_ACCOUNT_ID: "acc" }) });
    expect(out.response.ok).toBe(false);
    expect(out.response.status).toBe(503);
    expect(r.calls).toEqual([]);
    expect(out.attempts[0].error).toMatch(/not set/);
  });

  it("the 26 Oct refusal (429 credit_balance_exhausted) is a dead key; a plain 429 is not", () => {
    expect(isDeadKeyRefusal(429, NO_CREDIT)).toBe(true);
    expect(isDeadKeyRefusal(402, "")).toBe(true);
    expect(isDeadKeyRefusal(429, '{"error":{"type":"requests"}}')).toBe(false);
  });

  it("the provider source names no other model host: no OpenAI, OpenRouter, Gemini or Lovable gateway", () => {
    const src = read("supabase/functions/_shared/storyTextProvider.ts").split("\n").filter((l) => !/^\s*(\/\/|\*)/.test(l)).join("\n");
    expect(src).not.toMatch(/api\.openai\.com|openrouter\.ai|generativelanguage\.googleapis|ai\.gateway\.lovable|"google\/gemini/);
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
    expect(r.calls.length).toBe(WORKERS_AI_TRIES);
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
    expect(r.calls.length).toBe(WORKERS_AI_TRIES);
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
  it("config/product_inference.json names the same single route and model, with its measurement and terms check, and excludes the old routes", () => {
    const cfg = JSON.parse(read("config/product_inference.json"));
    const lane = cfg.paid_lanes.find((l: { id: string }) => l.id === "product-inference");
    const chain = lane.text_chain;
    expect(chain.order.map((t: { tier: string }) => t.tier)).toEqual(["workers-ai", "backup-content"]);
    expect(chain.order[0].models).toEqual([STORY_TEXT_MODEL]);
    expect(String(chain.order[0].terms_check).length).toBeGreaterThan(60);
    expect(String(chain.order[0].measured_2026_12_04).length).toBeGreaterThan(60);
    expect(chain.excluded.map((e: { provider: string }) => e.provider)).toEqual(expect.arrayContaining(["OpenRouter :free models", "OpenAI API", "Google Gemini API", "Lovable AI gateway"]));
    expect(lane.provider_endpoints).not.toContain("openrouter.ai/api");
  });
});


describe("costs are logged as what really ran", () => {
  it("spelling, translation, definitions and story pages log Workers AI and its price, never OpenAI", () => {
    expect(estimateWorkersAiCost(1_000_000, 1_000_000)).toBeCloseTo(0.4, 10);
    for (const fn of ["correct-spelling", "translate-universal", "word-dictionary"]) {
      const src = read(`supabase/functions/${fn}/index.ts`);
      expect(src, fn).toMatch(/modelUsed: STORY_TEXT_MODEL,\s*cost: estimateWorkersAiCost\(/);
      expect(src, fn).not.toMatch(/estimateOpenAIChatCost|provider: 'openai'/);
    }
    const handler = read("supabase/functions/generate-adaptive-story/streamlined-handler.ts");
    expect(handler).toMatch(/const modelName = STORY_TEXT_MODEL;/);
    expect(handler).toMatch(/operation_type: 'story_generation',\s*provider: 'workers-ai',/);
  });
});

describe("generate-adaptive-story wiring", () => {
  const handler = read("supabase/functions/generate-adaptive-story/streamlined-handler.ts");

  it("never calls OpenAI directly: every chat request goes through chatCompletionWithFallback", () => {
    expect(handler).not.toMatch(/api\.openai\.com/);
    expect((handler.match(/chatCompletionWithFallback\(/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it("starts only when both Workers AI secrets are set, and passes the child's name for masking", () => {
    expect(handler).toMatch(/\['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_WORKERS_AI_TOKEN'\]\.every/);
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
    expect(live).toContain('title: "⚠️ Using Pre-Written Content"');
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
