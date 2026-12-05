// Voice mode latency, run by hand only (it calls real Workers AI and costs a fraction of a cent):
// it skips unless LIVE_VOICE_MEASURE is set. The real voice-mode-turn function runs through
// ./harness.ts in "live" mode, so Whisper, the children's text route and Cora are called for real,
// with TEST clips only (a synthetic voice reading TEST questions; no child). Results go to
// LIVE_VOICE_MEASURE (a JSON file): each stage's time, and timings.totalMs, the time from the
// request to Cora's first sound.
//   LIVE_VOICE_MEASURE=out.json LIVE_VOICE_CLIPS=<dir of 16 kHz mono WAVs> vitest run src/test/edge/voice-mode-measure.test.ts
// Keys come from the environment (CLOUDFLARE_WORKERS_AI_TOKEN + CLOUDFLARE_ACCOUNT_ID).
import { describe, it } from "vitest";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { edgeState } from "./state";
import { ENV, runFunction, tokenFor } from "./harness";

const OUT = process.env.LIVE_VOICE_MEASURE;
const CLIPS = process.env.LIVE_VOICE_CLIPS;
const USER_TOKEN = tokenFor("authenticated", "user-1");
const PAGE = "The bear sat by the river. His honey jar was empty, and he missed his friend the owl. The owl had flown south for the winter.";

describe.skipIf(!OUT || !CLIPS)("voice mode latency, live (by hand)", () => {
  it("each TEST clip: hearing, reply and voice times", async () => {
    const s = edgeState();
    s.env = { ...ENV, CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID!, CLOUDFLARE_WORKERS_AI_TOKEN: process.env.CLOUDFLARE_WORKERS_AI_TOKEN!, OPENAI_API_KEY: "" };
    s.userIdFor = (t) => (t === USER_TOKEN ? "user-1" : null);
    s.rpc = { paid_call_hit: null, institution_ai_lane: "school" };
    const rows: unknown[] = [];
    for (const f of readdirSync(CLIPS!).filter((x) => x.endsWith(".wav")).sort()) {
      const audio = readFileSync(join(CLIPS!, f)).toString("base64");
      const t0 = Date.now();
      const r = await runFunction("voice-mode-turn", new Request("https://project.supabase.test/functions/v1/voice-mode-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${USER_TOKEN}` },
        body: JSON.stringify({ audio, title: "TEST The Sleepy Bear", page: PAGE, word: "river", history: [] }),
      }), "live");
      // A streamed answer: "meta" (sent when Cora's first sound arrives), "audio" events, "end".
      const blocks = r.text.split("\n\n").filter(Boolean);
      const data = (name: string) => blocks.filter((b) => b.startsWith(`event: ${name}`)).map((b) => b.slice(b.indexOf("data: ") + 6));
      const j = JSON.parse(data("meta")[0] ?? r.text);
      const pcm = data("audio").reduce((n, b64) => n + Buffer.from(b64, "base64").length, 0);
      rows.push({ clip: f, stage: j.stage, failLog: r.logs.filter((l) => l.includes("[voice-mode]") && l.includes("failed")), wholeStreamMs: Date.now() - t0, ok: j.ok, heard: j.transcript, say: j.say, action: j.action, voice: j.voice, timings: j.timings, audioSeconds: pcm / 48000, end: data("end")[0] });
    }
    writeFileSync(OUT!, JSON.stringify(rows, null, 2));
  }, 180_000);
});
