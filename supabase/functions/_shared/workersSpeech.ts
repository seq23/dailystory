/**
 * Speech to text for every account: a reader's voice clip goes to Cloudflare Workers AI and
 * nowhere else (school and linked accounts since 5 Dec 2026, home accounts since
 * 24 Dec 2026). There is no fallback here, and ./voiceToText.ts has none either: a failure
 * is answered with "try again".
 *
 * Whisper large v3 turbo, Cloudflare-hosted, called directly (never through AI Gateway,
 * which can log requests). Docs read 23 Dec 2026:
 * developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/ (input and output
 * schema, zero data retention, price) and .../workers-ai/platform/data-usage/.
 *
 * Nothing here logs or keeps the clip or the words: an error carries the HTTP status only,
 * because a provider's error body can quote the request back.
 */
export const STT_MODEL = "@cf/openai/whisper-large-v3-turbo";
export const STT_USD_PER_MINUTE = 0.000513;
const TIMEOUT_MS = 20_000;

export interface SpeechClip {
  /** The clip, base64, as the browser recorded it. */
  audio: string;
  /** ISO 639-1, when the caller knows it; the model detects it otherwise. */
  language?: string | null;
  /** Words to expect (the story page's command prompt). */
  prompt?: string;
}

export interface SpeechTranscript {
  text: string;
  segments: Array<{ avg_logprob?: number }>;
}

export async function workersAiTranscribe(
  clip: SpeechClip,
  env: (name: string) => string | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<SpeechTranscript> {
  const account = env("CLOUDFLARE_ACCOUNT_ID");
  const token = env("CLOUDFLARE_WORKERS_AI_TOKEN");
  if (!account || !token) throw new Error("Workers AI is not configured");
  const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${STT_MODEL}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      audio: clip.audio,
      task: "transcribe",
      ...(clip.language && { language: clip.language }),
      ...(clip.prompt && { initial_prompt: clip.prompt }),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Workers AI answered HTTP ${res.status}`);
  const body = await res.json().catch(() => null);
  // An answer without a transcript is a failure; an empty transcript is silence.
  if (body?.success === false || typeof body?.result?.text !== "string") throw new Error("Workers AI gave no transcript");
  return {
    text: body.result.text.trim(),
    segments: Array.isArray(body.result.segments) ? body.result.segments : [],
  };
}
