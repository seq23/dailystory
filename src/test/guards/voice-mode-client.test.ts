// Voice mode on Cloudflare, the browser side: when a turn ends, and the clip the server hears
// (src/lib/voiceModeAudio.ts). A turn must end soon after the child stops (the wait they feel),
// never on a bump, never run past 15 s, and close the mic in a quiet room after 30 s.
import { describe, expect, it } from "vitest";
import {
  EndOfSpeech, END_SILENCE_MS, IDLE_LISTEN_MS, MAX_UTTERANCE_MS, PHASE_LABEL, encodeWav16k, parseSse, pcm16ToFloat32, rmsOf,
} from "@/lib/voiceModeAudio";
import { VOICE_MODE_MAX_AUDIO_BYTES } from "../../../supabase/functions/_shared/voiceMode";

const FRAME = 2048 / 48000 * 1000; // ~42.7 ms, the hook's frame at 48 kHz
const QUIET = 0.002;
const VOICE = 0.08;

function feed(vad: EndOfSpeech, rms: number, ms: number) {
  const events: string[] = [];
  for (let t = 0; t < ms; t += FRAME) events.push(vad.feed(rms, FRAME));
  return events;
}

describe("end of speech", () => {
  it("a turn ends after about END_SILENCE_MS of quiet once the child has spoken, not before", () => {
    const vad = new EndOfSpeech();
    feed(vad, QUIET, 500);
    expect(feed(vad, VOICE, 1200)).toContain("speech");
    const after = feed(vad, QUIET, END_SILENCE_MS + 2 * FRAME);
    const endAt = after.indexOf("end") * FRAME;
    expect(endAt).toBeGreaterThanOrEqual(END_SILENCE_MS - FRAME);
    expect(endAt).toBeLessThanOrEqual(END_SILENCE_MS + FRAME);
    expect(after.slice(0, after.indexOf("end")).every((e) => e === "speech")).toBe(true);
  });

  it("a short pause inside a sentence does not end the turn", () => {
    const vad = new EndOfSpeech();
    feed(vad, QUIET, 300);
    feed(vad, VOICE, 800);
    expect(feed(vad, QUIET, 400)).not.toContain("end");
    expect(feed(vad, VOICE, 400)).not.toContain("end");
  });

  it("a bump or click (one loud frame) is not speech", () => {
    const vad = new EndOfSpeech();
    feed(vad, QUIET, 300);
    expect(vad.feed(VOICE, FRAME)).toBe("waiting");
    expect(feed(vad, QUIET, 1500)).not.toContain("end");
  });

  it("a very short sound followed by quiet goes back to waiting, not a turn", () => {
    const vad = new EndOfSpeech();
    feed(vad, QUIET, 300);
    feed(vad, VOICE, 2 * FRAME);
    const after = feed(vad, QUIET, END_SILENCE_MS + 2 * FRAME);
    expect(after).not.toContain("end");
    expect(after).toContain("waiting");
  });

  it("a child who keeps talking is cut at 15 s, inside the server's limit", () => {
    const vad = new EndOfSpeech();
    feed(vad, QUIET, 200);
    const events = feed(vad, VOICE, MAX_UTTERANCE_MS + 500);
    expect(events).toContain("max");
    expect(44 + 32000 * (MAX_UTTERANCE_MS / 1000) + 32000 * 0.3).toBeLessThanOrEqual(VOICE_MODE_MAX_AUDIO_BYTES + 32000 * 0.3);
  });

  it("no speech for 30 s closes the microphone", () => {
    const vad = new EndOfSpeech();
    const events = feed(vad, QUIET, IDLE_LISTEN_MS + 100);
    expect(events[events.length - 1]).toBe("idle");
    expect(events.slice(0, -3)).not.toContain("idle");
  });

  it("a noisy classroom raises the bar: steady room noise is not speech", () => {
    const vad = new EndOfSpeech();
    const room = 0.02; // louder than the quiet-room threshold
    // Learning the room takes a few seconds of the first frames.
    const events = feed(vad, room * 0.5, 3000).concat(feed(vad, room, 3000));
    expect(vad.threshold()).toBeGreaterThan(0.012);
    expect(events.filter((e) => e === "speech").length).toBeLessThan(3);
  });
});

describe("the clip", () => {
  it("is 16 kHz, 16-bit mono WAV, down from the device's rate", () => {
    const second = new Float32Array(48000).map((_, i) => Math.sin(i / 10) * 0.5);
    const wav = encodeWav16k([second.subarray(0, 24000), second.subarray(24000)], 48000);
    const dv = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe("WAVE");
    expect(dv.getUint16(22, true)).toBe(1);
    expect(dv.getUint32(24, true)).toBe(16000);
    expect(dv.getUint16(34, true)).toBe(16);
    expect(dv.getUint32(40, true)).toBe(32000);
    expect(wav.byteLength).toBe(44 + 32000);
  });

  it("loudness is the root mean square of the frame", () => {
    expect(rmsOf(new Float32Array([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
    expect(rmsOf(new Float32Array(0))).toBe(0);
  });

  it("the button names each state the child can see", () => {
    expect(PHASE_LABEL).toEqual({ starting: "Starting...", listening: "Listening...", thinking: "Thinking...", speaking: "Speaking..." });
  });
});

describe("the streamed reply", () => {
  it("events are read as they complete; a half-arrived event waits for the rest", () => {
    const first = parseSse('event: meta\ndata: {"ok":true}\n\nevent: audio\ndata: AQA');
    expect(first.events).toEqual([{ event: "meta", data: '{"ok":true}' }]);
    expect(first.rest).toBe("event: audio\ndata: AQA");
    const second = parseSse(first.rest + "CAA==\n\nevent: end\ndata: {}\n\n");
    expect(second.events).toEqual([{ event: "audio", data: "AQACAA==" }, { event: "end", data: "{}" }]);
    expect(second.rest).toBe("");
  });

  it("16-bit PCM becomes samples between -1 and 1", () => {
    const s = pcm16ToFloat32(new Uint8Array([0x00, 0x80, 0xff, 0x7f, 0x00, 0x00]));
    expect([...s]).toEqual([-1, 0x7fff / 0x8000, 0]);
  });
});
