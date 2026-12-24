// Product text provider: story pages, end-of-story quizzes, word definitions,
// translation and spelling — every request that carries a child's writing, a story
// or a child's name.
//
// Two routes, in this order, on every lane (her ruling 5 Dec 2026; TEXT_CHAIN):
//  1. Cloudflare Workers AI, called directly on api.cloudflare.com (never through AI Gateway
//     logging or caching). Cloudflare does not train on Workers AI customer content and keeps
//     no inputs or outputs after the request; its DPA is signed. Model: Gemma 4 26B
//     (STORY_TEXT_MODEL), picked by measured quality on TEST child stories.
//  2. Only when Workers AI fails: the paid OpenAI API, called directly on api.openai.com
//     (OPENAI_TEXT_MODEL), with store:false. OpenAI does not train on API data; it keeps API
//     inputs and outputs up to 30 days for abuse monitoring.
// When both fail (down, rate-limited, refused key, timed out, nothing usable, secrets missing),
// the chain answers with a refusal and the caller serves its own child-safe backup (Backup
// Mode stories, the built-in quiz, the free dictionary or built-in definition, the text
// unchanged at low confidence). OpenRouter and every other host are refused.
// assertSchoolSafeRequest() is the door: it refuses any request that is not one of these two
// routes called directly, before the request exists. Names are masked before they leave
// (./deidentify.ts) and put back in the answer.
// Policy: config/product_inference.json paid_lanes[product-inference].text_chain.
// Guards: src/test/guards/story-text-provider.test.ts, school-privacy-lane.test.ts,
// src/test/edge/child-names-never-leave.test.ts.
import { deidentify, namesFromCharacterInfo } from "./deidentify.ts";
import { stripReasoning } from "./storyOutputCheck.ts";
import { currentPrivacyLane, type PrivacyLane } from "./privacyLane.ts";

export const cloudflareChatUrl = (accountId: string) =>
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
const WORKERS_AI_DIRECT = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[^/]+\/ai\/v1\/chat\/completions$/;

/**
 * Gemma 4 26B on Workers AI, with thinking off (4 Dec 2026). Measured on 4 TEST story
 * pages, a quiz, spelling, translation and a definition: 8 of 8 accepted by the app's own
 * checks, in 1-13 s; Llama 3.3 70B and Mistral Small 3.1 passed but wrote flat or off-plot
 * pages; gpt-oss-120b, Qwen 3.8, DeepSeek 4.1 Flash and GLM 5.3 were cut off or wrote markdown.
 */
export const STORY_TEXT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
/** Gemma 4 thinks first by default and spends the whole budget on it; this turns that off. */
export const WORKERS_AI_NO_THINKING = { enable_thinking: false } as const;

/** The paid OpenAI API, called directly. The only OpenAI URL a child's text may reach. */
export const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";
/**
 * OpenAI's model when Workers AI fails: GPT-6 Luna, reasoning low (5 Dec 2026). Measured on
 * the same 4 TEST story pages, quiz, spelling, translation and definition through
 * src/test/edge/text-model-measure.test.ts: 8 of 8 accepted by the app's own checks, quiz all
 * correct, in 1-5 s. GPT-4.1 read as well but shuts down 14 Jan 2027; reasoning "none" missed
 * the spelling and a quiz answer; GPT-6.1 Terra took 6-9 s a page.
 */
export const OPENAI_TEXT_MODEL = "gpt-6-luna";
/** GPT-6 Luna reasons at "medium" by default and runs out of budget; "low" fits the floor. */
export const OPENAI_EXTRA = { reasoning_effort: "low" } as const;

/**
 * The routes a child's text may take, in the order they are tried, on every lane
 * (her ruling 5 Dec 2026; config/product_inference.json text_chain).
 */
export const TEXT_CHAIN: readonly Provider[] = ["workers-ai", "openai"];
/** The same list: no lane has a wider or a different route. */
export const SCHOOL_SAFE_PROVIDERS: readonly Provider[] = TEXT_CHAIN;

const DIRECT_URL: Record<Provider, (url: string) => boolean> = {
  "workers-ai": (url) => WORKERS_AI_DIRECT.test(url),
  openai: (url) => url === OPENAI_CHAT_URL,
};

/**
 * The door, checked before any request exists, on every lane: only Workers AI or the paid
 * OpenAI API, each called directly; OpenAI only with store:false. Throws otherwise.
 */
export function assertSchoolSafeRequest(provider: Provider, url: string, body: Record<string, unknown>): void {
  if (!SCHOOL_SAFE_PROVIDERS.includes(provider)) throw new Error(`child text: ${provider} is not a no-training route`);
  if (/:free$/.test(String(body.model ?? ""))) throw new Error(`child text: ${body.model} is a free route that may log prompts`);
  if (!DIRECT_URL[provider](url)) throw new Error(`child text: ${provider} must be called directly, not through a gateway or another host`);
  if (provider === "openai" && body.store !== false) throw new Error("child text: OpenAI is called only with store:false");
}

