// Who reads a story aloud, by privacy lane (her pick 5 Dec 2026: "Cora works").
//
// School lane (an institution member, an account that owns a profile linked to a school
// roster child, or any account that cannot be confirmed: ./privacyLane.ts): Cloudflare
// Workers AI, Deepgram Aura-2 English, voice Cora, called directly on api.cloudflare.com
// (never through AI Gateway, which can log). ElevenLabs is never called for these
// accounts: not on a cache miss, not on a retry, not when Workers AI fails. A failure
// answers "use the browser voice" instead (the app's existing fallback).
// Family lane (home accounts): unchanged, ElevenLabs Charlotte.
//
// Why Workers AI is the school route, in Cloudflare's own words (read 5 Dec 2026):
//  - developers.cloudflare.com/workers-ai/platform/data-usage/: "Cloudflare does not use
//    Customer Content processed by Workers AI to train AI models", and it does not retain
//    inputs or outputs after the request is answered.
//  - developers.cloudflare.com/workers-ai/models/aura-2-en/: "Cloudflare-hosted",
//    "Zero data retention: Yes".
// Her decision 5 Dec 2026: proceed on Cloudflare's published promises; written confirmation
// that Deepgram receives nothing is requested separately.
//
// Policy record: config/product_inference.json paid_lanes[product-inference].voice_chain.
// Guards: src/test/guards/school-read-aloud.test.ts, src/test/edge/school-read-aloud.test.ts.
import type { PrivacyLane } from "./privacyLane.ts";

export const SCHOOL_VOICE = { model: "@cf/deepgram/aura-2-en", speaker: "cora" } as const;

/** The read-aloud route per lane. Family is ElevenLabs as before. */
export const VOICE_ROUTE = { school: "workers-ai", family: "elevenlabs" } as const satisfies Record<PrivacyLane, string>;

/**
 * Voice mode's service per lane (her ruling 5 Dec 2026): ElevenLabs Conversational AI for home
 * accounts; Cloudflare (Whisper, the children's text route, Cora: ./voiceMode.ts) for the rest.
 */
export const VOICE_MODE_ROUTE = { school: "cloudflare", family: "elevenlabs" } as const satisfies Record<PrivacyLane, string>;

/** Workers AI prices Aura-2 at $0.03 per 1,000 characters (model page, 5 Dec 2026). */
export const SCHOOL_VOICE_USD_PER_CHAR = 0.03 / 1000;

/**
 * Longest text sent in one request; longer text is split at sentence ends, every piece is voiced
 * at once, and the MP3s are joined in order. Measured live 5 Dec 2026: Aura-2 on Workers AI
 * voices about 1.5x faster than it speaks (112 characters in 5.2 s, 448 in 18.8 s, 1,008 in
 * 43.7 s), so a piece over ~250 characters outlasts the 12 s limit. 27 pieces of 150 characters
 * at once all finished in 8.6 s, under the app's 15 s wait (review of #199, item 5).
 */
export const SCHOOL_VOICE_MAX_CHARS = 150;

const SCHOOL_VOICE_DEADLINE_MS = 12000;

/** Voice mode's reply is streamed as it is voiced: raw 16-bit PCM at this rate, mono. */
export const SCHOOL_VOICE_STREAM_RATE = 24000;

