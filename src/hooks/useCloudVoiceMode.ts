// Voice mode on Cloudflare (her ruling 5 Dec 2026): for linked and school accounts, the reading helper hears the child, answers and speaks without ElevenLabs.
// The server decides who comes here (supabase/functions/elevenlabs-agent-signed-url answers
// { mode: "cloudflare" }); one turn is one call to voice-mode-turn.
//  - Tap the mic: the helper greets, then listens. The child just talks; a short silence ends
//    the turn (src/lib/voiceModeAudio.ts EndOfSpeech). The button shows Listening / Thinking /
//    Speaking. Tap again to stop.
//  - The clip lives in memory until it is sent, and is never saved. The conversation's words are
//    kept in memory for this session only (the last few turns go with each request) and dropped
//    when voice mode stops.
//  - Any failure: the device's own voice says "Let's try that again." once and listens again; a
//    second failure in a row stops voice mode. Never ElevenLabs.
// Guard: src/test/guards/voice-mode-client.test.ts.
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { DebugLogger } from "@/services/DebugLogger";
import { currentNarrationProvider } from "@/services/narrationRouter";
import {
  EndOfSpeech, PHASE_LABEL, PRE_ROLL_MS, base64ToBytes, bytesToBase64, encodeWav16k, parseSse, pcm16ToFloat32, rmsOf, type VoicePhase,
} from "@/lib/voiceModeAudio";

export const TRY_AGAIN = "Let's try that again.";
/** The helper's own limit (ElevenLabs agent max_duration_seconds 600). */
export const MAX_CONVERSATION_MS = 600_000;
/** The browser's wait for one turn: the server's stages add up to at most ~19 s. */
export const TURN_WAIT_MS = 20_000;
const HISTORY_TURNS = 6;

export type VoiceActionRunner = (action: string, args: { word?: string; answer?: string }) => void;
type Turn = { role: "child" | "helper"; text: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const w = () => window as any;

/** The device's own voice: the fallback when Cloudflare fails. Resolves when it has spoken. */
export function speakOnDevice(text: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "en-US";
      u.rate = 0.95;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      synth.speak(u);
    } catch {
      resolve();
    }
  });
}

/** An answer from voice-mode-turn: its "meta", and the open stream of the voice when Cora speaks. */
interface VoiceStream {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  meta: any;
  reader: ReadableStreamDefaultReader<Uint8Array>;
  rest: string;
}

