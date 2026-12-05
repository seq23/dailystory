// Voice mode on Cloudflare: the child talks with the reading helper (her ruling 5 Dec 2026,
// time-2-read brain: voice mode stays on for every account; linked and school accounts, and
// guest passes, move off ElevenLabs to Cloudflare; home accounts keep ElevenLabs).
//
// One turn, one request (voice-mode-turn):
//  1. Hearing the child: Workers AI Whisper large v3 turbo, called directly on api.cloudflare.com.
//  2. The helper's answer: the children's text route (./storyTextProvider.ts: Workers AI first,
//     then the paid OpenAI API with store:false), with the helper persona and rules copied from
//     the ElevenLabs agent (./voiceModePrompt.ts). When both fail: "Let's try that again."
//  3. Speaking the reply: Cora on Workers AI (./readAloudVoice.ts speakForSchool).
// What leaves with the child's speech: the story title, the page being read, the word the reader
// last tapped, and the last few turns of this conversation (all held by the browser only).
// Audio is never stored or logged; the transcript, title, page and reply are never stored or
// logged either. Logs carry timings, stages and sizes only. ElevenLabs is never called here:
// every request passes a route door first (assertVoiceRoute / assertSchoolSafeRequest).
// Failure on any stage answers ok:false with "Let's try that again." for the device's own voice.
// Guards: src/test/guards/voice-mode.test.ts, src/test/edge/voice-mode-turn.test.ts.
import type { CostEntry } from "./costLogger.ts";
import { estimateTextCost } from "./costLogger.ts";
import type { PaidCaller } from "./paidCallGuard.ts";
import { chatCompletionWithFallback, modelOf } from "./storyTextProvider.ts";
import { SCHOOL_VOICE, SCHOOL_VOICE_USD_PER_CHAR, speakForSchool, toBase64, voiceFetch, VoiceRouteRefused, type FetchLike } from "./readAloudVoice.ts";
import { parseModelJson } from "./wordFallback.ts";
import { HELPER_KNOWLEDGE, HELPER_LIMITS, HELPER_PROMPT, VOICE_ACTIONS, VOICE_MODE_RULES, type VoiceAction } from "./voiceModePrompt.ts";

export const VOICE_MODE_STT = { model: "@cf/openai/whisper-large-v3-turbo" } as const;
/** Workers AI models API, read 5 Dec 2026: $0.000513 per audio minute. */
export const VOICE_MODE_STT_USD_PER_MINUTE = 0.000513;
/** The browser sends 16 kHz, 16-bit mono WAV: 32,000 bytes a second after a 44-byte header. */
export const VOICE_MODE_WAV_BYTES_PER_SECOND = 32_000;
/** Longest clip accepted: 15 s (the browser stops listening at 15 s). */
export const VOICE_MODE_MAX_AUDIO_SECONDS = 15;
export const VOICE_MODE_MAX_AUDIO_BYTES = 44 + VOICE_MODE_WAV_BYTES_PER_SECOND * VOICE_MODE_MAX_AUDIO_SECONDS;
/** The request body cap: the clip as base64 plus the story context. */
export const VOICE_MODE_MAX_BODY_BYTES = 1024 * 1024;
/** What a child hears when a stage fails, in the device's own voice. */
export const TRY_AGAIN = "Let's try that again.";
/** Context sent with a turn, cut to these lengths (the browser cuts them too). */
export const CONTEXT_LIMITS = { title: 200, page: 4000, word: 60, turns: 6, turnChars: 400 } as const;

const STT_TIMEOUT_MS = 6_000;
const REPLY_DEADLINE_MS = 9_000;
const VOICE_TIMEOUT_MS = 6_000;

