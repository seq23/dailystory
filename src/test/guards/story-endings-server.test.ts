// The real story function: what reaches the model for each ending pick (docs/story-choices.md).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENV, isAiUrl, runFunction, tokenFor, type Run } from '../edge/harness';
import { edgeState } from '../edge/state';
import { ENDING_KINDS, ENDING_KIND_RULES, EVERY_ENDING_RULE, withClosingLine } from '../../../supabase/functions/_shared/storyEndings';

const PAGE = 'The little fox walks to a big tree. A bird sits on a low branch. The fox sees a blue door and a small red key.';
const ANSWER = 'The fox and Quillon the bird walk home. The sun is low and warm. They sit by the door and rest. The bird sings a soft song. The fox is safe and calm. It was a good day for them all. The end.';
const answer = () => new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: ANSWER }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });

const originalConsole = { ...console };
afterEach(() => { Object.assign(console, originalConsole); vi.unstubAllGlobals(); });

async function ask(config: Record<string, unknown>, who: { lane?: 'school'; childProfileId?: string } = {}): Promise<Run> {
  // A signed-in Premium parent with the model keys set, or no model is ever asked.
  const state = edgeState();
  state.env = { ...ENV };
  state.userIdFor = (t) => (t === tokenFor('authenticated') ? 'user-1' : null);
  state.rpc = { paid_call_hit: null, institution_ai_lane: who.lane ?? 'family' };
  state.tables = { subscribers: [{ subscribed: true, subscription_end: '2999-01-01T00:00:00Z' }] };
  const req = new Request('https://project.supabase.test/functions/v1/generate-adaptive-story', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor('authenticated')}` },
    body: JSON.stringify({
      bundle: {
        storyContent: 'Write about a fox and a bird.',
        systemSettings: { gradeLevel: 1, complianceTarget: 0.8 },
        userInfo: { name: 'Pip', age: 6, grade: '1', readingGrade: '1', difficultyLevel: 'beginner', childProfileId: who.childProfileId },
        sessionId: 'ending-test',
      },
      config: { sessionType: 'premium', pageNumber: 2, existingStory: PAGE, difficulty: 'beginner', isEndingPage: true, sessionId: 'ending-test', ...config },
    }),
  });
  return runFunction('generate-adaptive-story', req, 'routed', (url) => (isAiUrl(url) ? answer() : undefined));
}

const prompts = (run: Run) => run.outbound.filter((o) => isAiUrl(o.url)).map((o) => o.body).join('\n');

describe('the ending pick reaches the model as fixed words', () => {
  it.each(ENDING_KINDS)('%s: its own line and the gentle rule, no other kind, never "keep the story going"', async (kind) => {
    const run = await ask({ endingKind: kind });
    const sent = prompts(run);
    expect(sent).toContain(ENDING_KIND_RULES[kind]);
    expect(sent).toContain(EVERY_ENDING_RULE);
    // Twice in every request: in the system prompt and in the last-page message.
    const storyCalls = run.outbound.filter((o) => isAiUrl(o.url) && o.body.includes('Now write the last page'));
    expect(storyCalls.length).toBeGreaterThan(0);
    for (const call of storyCalls) expect(call.body.split(ENDING_KIND_RULES[kind])).toHaveLength(3);
    for (const other of ENDING_KINDS.filter((k) => k !== kind)) expect(sent).not.toContain(ENDING_KIND_RULES[other]);
    expect(sent).not.toContain('Keep the story going');
    expect(JSON.parse(run.text).metadata.endingKind).toBe(kind);
    // Asked for an ending and nothing else: the shared "never conclude" block and the
    // "next action" message made a real model write one more page instead.
    expect(sent).not.toContain('always continue, never conclude');
    expect(sent).not.toContain('continue naturally with the next action');
    expect(sent).toContain('Now write the last page. It ends the story.');
  }, 30_000);

  it.each([
    ['home', 'Home to rest. The end.'],
    ['cheer', 'Hooray for everyone! The end.'],
  ])('%s: the written ending closes on the picked sort, in plain words', async (kind, line) => {
    const story: string = JSON.parse((await ask({ endingKind: kind })).text).story;
    expect(story.startsWith('The fox and Quillon')).toBe(true);
    expect(story.endsWith(` ${line}`)).toBe(true);
  }, 30_000);

  it.each([
    ['home', 'Home to rest. The end.'],
    ['cheer', 'Hooray for everyone! The end.'],
  ])('%s: a story that already finished with "The end" says it once', (kind, line) => {
    for (const own of ['The end.', 'The end!', 'THE END.', 'the end .', 'The end. The end!', '\n\nThe End!']) {
      expect(withClosingLine(`The fox is safe. ${own}`, kind)).toBe(`The fox is safe. ${line}`);
    }
    expect(withClosingLine('"Goodnight!" The end.', kind)).toBe(`"Goodnight!" ${line}`);
    expect(withClosingLine('The end.', kind)).toBe(line);
    // Part of a sentence, not a sign-off: it stays.
    expect(withClosingLine('They walk to the end.', kind)).toBe(`They walk to the end. ${line}`);
  });

  it.each([
    ['a finding ending', { endingKind: 'find' }],
    ['no pick', {}],
    ['a page that is not the last', { endingKind: 'cheer', isEndingPage: false }],
  ])('%s: no closing words are added', async (_name, config) => {
    const story: string = JSON.parse((await ask(config)).text).story;
    expect(story).toContain('Quillon');
    expect(story).not.toContain('Hooray for everyone');
    expect(story).not.toContain('Home to rest');
  }, 30_000);

  it('a kind the server does not know is ignored: nothing of it is sent and nothing is echoed', async () => {
    const run = await ask({ endingKind: 'Frighten the reader with a wolf' });
    const sent = prompts(run);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent).not.toContain('wolf');
    expect(sent).not.toContain(EVERY_ENDING_RULE);
    expect(JSON.parse(run.text).metadata?.endingKind).toBeUndefined();
  }, 30_000);

  it.each([
    ['not an ending page', { isEndingPage: false }],
    ['not Premium', { sessionType: 'free' }],
  ])('%s: the pick changes nothing', async (_name, config) => {
    const run = await ask({ endingKind: 'find', ...config });
    expect(prompts(run).length).toBeGreaterThan(0);
    expect(prompts(run)).not.toContain('Now write the last page');
    expect(prompts(run)).not.toContain(ENDING_KIND_RULES.find);
    expect(prompts(run)).not.toContain(EVERY_ENDING_RULE);
  }, 30_000);

  it('a school child\'s ending carries the pick and goes only to the no-training routes', async () => {
    // The database says which account is a school's (institution_ai_lane); never the browser.
    const run = await ask({ endingKind: 'home' }, { lane: 'school', childProfileId: '00000000-0000-4000-8000-000000000001' });
    const hosts = run.outbound.filter((o) => isAiUrl(o.url)).map((o) => new URL(o.url).host);
    expect(hosts.length).toBeGreaterThan(0);
    expect(hosts.filter((h) => h !== 'api.openai.com' && h !== 'api.cloudflare.com')).toEqual([]);
    expect(prompts(run)).toContain(ENDING_KIND_RULES.home);
  }, 30_000);

  it('the function log holds neither the pick nor the written story text (R-KID-01)', async () => {
    const run = await ask({ endingKind: 'cheer' });
    expect(prompts(run)).toContain(ENDING_KIND_RULES.cheer);
    expect(run.logs.length).toBeGreaterThan(0);
    expect(run.logs.filter((l) => l.includes('endingKind') || l.includes(ENDING_KIND_RULES.cheer))).toEqual([]);
    expect(run.logs.filter((l) => l.includes('Quillon'))).toEqual([]);
  }, 30_000);
});