/** Call voice-mode-turn. Null on any failure (the caller says "Let's try that again."). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function callVoiceMode(body: Record<string, unknown>, signal?: AbortSignal): Promise<{ meta: any; stream: VoiceStream | null } | null> {
  try {
    const res = await supabase.functions.invoke("voice-mode-turn", { body, ...(signal ? { signal } : {}) });
    if (res.error) return null;
    // A server-sent event stream comes back as the Response itself: read up to "meta".
    if (res.data instanceof Response && res.data.body) {
      const reader = res.data.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { events, rest } = parseSse(text);
        const meta = events.find((e) => e.event === "meta");
        if (meta) {
          // Events after meta in the same read are put back in front of the rest.
          const after = events.slice(events.indexOf(meta) + 1).map((e) => `event: ${e.event}\ndata: ${e.data}\n\n`).join("");
          const parsed = JSON.parse(meta.data);
          return { meta: parsed, stream: { meta: parsed, reader, rest: after + rest } };
        }
        const { done, value } = await reader.read();
        if (done) return null;
        text += decoder.decode(value, { stream: true });
      }
    }
    return { meta: res.data, stream: null };
  } catch {
    return null;
  }
}

export function useCloudVoiceMode(runAction: VoiceActionRunner) {
  const [phase, setPhaseState] = useState<VoicePhase>("off");
  const phaseRef = useRef<VoicePhase>("off");
  /** Read fresh after every wait: the child may have tapped stop meanwhile. */
  const isOff = () => phaseRef.current === "off";
  const ctxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const srcRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const playingRef = useRef<AudioBufferSourceNode | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const historyRef = useRef<Turn[]>([]);
  const failuresRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runActionRef = useRef(runAction);
  runActionRef.current = runAction;

  const setPhase = useCallback((p: VoicePhase) => {
    phaseRef.current = p;
    setPhaseState(p);
    const status = p === "off" ? "idle" : p === "thinking" || p === "starting" ? "processing" : p;
    window.dispatchEvent(new CustomEvent("voice:status", { detail: { status, system: "cloudflare" } }));
  }, []);

  /** Called inside the tap, before anything waits: iPad Safari only lets sound start from a tap. */
  const prepare = useCallback(() => {
    try {
      if (!ctxRef.current || ctxRef.current.state === "closed") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        ctxRef.current = new AC();
      }
      void ctxRef.current.resume();
      // An empty utterance in the tap lets the device voice speak later without one.
      window.speechSynthesis?.speak(new SpeechSynthesisUtterance(""));
    } catch (e) {
      DebugLogger.error("audio", "voice mode: audio could not start", e);
    }
  }, []);

  const stop = useCallback((note?: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    try { playingRef.current?.stop(); } catch { /* already stopped */ }
    playingRef.current = null;
    procRef.current?.disconnect();
    srcRef.current?.disconnect();
    procRef.current = null;
    srcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    try { window.speechSynthesis?.cancel(); } catch { /* none */ }
    // The conversation's words are dropped with the session.
    historyRef.current = [];
    failuresRef.current = 0;
    if (phaseRef.current !== "off") window.dispatchEvent(new CustomEvent("audio:stopped", { detail: { system: "charlotte" } }));
    setPhase("off");
    if (note) toast.info(note);
  }, [setPhase]);

  useEffect(() => () => stop(), [stop]);

  /**
   * Play the reply as it arrives: the "audio" events of the stream (16-bit PCM) are queued back
   * to back on the tap-unlocked audio context. Resolves when the last sound has played: true if
   * any sound played, false if none came (the caller then uses the device's voice).
   */
  const playStream = useCallback(async (stream: VoiceStream, onFirstSound: () => void): Promise<boolean> => {
    const ctx = ctxRef.current;
    if (!ctx) return false;
    const rate = Number(stream.meta.sampleRate) || 24000;
    const decoder = new TextDecoder();
    let text = stream.rest;
    let next = 0;
    let played = false;
    let pending: Float32Array[] = [];
    let pendingLen = 0;
    const flush = () => {
      if (!pendingLen) return;
      const buf = ctx.createBuffer(1, pendingLen, rate);
      const ch = buf.getChannelData(0);
      let at = 0;
      for (const p of pending) { ch.set(p, at); at += p.length; }
      pending = [];
      pendingLen = 0;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      // A small lead on the first piece, so the next one arrives before this one ends.
      next = Math.max(next, ctx.currentTime + (played ? 0.02 : 0.12));
      src.start(next);
      next += buf.duration;
      playingRef.current = src;
      if (!played) { played = true; onFirstSound(); }
    };
    try {
      for (;;) {
        const { events, rest } = parseSse(text);
        text = rest;
        let ended = false;
        for (const ev of events) {
          if (ev.event === "audio") {
            const samples = pcm16ToFloat32(base64ToBytes(ev.data));
            pending.push(samples);
            pendingLen += samples.length;
            // About 0.1 s at a time: few nodes, and the first sound soon.
            if (pendingLen >= rate / 10) flush();
          } else if (ev.event === "end") ended = true;
        }
        if (ended || isOff()) break;
        const { done, value } = await stream.reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
    } catch (e) {
      DebugLogger.error("audio", "voice mode: the reply stream broke off", e);
    }
    flush();
    void stream.reader.cancel().catch(() => {});
    if (!played) return false;
    // Wait for the queued sound to finish (or for stop).
    while (!isOff() && ctx.currentTime < next) await new Promise((r) => setTimeout(r, 50));
    return true;
  }, []);

  /** The reply: Cora's stream when there is one, else (or if it gives no sound) the device's voice. */
  const say = useCallback(async (text: string, stream: VoiceStream | null, onFirstSound: () => void = () => {}) => {
    setPhase("speaking");
    const played = stream ? await playStream(stream, onFirstSound) : false;
    if (!played && !isOff()) {
      onFirstSound();
      await speakOnDevice(text);
    }
  }, [playStream, setPhase]);

  const listenRef = useRef<() => void>(() => {});

  const sendTurn = useCallback(async (wav: Uint8Array, speechEndedAt: number) => {
    setPhase("thinking");
    const ctl = new AbortController();
    abortRef.current = ctl;
    const timer = setTimeout(() => ctl.abort(), TURN_WAIT_MS);
    const body = {
      audio: bytesToBase64(wav),
      title: String(w().__storyTitle || "").slice(0, 200),
      page: String(w().__pageContentString || "").slice(0, 4000),
      word: String(w().__hoveredWord || w().__lastSelectedWord || "").trim().slice(0, 60),
      history: historyRef.current.slice(-HISTORY_TURNS),
    };
    const answer = await callVoiceMode(body, ctl.signal);
    clearTimeout(timer);
    if (isOff()) return;
    const data = answer?.meta;

    if (data?.ok && data.heard === false) return listenRef.current();
    if (!data?.ok || typeof data.say !== "string") {
      failuresRef.current += 1;
      if (failuresRef.current >= 2) return stop("Voice mode needs a rest. Tap the microphone to try again.");
      await say(TRY_AGAIN, null);
      if (isOff()) return;
      return listenRef.current();
    }
    failuresRef.current = 0;
    if (typeof data.transcript === "string" && data.transcript) historyRef.current.push({ role: "child", text: data.transcript });
    historyRef.current.push({ role: "helper", text: data.say });
    historyRef.current = historyRef.current.slice(-HISTORY_TURNS);

    // How long the child waited: from the end of their speech to the first sound of the reply.
    await say(data.say, answer?.stream ?? null, () => {
      const waitedMs = Date.now() - speechEndedAt;
      (w().__voiceModeLatency ||= []).push({ waitedMs, server: data.timings ?? null, voice: answer?.stream ? "cora" : "device" });
      DebugLogger.log("audio", "voice mode turn", { waitedMs, server: data.timings, action: data.action });
    });
    if (isOff()) return;
    const action = typeof data.action === "string" ? data.action : "none";
    if (action !== "none") runActionRef.current(action, { word: data.word || undefined, answer: data.answer || undefined });
    // Reading the story aloud: the helper stays quiet (its own rule) and the mic closes.
    if (action === "play" || action === "stop") return stop();
    listenRef.current();
  }, [say, setPhase, stop]);

  const listen = useCallback(() => {
    const ctx = ctxRef.current;
    const stream = streamRef.current;
    if (!ctx || !stream || phaseRef.current === "off") return;
    procRef.current?.disconnect();
    srcRef.current?.disconnect();
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    const frameMs = (2048 / ctx.sampleRate) * 1000;
    const preRollFrames = Math.ceil(PRE_ROLL_MS / frameMs);
    const vad = new EndOfSpeech();
    const pre: Float32Array[] = [];
    const clip: Float32Array[] = [];
    let speaking = false;
    proc.onaudioprocess = (ev) => {
      if (phaseRef.current !== "listening") return;
      const frame = new Float32Array(ev.inputBuffer.getChannelData(0));
      const event = vad.feed(rmsOf(frame), frameMs);
      if (!speaking) {
        pre.push(frame);
        if (pre.length > preRollFrames) pre.shift();
        if (event === "speech") { speaking = true; clip.push(...pre); }
        if (event === "idle") stop("Tap the microphone when you want to talk.");
        return;
      }
      clip.push(frame);
      if (event === "waiting") { speaking = false; clip.length = 0; return; }
      if (event === "end" || event === "max") {
        proc.disconnect();
        src.disconnect();
        const speechEndedAt = Date.now() - vad.trailingQuietMs();
        void sendTurn(encodeWav16k(clip, ctx.sampleRate), speechEndedAt);
      }
    };
    src.connect(proc);
    proc.connect(ctx.destination);
    srcRef.current = src;
    procRef.current = proc;
    setPhase("listening");
  }, [sendTurn, setPhase, stop]);
  listenRef.current = listen;

  /** Start a conversation (after prepare() ran in the tap). The greeting goes through read-aloud. */
  const start = useCallback(async (greeting: string) => {
    if (phaseRef.current !== "off") return;
    setPhase("starting");
    window.dispatchEvent(new CustomEvent("audio:request", { detail: { system: "charlotte" } }));
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
    } catch {
      stop();
      toast.error("Microphone access required for voice commands");
      return;
    }
    timerRef.current = setTimeout(() => stop("That was a lot of talking! Tap the microphone to start again."), MAX_CONVERSATION_MS);
    if (greeting) {
      // The helper's fixed greeting, voiced by Cora on Workers AI; the device's voice if that fails
      // or the reader is on the browser voice tier.
      const answer = currentNarrationProvider() === 'browser' ? null : await callVoiceMode({ greet: true });
      if (isOff()) return;
      await say(greeting, answer?.stream ?? null);
      if (isOff()) return;
    }
    listen();
  }, [listen, say, setPhase, stop]);

  const active = phase !== "off";
  return {
    phase,
    active,
    phaseLabel: active ? PHASE_LABEL[phase as keyof typeof PHASE_LABEL] : null,
    prepare,
    start,
    stop: () => stop(),
    /** prepare() ran but ElevenLabs answered: let the audio context go. */
    release: () => { if (phaseRef.current === "off") { void ctxRef.current?.close().catch(() => {}); ctxRef.current = null; } },
  };
}