/** How long a refused key (401/402/403, no quota) keeps that provider skipped. */
export const DEAD_KEY_SKIP_MS = 10 * 60 * 1000;
/** Each try's own limit; a quiz takes up to ~13 s on Gemma 4 26B (measured 4 Dec 2026). */
const WORKERS_AI_TIMEOUT_MS = 25_000;
/** One more try of the same model after a 5xx, a plain 429, a timeout or an unusable answer. */
export const WORKERS_AI_TRIES = 2;
/** OpenAI gets one try: it is the second route already. */
const OPENAI_TIMEOUT_MS = 25_000;
/** With a deadline, Workers AI leaves OpenAI at least this much, so a hung Workers AI does not use it all. */
export const OPENAI_RESERVE_MS = 12_000;
/** The model gets at least this budget, so an answer is never cut off mid-sentence. */
export const MIN_THIRD_PARTY_TOKENS = 800;
/** With a deadline, no try is started with less time than this left. */
export const MIN_TRY_MS = 4_000;

export type Provider = "workers-ai" | "openai";

export interface ProviderAttempt {
  provider: Provider;
  model?: string;
  status: number | null;
  error?: string;
}

export interface ProviderResult {
  response: Response;
  provider: Provider;
  attempts: ProviderAttempt[];
  /** The privacy lane the request was routed on. */
  lane: PrivacyLane;
}

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
type EnvLike = (name: string) => string | undefined;

const skippedUntil: Partial<Record<Provider, number>> = {};
let lastAttempts: ProviderAttempt[] = [];

/** The provider attempts of the most recent call, for failure logging. */
export function lastProviderAttempts(): ProviderAttempt[] {
  return lastAttempts.slice();
}

/** Test hook: forget the circuit state. */
export function resetProviderCircuit(): void {
  for (const k of Object.keys(skippedUntil)) delete skippedUntil[k as Provider];
  lastAttempts = [];
}

/** A refusal that will not fix itself in seconds: no credit, quota, bad or revoked token. */
export function isDeadKeyRefusal(status: number, body: string): boolean {
  if (status === 401 || status === 402 || status === 403) return true;
  return status === 429 && /insufficient_quota|credit_balance_exhausted|billing/i.test(body);
}

/** An OpenAI chat body for another OpenAI-compatible provider: its model, plain max_tokens. */
export function toCompatibleBody(apiBody: Record<string, unknown>, model: string): Record<string, unknown> {
  const { model: _model, max_completion_tokens, max_tokens, temperature: _t, ...rest } = apiBody;
  const limit = (max_completion_tokens ?? max_tokens) as number | undefined;
  return {
    ...rest,
    model,
    ...(typeof limit === "number" && Number.isFinite(limit) ? { max_tokens: limit } : {}),
  };
}

/** The request with every child's name replaced, and a function to put them back. */
export function maskBody(apiBody: Record<string, unknown>, extraNames: string[] = []) {
  // deno-lint-ignore no-explicit-any
  const messages = (apiBody.messages as any[]) ?? [];
  const contents = messages.map((m) => (typeof m?.content === "string" ? m.content : ""));
  // Character Info first: it carries the child's gender, which picks a placeholder with the same pronouns.
  const names = [...contents.flatMap(namesFromCharacterInfo), ...extraNames];
  const d = deidentify(contents, names);
  const masked = { ...apiBody, messages: messages.map((m, i) => (typeof m?.content === "string" ? { ...m, content: d.texts[i] } : m)) };
  return { masked, restore: d.restore, pairs: d.pairs };
}

const clip = (s: string) => (s.length > 300 ? s.slice(0, 300) + "…" : s);

/** A chat answer's text (reasoning stripped) and finish reason; "" when there is none. */
function answerOf(text: string): { content: string; finishReason: string | null } {
  try {
    const c = JSON.parse(text)?.choices?.[0];
    return { content: stripReasoning(String(c?.message?.content ?? "")), finishReason: c?.finish_reason ?? null };
  } catch {
    return { content: "", finishReason: null };
  }
}

/** Header naming the route that wrote the answer, for the caller's cost log. */
export const PROVIDER_HEADER = "X-Text-Provider";

/** The answer the caller sees: reasoning stripped, names put back, reasoning fields dropped. */
function cleaned(text: string, restore: (s: string) => string, provider: Provider): Response {
  let body = text;
  try {
    const data = JSON.parse(text);
    for (const c of data?.choices ?? []) {
      if (c?.message) {
        if (typeof c.message.content === "string") c.message.content = restore(stripReasoning(c.message.content));
        delete c.message.reasoning;
        delete c.message.reasoning_details;
        delete c.message.reasoning_content;
      }
    }
    body = JSON.stringify(data);
  } catch { /* leave as is */ }
  return new Response(body, { status: 200, headers: { "Content-Type": "application/json", [PROVIDER_HEADER]: provider } });
}

