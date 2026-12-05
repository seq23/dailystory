// Voice mode on Cloudflare, the browser side's plain parts (no React, no microphone): when the
// child has finished speaking, and the clip the server hears. Used by src/hooks/useCloudVoiceMode.ts.
// Guard: src/test/guards/voice-mode-client.test.ts.

/** Whisper is sent 16 kHz, 16-bit mono WAV (supabase/functions/_shared/voiceMode.ts). */
export const VOICE_MODE_SAMPLE_RATE = 16_000;
/** The browser stops a clip at 15 s; the server refuses longer ones. */
export const MAX_UTTERANCE_MS = 15_000;
/** Silence after speech that ends a turn. Part of the wait the child feels, so kept short. */
export const END_SILENCE_MS = 600;
/** Speech shorter than this is a bump or a click, not a turn. */
export const MIN_SPEECH_MS = 250;
/** Audio kept from just before speech starts, so the first sound is not cut. */
export const PRE_ROLL_MS = 300;
/** No speech for this long closes the microphone (a classroom is not listened to). */
export const IDLE_LISTEN_MS = 30_000;

export type VadEvent = "waiting" | "speech" | "end" | "max" | "idle";

/**
 * End-of-speech detection from the loudness of each audio frame. The quiet level of the room is
 * learned from the frames before speech, so a noisy classroom needs a louder voice to count.
 * Speech starts after two loud frames in a row; it ends after END_SILENCE_MS of quiet frames.
 */
export class EndOfSpeech {
  private floor = 0.004;
  private loudRun = 0;
  private speechMs = 0;
  private quietMs = 0;
  private waitedMs = 0;
  private started = false;

  /** Loudness needed to count as speech. */
  threshold(): number {
    return Math.max(0.012, this.floor * 3);
  }

  feed(rms: number, frameMs: number): VadEvent {
    const loud = rms > this.threshold();
    if (!this.started) {
      this.waitedMs += frameMs;
      if (loud) {
        this.loudRun += 1;
        if (this.loudRun >= 2) {
          this.started = true;
          this.speechMs = frameMs * this.loudRun;
          return "speech";
        }
      } else {
        this.loudRun = 0;
        // Learn the room slowly; one loud frame does not move it much.
        this.floor = this.floor * 0.95 + rms * 0.05;
      }
      return this.waitedMs >= IDLE_LISTEN_MS ? "idle" : "waiting";
    }
    this.speechMs += frameMs;
    if (this.speechMs >= MAX_UTTERANCE_MS) return "max";
    if (loud) {
      this.quietMs = 0;
      return "speech";
    }
    this.quietMs += frameMs;
    if (this.quietMs >= END_SILENCE_MS) {
      return this.speechMs - this.quietMs >= MIN_SPEECH_MS ? "end" : this.reset();
    }
    return "speech";
  }

  /** Too short to be a turn: listen again from the start, keeping what was learned of the room. */
  private reset(): VadEvent {
    this.started = false;
    this.loudRun = 0;
    this.speechMs = 0;
    this.quietMs = 0;
    return "waiting";
  }

  /** Milliseconds since the last loud frame (the trailing silence). */
  trailingQuietMs(): number {
    return this.quietMs;
  }
}

export function rmsOf(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return frame.length ? Math.sqrt(sum / frame.length) : 0;
}

/** The frames as a 16 kHz, 16-bit mono WAV (averaging down from the device's rate). */
export function encodeWav16k(frames: Float32Array[], inputRate: number): Uint8Array {
  const total = frames.reduce((n, f) => n + f.length, 0);
  const all = new Float32Array(total);
  let at = 0;
  for (const f of frames) { all.set(f, at); at += f.length; }
  const ratio = inputRate / VOICE_MODE_SAMPLE_RATE;
  const outLen = Math.max(0, Math.floor(total / ratio));
  const pcm = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.max(start + 1, Math.min(total, Math.floor((i + 1) * ratio)));
    let s = 0;
    for (let j = start; j < end; j++) s += all[j];
    const v = Math.max(-1, Math.min(1, s / (end - start)));
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  const out = new Uint8Array(44 + pcm.byteLength);
  const dv = new DataView(out.buffer);
  const text = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  text(0, "RIFF"); dv.setUint32(4, 36 + pcm.byteLength, true); text(8, "WAVE");
  text(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, VOICE_MODE_SAMPLE_RATE, true); dv.setUint32(28, VOICE_MODE_SAMPLE_RATE * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  text(36, "data"); dv.setUint32(40, pcm.byteLength, true);
  out.set(new Uint8Array(pcm.buffer), 44);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** What the mic button says in each state, so the child can see what the helper is doing. */
export const PHASE_LABEL = {
  starting: "Starting...",
  listening: "Listening...",
  thinking: "Thinking...",
  speaking: "Speaking...",
} as const;
export type VoicePhase = "off" | keyof typeof PHASE_LABEL;

export interface SseEvent { event: string; data: string }

/** Complete server-sent events in the text so far, and the unfinished rest to keep. */
export function parseSse(text: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const blocks = text.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (data.length) events.push({ event, data: data.join("\n") });
  }
  return { events, rest };
}

/** 16-bit little-endian PCM bytes as samples between -1 and 1. */
export function pcm16ToFloat32(bytes: Uint8Array): Float32Array {
  const n = Math.floor(bytes.length / 2);
  const out = new Float32Array(n);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, n * 2);
  for (let i = 0; i < n; i++) out[i] = dv.getInt16(i * 2, true) / 0x8000;
  return out;
}
