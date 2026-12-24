import { expect, test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

// A paid reader on a phone taps Read: the page text, first name included, goes to the
// app's own voice function (Cloudflare Workers AI behind it) and the answer plays; when
// no audio comes back the device voice reads it. The browser never talks to ElevenLabs,
// and no talking-helper button is shown. Invented fixtures only.
test.use({
  viewport: { width: 390, height: 844 },
  // A pretend microphone that beeps, so the coach has sound to record.
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const FIRST_PAGE = 'Pip walks to a big tree. A bird sits on a low branch. Pip sees a blue door and a small red key.';
// The read button's accessible name (en.json audioReading.playAudio); its visible word is "Read".
const READ_BUTTON = 'Play audio reading';

/** About a second of silent MP3 (MPEG-1 layer III, 128 kbps, 44.1 kHz, mono), the shape the voice answers in. */
function silentMp3(): string {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: 40 }, () => frame)).toString('base64');
}

/** Records what the page plays and what it hands to the device voice. */
async function recordSound(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __spoken: string[]; __played: number; __ended: number };
    w.__spoken = [];
    w.__played = 0;
    w.__ended = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      w.__played += 1;
      this.addEventListener('ended', () => { w.__ended += 1; }, { once: true });
      return play.call(this);
    };
    if ('speechSynthesis' in window) {
      SpeechSynthesis.prototype.speak = function (u: SpeechSynthesisUtterance) {
        w.__spoken.push(u.text);
        setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 50);
      };
    }
  });
}

const sound = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { __spoken: string[]; __played: number; __ended: number };
  return { spoken: w.__spoken.join(' '), played: w.__played, ended: w.__ended };
});

/** A paid reader signed in, a story written and on screen. */
async function openStory(page: Page) {
  const outside: string[] = [];
  page.on('request', (r) => { if (/elevenlabs/i.test(new URL(r.url()).host)) outside.push(r.url()); });
  page.on('websocket', (ws) => { if (/elevenlabs/i.test(ws.url())) outside.push(ws.url()); });
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript(() => localStorage.setItem('storyImagesEnabled', '0'));
  await recordSound(page);
  const user = makeUser();
  const state = await mockSupabase(page, { user, story: { success: true, pages: [FIRST_PAGE] }, tables: {
    child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
    subscribers: [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }],
  } });
  await signInAs(page, user);
  await page.goto('/');
  await page.getByRole('button', { name: 'Only needed', exact: true }).click();
  await page.getByRole('button', { name: /create your first story/i }).click();
  const dialog = page.getByTestId('new-story-dialog');
  await dialog.getByRole('button', { name: /\+ space/i }).click();
  await dialog.getByTestId('write-story').click();
  await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('Pip walks', { timeout: 20_000 });
  return { state, outside };
}

/** What every walk ends on: no helper, no call to ElevenLabs, no error on screen, nothing wider than the phone. */
async function expectClean(page: Page, calls: { fn: string }[], outside: string[]) {
  expect(calls.filter((c) => c.fn === 'elevenlabs-agent-signed-url')).toEqual([]);
  expect(outside).toEqual([]);
  await expect(page.getByText(/connection failed/i)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a paid reader hears the story voice play, with no voice helper, on a phone (${colorScheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    const { state, outside } = await openStory(page);
    const sent: unknown[] = [];
    await page.route('**/functions/v1/elevenlabs-tts-smart', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      sent.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ audio_base64: silentMp3() }) });
    });

    const read = page.getByRole('button', { name: READ_BUTTON, exact: true });
    await expect(read).toBeVisible();
    await expect(page.getByRole('button', { name: /buddy|charlotte|voice chat/i })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`read-aloud-${colorScheme}.png`) });
    await read.click();

    await expect.poll(async () => (await sound(page)).ended, { timeout: 20_000 }).toBeGreaterThan(0);
    expect(JSON.stringify(sent[0])).toContain('Pip walks');
    // The server voice played, so the device voice stayed quiet.
    expect((await sound(page)).spoken).toBe('');
    await expectClean(page, state.calls, outside);
  });
}

test('with no audio from the voice service the device voice reads the page on a phone', async ({ page }) => {
  // The shared mock answers the voice function with no audio.
  const { state, outside } = await openStory(page);
  await page.getByRole('button', { name: READ_BUTTON, exact: true }).click();
  await expect.poll(async () => (await sound(page)).spoken, { timeout: 30_000 }).toContain('Pip walks');
  expect(state.calls.filter((c) => c.fn === 'elevenlabs-tts-smart').length).toBeGreaterThan(0);
  expect((await sound(page)).played).toBe(0);
  await expectClean(page, state.calls, outside);
});

// A school clip the server could not hear (voice-to-text answers 503 HEARING_UNAVAILABLE, no
// other service tries it): the child is asked to say it again, on the coach's own screen.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`when the server cannot hear the clip the coach asks the child to try again, on a phone (${colorScheme})`, async ({ page, context }, testInfo) => {
    await context.grantPermissions(['microphone']);
    await page.emulateMedia({ colorScheme });
    const { state, outside } = await openStory(page);
    let clips = 0;
    await page.route('**/functions/v1/voice-to-text', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      clips += 1;
      await route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: "We couldn't hear that just now. Please try again.", code: 'HEARING_UNAVAILABLE' }) });
    });

    await page.getByRole('button', { name: /coach/i }).first().click();
    const start = page.getByRole('button', { name: /Start Reading/ });
    await start.click({ timeout: 45_000 });
    await page.waitForTimeout(3_000);
    await page.getByRole('button', { name: /Stop Reading/ }).click();

    const again = page.getByTestId('coach-no-speech');
    await expect(again).toBeVisible({ timeout: 20_000 });
    await expect(again).toContainText('Tap Start Reading');
    // The clip really went out, so the line is the server's answer and not the silence check.
    expect(clips).toBe(1);
    await expect(page.getByTestId('coach-refused')).toHaveCount(0);
    await again.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`could-not-hear-${colorScheme}.png`) });
    await expectClean(page, state.calls, outside);
  });
}
