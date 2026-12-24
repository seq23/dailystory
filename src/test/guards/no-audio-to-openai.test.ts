/**
 * No reader's voice recording goes to OpenAI: every account's clip is heard by Cloudflare
 * Workers AI (supabase/functions/_shared/workersSpeech.ts). OpenAI stays the backup for
 * story TEXT, so its host cannot be banned outright; its two allowed addresses are listed,
 * and every way of sending it audio is refused, anywhere under supabase/functions.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(__dirname, "../../..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
    return /\.(ts|tsx|js|mjs|json)$/.test(name) ? [path] : [];
  });
}

const files = sources(join(root, "supabase/functions")).map((path) => ({
  name: relative(root, path),
  // Whole-line comments describe; they send nothing.
  code: readFileSync(path, "utf8").split("\n").filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line)).join("\n"),
}));

/** Text only: the story-text backup and the admin's fixed-prompt pictures. */
const ALLOWED = ["https://api.openai.com/v1/chat/completions", "https://api.openai.com/v1/images/generations"];

/** Audio endpoints, the SDK's audio calls, realtime sessions and audio inside a chat message. */
const AUDIO = /\/v1\/audio\/|audio\/(transcriptions|translations)|\.audio\.(transcriptions|translations)|\/v1\/realtime|input_audio|whisper-1|gpt-4o(-mini)?-transcribe/i;

describe("no voice recording reaches OpenAI", () => {
  it("reads the functions it guards", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.map((f) => f.name)).toEqual(expect.arrayContaining([
      "supabase/functions/voice-to-text/index.ts",
      "supabase/functions/_shared/voiceToText.ts",
      "supabase/functions/_shared/workersSpeech.ts",
    ]));
  });

  it("no function names an OpenAI way to send audio", () => {
    expect(files.filter((f) => AUDIO.test(f.code)).map((f) => `${f.name}: ${f.code.match(AUDIO)![0]}`)).toEqual([]);
  });

  it("every OpenAI address in a function is one of the text ones", () => {
    const seen = files.flatMap((f) => (f.code.match(/[\w:/.-]*api\.openai\.com[\w/.${}-]*/g) ?? []).map((url) => ({ file: f.name, url })));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen.filter(({ url }) => !ALLOWED.includes(url))).toEqual([]);
  });

  // The speech path takes the recording: nothing it is built from may name OpenAI or a key of its.
  it("the files that handle a clip do not know OpenAI", () => {
    for (const name of ["voice-to-text/index.ts", "_shared/voiceToText.ts", "_shared/workersSpeech.ts"]) {
      const file = files.find((f) => f.name === `supabase/functions/${name}`)!;
      expect(file.code, name).not.toMatch(/openai\.com|OPENAI/);
    }
  });
});