/** At least MIN_THIRD_PARTY_TOKENS, so an answer never stops mid-sentence. */
function withFloor(body: Record<string, unknown>): Record<string, unknown> {
  const n = typeof body.max_tokens === "number" ? body.max_tokens : 0;
  return { ...body, max_tokens: Math.max(n, MIN_THIRD_PARTY_TOKENS) };
}

/**
 * Send one chat-completions request down TEXT_CHAIN: Workers AI, then the paid OpenAI API.
 * Returns the first answer with real text, or a refusal (the last provider's own status and
 * body, else 503), so the caller's error handling serves its backup content (Backup Mode).
 * Never any other provider. `only` keeps a request on one of the two.
 */
export async function chatCompletionWithFallback(
  apiBody: Record<string, unknown>,
  opts: {
    fetchImpl?: FetchLike;
    env?: EnvLike;
    now?: () => number;
    privateNames?: string[];
    /** Why an answer must not be used (null = use it). A rejected answer moves to the next model. See ./storyOutputCheck.ts. */
    accept?: (content: string, finishReason: string | null) => string | null;
    /**
     * Absolute time (ms) by which the chain must answer (27 Oct 2026). The browser gives
     * up on a request after 30 s, and the chain's own timeouts add up to minutes, so a
     * guest saw no story at all. No model is started with under MIN_TRY_MS left, and each
     * try is cut to the time remaining.
     */
    deadline?: number;
    /**
     * Keep this request on one route of TEXT_CHAIN: when that route fails, nothing else is asked.
     * The picture scene step uses it (./imagePrompt.ts): no answer means no picture.
     */
    only?: Provider;
    /** Workers AI tries and the limit for each, when a slow answer is better asked again. */
    tries?: number;
    tryTimeoutMs?: number;
    /** Privacy lane; defaults to the request's lane (./privacyLane.ts withPrivacyLane), else "family". */
    lane?: PrivacyLane;
  } = {},
): Promise<ProviderResult> {
  const lane: PrivacyLane = opts.lane ?? currentPrivacyLane() ?? "family";
  const fetchImpl: FetchLike = opts.fetchImpl ?? ((u, i) => fetch(u, i));
  // deno-lint-ignore no-explicit-any
  const env: EnvLike = opts.env ?? ((n) => (globalThis as any).Deno?.env.get(n));
  const now = opts.now ?? Date.now;
  const attempts: ProviderAttempt[] = [];
  let lastRefusal: Response | null = null;
  const { masked, restore } = maskBody(apiBody, opts.privateNames ?? []);
  const accept = opts.accept ?? ((c: string) => (c.trim() ? null : "empty answer"));

  const done = (provider: Provider, model: string | undefined, res: Response, text: string): ProviderResult => {
    attempts.push({ provider, model, status: res.status });
    lastAttempts = attempts;
    return { response: cleaned(text, restore, provider), provider, attempts: attempts.slice(), lane };
  };

  const tryOnce = async (
    provider: Provider, model: string | undefined, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number,
    until: number | undefined,
  ): Promise<{ ok: boolean; res?: Response; status: number | null; text: string }> => {
    if (until !== undefined) {
      const left = until - now();
      if (left < MIN_TRY_MS) {
        attempts.push({ provider, model, status: null, error: "skipped: request deadline reached" });
        return { ok: false, status: null, text: "deadline" };
      }
      timeoutMs = Math.min(timeoutMs, left);
    }
    try {
      assertSchoolSafeRequest(provider, url, body as Record<string, unknown>);
    } catch (err) {
      attempts.push({ provider, model, status: null, error: clip(String(err)) });
      return { ok: false, status: null, text: String(err) };
    }
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      if (res.ok) {
        const { content, finishReason } = answerOf(text);
        const problem = accept(content, finishReason);
        if (!problem) return { ok: true, res, status: res.status, text };
        // Logged with the model, so a model that keeps failing is visible.
        console.warn("🚫 Model answer rejected", { provider, model, problem });
        attempts.push({ provider, model, status: res.status, error: clip(`rejected: ${problem}`) });
        return { ok: false, status: res.status, text };
      }
      attempts.push({ provider, model, status: res.status, error: clip(text) });
      lastRefusal = new Response(text, { status: res.status, statusText: res.statusText });
      return { ok: false, status: res.status, text };
    } catch (err) {
      attempts.push({ provider, model, status: null, error: clip(String(err)) });
      return { ok: false, status: null, text: String(err) };
    }
  };

  /** Workers AI, called directly, up to WORKERS_AI_TRIES; its answer, or null. */
  const tryWorkersAi = async (): Promise<ProviderResult | null> => {
    const cfAccount = env("CLOUDFLARE_ACCOUNT_ID");
    const cfToken = env("CLOUDFLARE_WORKERS_AI_TOKEN");
    if (!cfAccount || !cfToken) {
      attempts.push({ provider: "workers-ai", status: null, error: "skipped: CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_WORKERS_AI_TOKEN is not set" });
      return null;
    }
    if (now() < (skippedUntil["workers-ai"] ?? 0)) {
      attempts.push({ provider: "workers-ai", status: null, error: "skipped: the token was refused in the last 10 minutes" });
      return null;
    }
    // With a deadline, leave OpenAI its reserve when there is room for both.
    const until = opts.deadline === undefined || opts.only ? opts.deadline
      : opts.deadline - now() >= OPENAI_RESERVE_MS + MIN_TRY_MS ? opts.deadline - OPENAI_RESERVE_MS : opts.deadline;
    const body = { ...withFloor(toCompatibleBody(masked, STORY_TEXT_MODEL)), chat_template_kwargs: WORKERS_AI_NO_THINKING };
    for (let i = 0; i < (opts.tries ?? WORKERS_AI_TRIES); i++) {
      const r = await tryOnce("workers-ai", STORY_TEXT_MODEL, cloudflareChatUrl(cfAccount), { Authorization: `Bearer ${cfToken}` }, body, opts.tryTimeoutMs ?? WORKERS_AI_TIMEOUT_MS, until);
      if (r.ok && r.res) return done("workers-ai", STORY_TEXT_MODEL, r.res, r.text);
      if (r.status !== null && isDeadKeyRefusal(r.status, r.text)) {
        skippedUntil["workers-ai"] = now() + DEAD_KEY_SKIP_MS;
        break;
      }
      if (r.text === "deadline") break;
    }
    return null;
  };

  /** The paid OpenAI API, called directly, one try, store:false. */
  const tryOpenAi = async (): Promise<ProviderResult | null> => {
    const key = env("OPENAI_API_KEY");
    if (!key) {
      attempts.push({ provider: "openai", status: null, error: "skipped: OPENAI_API_KEY is not set" });
      return null;
    }
    if (now() < (skippedUntil.openai ?? 0)) {
      attempts.push({ provider: "openai", status: null, error: "skipped: the key was refused in the last 10 minutes" });
      return null;
    }
    const body = openAiBody(masked);
    const r = await tryOnce("openai", OPENAI_TEXT_MODEL, OPENAI_CHAT_URL, { Authorization: `Bearer ${key}` }, body, OPENAI_TIMEOUT_MS, opts.deadline);
    if (r.ok && r.res) return done("openai", OPENAI_TEXT_MODEL, r.res, r.text);
    if (r.status !== null && isDeadKeyRefusal(r.status, r.text)) skippedUntil.openai = now() + DEAD_KEY_SKIP_MS;
    return null;
  };

  const route: Record<Provider, () => Promise<ProviderResult | null>> = { "workers-ai": tryWorkersAi, openai: tryOpenAi };
  const chain = opts.only ? TEXT_CHAIN.filter((p) => p === opts.only) : TEXT_CHAIN;
  for (const provider of chain) {
    const answered = await route[provider]();
    if (answered) return answered;
  }

  lastAttempts = attempts;
  const summary = attempts.map((a) => `${a.provider}${a.model ? " " + a.model : ""} ${a.status ?? "-"}: ${a.error ?? "ok"}`).join(" | ");
  return {
    response: lastRefusal ?? new Response(summary || "No text provider is configured", { status: 503, statusText: "No text provider answered" }),
    provider: chain[chain.length - 1],
    attempts,
    lane,
  };
}

/** True when at least one route in TEXT_CHAIN has its secrets (names only). */
export function textChainConfigured(env: EnvLike): boolean {
  return (!!env("CLOUDFLARE_ACCOUNT_ID") && !!env("CLOUDFLARE_WORKERS_AI_TOKEN")) || !!env("OPENAI_API_KEY");
}

/** The model that wrote an answer, for cost logs. */
export function modelOf(provider: Provider): string {
  return provider === "openai" ? OPENAI_TEXT_MODEL : STORY_TEXT_MODEL;
}

/** The OpenAI request: its model, store:false, max_completion_tokens with the floor. */
export function openAiBody(masked: Record<string, unknown>): Record<string, unknown> {
  const { max_tokens, ...rest } = withFloor(toCompatibleBody(masked, OPENAI_TEXT_MODEL));
  return { ...rest, ...OPENAI_EXTRA, max_completion_tokens: max_tokens, store: false };
}
