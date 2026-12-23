// @vitest-environment node
// TEMPORARY: real Workers AI calls from a runner, on synthetic TEST audio. Removed by the next commit.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { handleVoiceToText, type VoiceToTextDeps } from '../../../supabase/functions/_shared/voiceToText';
import { workersAiTranscribe } from '../../../supabase/functions/_shared/schoolSpeech';

const hosts: string[] = [];
const realFetch = globalThis.fetch;
vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
  hosts.push(new URL(String(input)).host);
  return realFetch(input, init);
});

const cost = vi.fn();
const deps: VoiceToTextDeps = {
  guard: async () => ({ caller: { kind: 'user', id: 'test-runner' }, refused: null }),
  readAloud: () => ({
    subscriberRow: async () => null,
    practiceHit: async () => ({ allowed: true, used: 1, limit: 5 }),
    report: () => {},
  }) as never,
  lane: async () => 'school',
  schoolTranscribe: async (clip) => {
    const r = await workersAiTranscribe(clip, (name) => process.env[name]);
    console.log(`REAL | raw | ${clip.language ?? 'auto'} | ${JSON.stringify(r.text)}`);
    return r;
  },
  transcribe: async () => { throw new Error('OpenAI must not be called for a school account'); },
  logCost: cost,
};

const hear = async (file: string, body: Record<string, unknown>) => {
  const audio = readFileSync(`/tmp/clips/${file}`).toString('base64');
  const res = await handleVoiceToText(
    new Request('https://fn/voice-to-text', { method: 'POST', body: JSON.stringify({ audio, ...body }) }), deps, {});
  const out = await res.json();
  console.log(`REAL | ${file} | ${res.status} | ${JSON.stringify(out.text ?? out.code)}`);
  return { status: res.status, text: String(out.text ?? '') };
};

describe('real school hearing on synthetic TEST audio', () => {
  it.each([
    ['en', 'webm'], ['es', 'webm'], ['fr', 'webm'], ['pt', 'webm'],
    ['zh', 'mp4'], ['hi', 'mp4'], ['ar', 'mp4'], ['ur', 'mp4'],
  ])('a spoken "next page" in %s (%s) is heard as the command', async (language, ext) => {
    const r = await hear(`${language}.${ext}`, { mode: 'command', language });
    expect(r.status).toBe(200);
    expect(r.text).not.toBe('');
  }, 30_000);

  it('a read-aloud sentence comes back as words', async () => {
    const r = await hear('sentence.webm', { sentence: 'The fox runs to the old red barn.' });
    expect(r.status).toBe(200);
    expect(r.text.toLowerCase()).toContain('barn');
  }, 30_000);

  it('silence is answered, not failed', async () => {
    expect((await hear('silence.webm', { mode: 'command', language: 'en' })).status).toBe(200);
  }, 30_000);

  it('only Cloudflare was called', () => {
    expect(hosts.length).toBeGreaterThanOrEqual(10);
    expect([...new Set(hosts)]).toEqual(['api.cloudflare.com']);
    console.log(`REAL | hosts | ${hosts.length} calls to ${[...new Set(hosts)].join(', ')}`);
  });
});
