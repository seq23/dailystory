// Temporary proof walk (check branch only, never merged): which words light up while a story is read,
// and which words can be tapped, for a guest, a free account and Premium.
import { expect, test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

const PAGES = [
  'The little fox walks past the quiet pond and finds a tiny red boat. They test the sail together. Test it again.',
  'The boat has a soft green sail and one small silver bell on a string.',
  'The little fox rings the bell, and a sleepy frog looks up from a leaf.',
  'The frog asks to come along, so they push the boat into the water.',
  'A warm wind carries them past tall reeds and a family of brown ducks.',
  'At sunset they drift home, and the little fox says goodnight to the pond.',
];

// 20 seconds of silence: MPEG1 layer III frames of 417 bytes, about 26 ms each
function silence(): string {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: 770 }, () => frame)).toString('base64');
}

type Who = 'guest' | 'free' | 'premium-grade-2' | 'premium-grade-6';

async function open(page: Page, who: Who) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('storyImagesEnabled', '0');
    localStorage.setItem('cookie-consent-status', 'essential');
    const w = window as unknown as { __lit: string[]; __spoken: string[]; __boundaries: number };
    w.__lit = [];
    w.__spoken = [];
    w.__boundaries = 0;
    // A device voice that DOES report each word, as Safari and desktop Chrome local voices do
    SpeechSynthesis.prototype.speak = function (u: SpeechSynthesisUtterance) {
      w.__spoken.push(u.text);
      const starts = [...u.text.matchAll(/\S+/g)].map((m) => m.index ?? 0);
      starts.forEach((charIndex, i) => setTimeout(() => {
        w.__boundaries += 1;
        u.onboundary?.({ name: 'word', charIndex } as unknown as SpeechSynthesisEvent);
      }, 200 * (i + 1)));
      setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 200 * (starts.length + 2));
    };
    new MutationObserver((changes) => {
      for (const change of changes) {
        const el = change.target as HTMLElement;
        if (el.classList?.contains('highlighted')) w.__lit.push(el.getAttribute('data-word-index') ?? '?');
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] });
  });
  const user = who === 'guest' ? null : makeUser();
  const grade = who === 'premium-grade-6' ? '6' : '2';
  const state = await mockSupabase(page, { user, story: { success: true, pages: PAGES, story: PAGES.join('\n\n') }, tables: user ? {
    child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: who === 'premium-grade-6' ? 11 : 7, grade_level: grade, avatar: { type: 'prefer-not-to-answer' } }],
    subscribers: who.startsWith('premium') ? [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }] : [],
  } : {} });
  await page.route('**/functions/v1/elevenlabs-tts-smart', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ audio_base64: silence() }) });
  });
  if (user) await signInAs(page, user);
  await page.goto('/');
  await page.getByRole('button', { name: /create your first story/i }).click();
  if (who === 'guest') {
    await page.locator('#name').fill('Pip');
    const pick = async (nth: number, option: RegExp) => {
      await page.getByRole('combobox').nth(nth).click();
      await page.getByRole('option', { name: option }).first().click();
    };
    await pick(0, /^7 /);
    await pick(1, /2/);
    await page.getByRole('button', { name: /skip and create story now/i }).click();
  } else {
    const dialog = page.getByTestId('new-story-dialog');
    await dialog.getByRole('button', { name: /^\+ / }).first().click();
    await dialog.getByTestId('write-story').click();
  }
  await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('little fox', { timeout: 30_000 });
  return state;
}

for (const who of ['guest', 'free', 'premium-grade-2', 'premium-grade-6'] as const) {
  test(`highlight and taps: ${who}`, async ({ page }, info) => {
    test.setTimeout(150_000);
    const state = await open(page, who);
    await page.waitForTimeout(3_000);
    const words = await page.locator('[data-word-index]:visible').evaluateAll((els) => els.map((el) => ({
      word: (el.textContent ?? '').trim(),
      underlined: getComputedStyle(el).textDecorationLine.includes('underline') || [...el.querySelectorAll('*')].some((c) => getComputedStyle(c).textDecorationLine.includes('underline')),
    })));

    await page.getByRole('button', { name: 'Play audio reading', exact: true }).click();
    await page.waitForTimeout(4_000);
    await page.screenshot({ path: info.outputPath(`reading-${who}.png`) });
    await page.waitForTimeout(8_000);
    const read = await page.evaluate(() => {
      const w = window as unknown as { __lit: string[]; __spoken: string[]; __boundaries: number };
      return { lit: [...new Set(w.__lit)], spokeOnDevice: w.__spoken.length, boundaries: w.__boundaries };
    });
    const premiumVoice = state.calls.filter((c) => c.fn === 'elevenlabs-tts-smart').length;

    await page.reload();
    await page.waitForTimeout(100);
    console.log(`PROOF ${who} read ${JSON.stringify({ ...read, premiumVoice })}`);
    console.log(`PROOF ${who} underlined ${words.filter((w) => w.underlined).length}/${words.length}; not: ${words.filter((w) => !w.underlined).map((w) => w.word).join(' ')}`);
  });

  test(`tapping a capital and a small word: ${who}`, async ({ page }) => {
    test.setTimeout(150_000);
    await open(page, who);
    await page.waitForTimeout(3_000);
    for (const word of ['The', 'They', 'Test', 'little', 'fox', 'together']) {
      const target = page.locator('[data-word-index]:visible').filter({ hasText: new RegExp(`^${word}[.,]?$`) }).first();
      if (!(await target.count())) {
        console.log(`PROOF ${who} tap ${word}: not on screen`);
        continue;
      }
      const spokeBefore = await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length);
      await target.click();
      await page.waitForTimeout(1_200);
      const dialogs = await page.getByRole('dialog').count();
      const spoke = (await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)) - spokeBefore;
      console.log(`PROOF ${who} tap ${word}: opens=${dialogs > 0} spoke=${spoke}`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
    }
  });
}