export function workersAiVoiceUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${SCHOOL_VOICE.model}`;
}

export class VoiceRouteRefused extends Error {
  constructor(lane: PrivacyLane | undefined, host: string) {
    super(`read-aloud route refused: ${host} is not allowed on the ${lane ?? "unknown"} lane`);
    this.name = "VoiceRouteRefused";
  }
}

/**
 * The route door, for reading aloud and for voice mode (./voiceMode.ts). On the school lane (or
 * with no lane at all) only Workers AI on api.cloudflare.com may be called: Aura-2 English (the
 * voice) or Whisper large v3 turbo (hearing the child). Every other host, ElevenLabs first of
 * all (its voices and its conversational agents alike), is refused before the request exists.
 * The family lane may call ElevenLabs.
 */
export function assertVoiceRoute(lane: PrivacyLane | undefined, url: string): void {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new VoiceRouteRefused(lane, "an unreadable URL");
  }
  if (lane === "family") {
    if (u.protocol === "https:" && (u.hostname === "api.elevenlabs.io" || isSchoolVoiceUrl(u))) return;
    throw new VoiceRouteRefused(lane, u.hostname);
  }
  if (!isSchoolVoiceUrl(u)) throw new VoiceRouteRefused(lane, u.hostname);
}

function isSchoolVoiceUrl(u: URL): boolean {
  return u.protocol === "https:" && u.hostname === "api.cloudflare.com" && u.search === "" &&
    /^\/client\/v4\/accounts\/[^/]+\/ai\/run\/@cf\/(deepgram\/aura-2-en|openai\/whisper-large-v3-turbo)$/.test(u.pathname);
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** Every read-aloud request goes through here: the door first, then the network. */
export async function voiceFetch(lane: PrivacyLane | undefined, url: string, init: RequestInit, fetchImpl?: FetchLike): Promise<Response> {
  assertVoiceRoute(lane, url);
  return (fetchImpl ?? ((u, i) => fetch(u, i)))(url, init);
}

/** Text split at sentence ends (or spaces, or hard, when one sentence is too long) into pieces of at most max characters. */
export function splitForVoice(text: string, max = SCHOOL_VOICE_MAX_CHARS): string[] {
  const t = text.trim();
  if (!t) return [];
  if (t.length <= max) return [t];
  const pieces: string[] = [];
  let rest = t;
  while (rest.length > max) {
    const window = rest.slice(0, max + 1);
    let cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "), window.lastIndexOf("\n"));
    if (cut > 0) cut += 1;
    else cut = window.lastIndexOf(" ");
    if (cut <= 0) cut = max;
    pieces.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pieces.push(rest);
  return pieces.filter(Boolean);
}

export type SchoolVoiceResult =
  | { ok: true; audio: Uint8Array; characters: number }
  | { ok: false; reason: string };

/**
 * Cora reads the text on Workers AI. Any failure (no key, refusal, timeout, an empty or
 * non-audio answer) is { ok: false }; the caller answers with the browser-voice fallback and
 * never tries another voice service.
 */
export async function speakForSchool(
  text: string,
  opts: { env: (name: string) => string | undefined; fetchImpl?: FetchLike; timeoutMs?: number },
): Promise<SchoolVoiceResult> {
  const account = opts.env("CLOUDFLARE_ACCOUNT_ID");
  const token = opts.env("CLOUDFLARE_WORKERS_AI_TOKEN");
  if (!account || !token) return { ok: false, reason: "workers-ai-key-missing" };
  const pieces = splitForVoice(text);
  if (!pieces.length) return { ok: false, reason: "no-text" };
  const url = workersAiVoiceUrl(account);
  // All pieces at once (review of #199): one after another, a long page took up to 12 s a
  // piece and outlasted the app's 15 s wait. Together they take as long as the slowest one.
  const one = async (piece: string): Promise<Uint8Array | string> => {
    let res: Response;
    try {
      res = await voiceFetch("school", url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: piece, speaker: SCHOOL_VOICE.speaker, encoding: "mp3" }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? SCHOOL_VOICE_DEADLINE_MS),
      }, opts.fetchImpl);
    } catch (e) {
      if (e instanceof VoiceRouteRefused) throw e;
      return "workers-ai-timeout-or-network";
    }
    if (!res.ok) return `workers-ai-status:${res.status}`;
    const audio = await audioOf(res);
    if (!audio || audio.byteLength < 2) return "workers-ai-no-audio";
    return audio;
  };
  const results = await Promise.all(pieces.map(one));
  const failed = results.find((r): r is string => typeof r === "string");
  if (failed) return { ok: false, reason: failed };
  const parts = results as Uint8Array[];
  const total = parts.reduce((n, p) => n + p.byteLength, 0);
  const audio = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { audio.set(p, at); at += p.byteLength; }
  return { ok: true, audio, characters: pieces.reduce((n, p) => n + p.length, 0) };
}

/** The MP3 bytes from a Workers AI answer: raw audio, or JSON { result: { audio: base64 } }. */
async function audioOf(res: Response): Promise<Uint8Array | null> {
  const type = res.headers.get("content-type") ?? "";
  try {
    if (type.includes("json")) {
      const j = await res.json();
      const b64 = j?.result?.audio ?? j?.audio;
      if (typeof b64 !== "string" || !b64) return null;
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (!type.startsWith("audio/") && type !== "application/octet-stream") return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** Base64 of bytes, in chunks (large audio overflows String.fromCharCode's argument limit). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

export type SchoolVoiceStream =
  | { ok: true; body: ReadableStream<Uint8Array>; characters: number }
  | { ok: false; reason: string };

/**
 * Cora voices the text as a stream (voice mode): the first sound arrives in about 0.3 s instead of
 * after the whole reply is voiced. Raw 16-bit PCM, SCHOOL_VOICE_STREAM_RATE, mono. The answer must
 * start within startMs; the whole stream is cut at totalMs. Any failure before the stream starts
 * is { ok: false }; nothing else is tried.
 */
export async function streamForSchool(
  text: string,
  opts: { env: (name: string) => string | undefined; fetchImpl?: FetchLike; startMs?: number; totalMs?: number },
): Promise<SchoolVoiceStream> {
  const account = opts.env("CLOUDFLARE_ACCOUNT_ID");
  const token = opts.env("CLOUDFLARE_WORKERS_AI_TOKEN");
  if (!account || !token) return { ok: false, reason: "workers-ai-key-missing" };
  const t = text.trim();
  if (!t) return { ok: false, reason: "no-text" };
  const ctl = new AbortController();
  const total = setTimeout(() => ctl.abort(), opts.totalMs ?? 60_000);
  const start = setTimeout(() => ctl.abort(), opts.startMs ?? 6_000);
  let res: Response;
  try {
    res = await voiceFetch("school", workersAiVoiceUrl(account), {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text: t, speaker: SCHOOL_VOICE.speaker, encoding: "linear16", container: "none", sample_rate: SCHOOL_VOICE_STREAM_RATE }),
      signal: ctl.signal,
    }, opts.fetchImpl);
  } catch (e) {
    clearTimeout(total);
    clearTimeout(start);
    if (e instanceof VoiceRouteRefused) throw e;
    return { ok: false, reason: "workers-ai-timeout-or-network" };
  } finally {
    clearTimeout(start);
  }
  if (!res.ok || !res.body) {
    clearTimeout(total);
    return { ok: false, reason: `workers-ai-status:${res.status}` };
  }
  const reader = res.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      try {
        const { done, value } = await reader.read();
        if (done) { clearTimeout(total); c.close(); } else c.enqueue(value);
      } catch (e) {
        clearTimeout(total);
        c.error(e);
      }
    },
    cancel() { clearTimeout(total); ctl.abort(); },
  });
  return { ok: true, body, characters: t.length };
}