export function whisperUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${VOICE_MODE_STT.model}`;
}

export type Env = (name: string) => string | undefined;

export interface Turn { role: "child" | "helper"; text: string }
export interface TurnRequest { audio: string; title: string; page: string; word: string; history: Turn[] }

/** The request body, checked: a readable base64 WAV within the size limit, context cut to size. */
export function readTurnRequest(body: unknown): TurnRequest | { error: string; status: number } {
  // deno-lint-ignore no-explicit-any
  const b = (body ?? {}) as any;
  const audio = typeof b.audio === "string" ? b.audio.replace(/\s+/g, "") : "";
  if (!audio || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return { error: "audio missing", status: 400 };
  // The size is read from the clip itself, never from a number the browser sends.
  const bytes = base64Bytes(audio);
  if (bytes > VOICE_MODE_MAX_AUDIO_BYTES) return { error: "audio too long", status: 413 };
  if (bytes < 44 + VOICE_MODE_WAV_BYTES_PER_SECOND / 10) return { error: "audio too short", status: 400 };
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const history: Turn[] = (Array.isArray(b.history) ? b.history : [])
    // deno-lint-ignore no-explicit-any
    .filter((t: any) => (t?.role === "child" || t?.role === "helper") && typeof t?.text === "string" && t.text.trim())
    .slice(-CONTEXT_LIMITS.turns)
    // deno-lint-ignore no-explicit-any
    .map((t: any) => ({ role: t.role, text: t.text.trim().slice(0, CONTEXT_LIMITS.turnChars) }));
  return {
    audio,
    title: str(b.title, CONTEXT_LIMITS.title),
    page: str(b.page, CONTEXT_LIMITS.page),
    word: str(b.word, CONTEXT_LIMITS.word),
    history,
  };
}

/** Bytes the base64 text decodes to. */
export function base64Bytes(b64: string): number {
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0);
}

/** Seconds of audio in a 16 kHz mono WAV of this many bytes (for the cost log). */
export function wavSeconds(bytes: number): number {
  return Math.max(0, bytes - 44) / VOICE_MODE_WAV_BYTES_PER_SECOND;
}

export type HearResult = { ok: true; text: string } | { ok: false; reason: string };

/** Whisper on Workers AI hears the clip. Any failure is { ok: false }; nothing else is tried. */
export async function hearForSchool(audioBase64: string, opts: { env: Env; fetchImpl?: FetchLike; timeoutMs?: number }): Promise<HearResult> {
  const account = opts.env("CLOUDFLARE_ACCOUNT_ID");
  const token = opts.env("CLOUDFLARE_WORKERS_AI_TOKEN");
  if (!account || !token) return { ok: false, reason: "workers-ai-key-missing" };
  let res: Response;
  try {
    res = await voiceFetch("school", whisperUrl(account), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ audio: audioBase64, language: HELPER_LIMITS.language, vad_filter: true }),
      signal: AbortSignal.timeout(opts.timeoutMs ?? STT_TIMEOUT_MS),
    }, opts.fetchImpl);
  } catch (e) {
    if (e instanceof VoiceRouteRefused) throw e;
    return { ok: false, reason: "workers-ai-stt-timeout-or-network" };
  }
  if (!res.ok) return { ok: false, reason: `workers-ai-stt-status:${res.status}` };
  try {
    const j = await res.json();
    const text = j?.result?.text ?? j?.text;
    if (typeof text !== "string") return { ok: false, reason: "workers-ai-stt-no-text" };
    return { ok: true, text: text.trim() };
  } catch {
    return { ok: false, reason: "workers-ai-stt-unreadable" };
  }
}

/** The system prompt: the agent's prompt and knowledge base, the Cloudflare rules, and the story context. */
export function helperSystemPrompt(t: Pick<TurnRequest, "title" | "page" | "word">): string {
  const context = [
    "# Story context",
    `Story title: ${t.title || "(not given)"}`,
    `The word the child last tapped: ${t.word || "(none)"}`,
    "The page the child is reading:",
    t.page || "(not given)",
  ].join("\n");
  return [HELPER_PROMPT.trim(), "# Knowledge base\n" + HELPER_KNOWLEDGE, VOICE_MODE_RULES.trim(), context].join("\n\n");
}

export function helperMessages(t: TurnRequest, heard: string): Array<{ role: string; content: string }> {
  return [
    { role: "system", content: helperSystemPrompt(t) },
    ...t.history.map((h) => ({ role: h.role === "child" ? "user" : "assistant", content: h.text })),
    { role: "user", content: heard },
  ];
}

export interface HelperReply { say: string; action: VoiceAction; word: string; answer: string }

/** The helper's JSON answer, or null when it is not one (the chain then asks the next try). */
export function readHelperReply(content: string): HelperReply | null {
  try {
    // deno-lint-ignore no-explicit-any
    const j: any = parseModelJson(content);
    const say = typeof j?.say === "string" ? j.say.trim() : "";
    if (!say) return null;
    const action = (VOICE_ACTIONS as readonly string[]).includes(j?.action) ? (j.action as VoiceAction) : "none";
    const word = typeof j?.word === "string" ? j.word.trim().slice(0, CONTEXT_LIMITS.word) : "";
    const answer = typeof j?.answer === "string" ? j.answer.trim().slice(0, CONTEXT_LIMITS.turnChars) : "";
    return { say: say.slice(0, 600), action, word, answer };
  } catch {
    return null;
  }
}

export interface VoiceModeDeps {
  guard: (req: Request) => Promise<{ caller: PaidCaller; refused: null } | { caller: null; refused: Response }>;
  charge: (caller: PaidCaller) => Promise<Response | null>;
  readBody: (req: Request) => Promise<unknown>;
  env: Env;
  logCost: (entry: CostEntry) => void;
  cors: Record<string, string>;
  fetchImpl?: FetchLike;
  now?: () => number;
}

/** One voice-mode turn. Never throws for a provider failure: those answer ok:false, TRY_AGAIN. */
export async function handleVoiceModeTurn(req: Request, deps: VoiceModeDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  const t0 = now();
  const json = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: { ...deps.cors, "Content-Type": "application/json" } });
  const tryAgain = (stage: string, reason: string, extra: Record<string, unknown> = {}) => {
    // Stage and reason only: never the child's words.
    console.warn(`[voice-mode] ${stage} failed: ${reason}`);
    return json(200, { ok: false, stage, say: TRY_AGAIN, voice: "device", ...extra });
  };

  const { caller, refused } = await deps.guard(req);
  if (refused) return refused;
  const read = readTurnRequest(await deps.readBody(req).catch(() => null));
  if ("error" in read) return json(read.status, { ok: false, error: read.error });

  const limited = await deps.charge(caller);
  if (limited) return limited;

  const userId = caller.kind === "user" ? caller.id : null;
  const seconds = wavSeconds(base64Bytes(read.audio));

  const net = deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {};
  const heard = await hearForSchool(read.audio, { env: deps.env, ...net });
  const tHeard = now();
  if (heard.ok) {
    deps.logCost({
      sessionId: "voice-mode", userId, provider: "workers-ai", operationType: "voice_mode_hearing",
      modelUsed: VOICE_MODE_STT.model, cost: (seconds / 60) * VOICE_MODE_STT_USD_PER_MINUTE,
      pricingModel: "audio_minutes", quantityUsed: Number((seconds / 60).toFixed(4)), unitCost: VOICE_MODE_STT_USD_PER_MINUTE,
      apiEndpoint: `ai/run/${VOICE_MODE_STT.model}`,
    });
  }
  if ("reason" in heard) return tryAgain("hearing", heard.reason);
  // Nothing said (a cough, the room): no reply, the browser listens again.
  if (!heard.text) return json(200, { ok: true, heard: false });

  const { response, provider } = await chatCompletionWithFallback(
    { model: "voice-mode", messages: helperMessages(read, heard.text), temperature: HELPER_LIMITS.temperature, max_tokens: 200 },
    {
      lane: "school", env: deps.env, fetchImpl: deps.fetchImpl as never, now,
      deadline: now() + REPLY_DEADLINE_MS,
      accept: (content) => (readHelperReply(content) ? null : "not a helper reply"),
    },
  );
  const tReplied = now();
  if (!response.ok) return tryAgain("reply", `text chain ${response.status}`, { heard: true, transcript: heard.text });
  // deno-lint-ignore no-explicit-any
  const data: any = await response.json().catch(() => null);
  const reply = readHelperReply(String(data?.choices?.[0]?.message?.content ?? ""));
  if (!reply) return tryAgain("reply", "unreadable answer", { heard: true, transcript: heard.text });
  const usage = data?.usage ?? {};
  deps.logCost({
    sessionId: "voice-mode", userId, provider, operationType: "voice_mode_reply", modelUsed: modelOf(provider),
    cost: estimateTextCost(provider, usage.prompt_tokens || 0, usage.completion_tokens || 0),
    inputTokens: usage.prompt_tokens || 0, outputTokens: usage.completion_tokens || 0, apiEndpoint: "/v1/chat/completions",
  });

  const spoken = await speakForSchool(reply.say, { env: deps.env, ...net, timeoutMs: VOICE_TIMEOUT_MS });
  const tSpoken = now();
  if (spoken.ok) {
    deps.logCost({
      sessionId: "voice-mode", userId, provider: "workers-ai", operationType: "voice_mode_voice", modelUsed: SCHOOL_VOICE.model,
      cost: spoken.characters * SCHOOL_VOICE_USD_PER_CHAR, pricingModel: "characters", quantityUsed: spoken.characters,
      unitCost: SCHOOL_VOICE_USD_PER_CHAR, apiEndpoint: `ai/run/${SCHOOL_VOICE.model}?speaker=${SCHOOL_VOICE.speaker}`,
    });
  } else if ("reason" in spoken) {
    console.warn(`[voice-mode] voice failed: ${spoken.reason}; the device reads the reply`);
  }
  const timings = { hearingMs: tHeard - t0, replyMs: tReplied - tHeard, voiceMs: tSpoken - tReplied, totalMs: tSpoken - t0 };
  console.log(`[voice-mode] turn ok`, { ...timings, provider, audioSeconds: Number(seconds.toFixed(2)), action: reply.action });
  return json(200, {
    ok: true, heard: true, transcript: heard.text, ...reply,
    audio: spoken.ok ? toBase64(spoken.audio) : null,
    voice: spoken.ok ? "cora" : "device",
    timings,
  });
}
