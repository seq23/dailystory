import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

// "End without saving" is a promise to the parent: the story is gone. Nothing may bring it back,
// not a reload, not the Back button, not going home, not My Stories.

const FIRST = 'The little fox walks past the quiet pond and finds a tiny red boat.';

// A guest's story needs six pages: with fewer the reader falls back to a built-in one.
const PAGES = [
  FIRST,
  'The boat has a soft green sail and one small silver bell on a string.',
  'The little fox rings the bell, and a sleepy frog looks up from a leaf.',
  'The frog asks to come along, so they push the boat into the water.',
  'A warm wind carries them past tall reeds and a family of brown ducks.',
  'At sunset they drift home, and the little fox says goodnight to the pond.',
];

type Who = 'guest' | 'free account' | 'Premium';

async function writeStory(page: Page, who: Who) {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('storyImagesEnabled', '0');
    localStorage.setItem('cookie-consent-status', 'essential');
  });
  const user = who === 'guest' ? null : makeUser();
  const state = await mockSupabase(page, { user, story: { success: true, pages: PAGES, story: PAGES.join('\n\n') }, tables: user ? {
    child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
    subscribers: who === 'Premium' ? [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }] : [],
  } : {} });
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
  await expect(page.getByText(FIRST.slice(0, 26)).first()).toBeVisible({ timeout: 30_000 });
  return state;
}

/** The phone's bottom dock. */
const dock = (page: Page) => page.locator('nav').filter({ has: page.locator('button svg.lucide-square') });

/** Both kinds of parent end from the phone dock. A guest has nothing to save, so the dock asks twice. */
async function endWithoutSaving(page: Page, who: Who) {
  await dock(page).getByRole('button', { name: 'End Session', exact: true }).click();
  if (who === 'guest') await dock(page).getByRole('button', { name: 'Tap again to end', exact: true }).click();
  else await page.getByRole('button', { name: 'End without saving', exact: true }).click();
  await expect(page).toHaveURL(/session-ended/, { timeout: 20_000 });
}

/** The reader and its words are not on screen, after the app has had time to restore anything. */
async function gone(page: Page, testInfo: TestInfo, after: string) {
  await page.waitForLoadState('load');
  // Restoring runs after sign-in and the screen settle; give it the same time it needs to show a story.
  await page.waitForTimeout(3_000);
  const name = after.replace(/\W+/g, '-');
  await page.screenshot({ path: testInfo.outputPath(`${name}-320.png`) });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath(`${name}-390.png`) });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.soft(page.getByText(FIRST.slice(0, 26)), `the ended story is back after ${after}`).toHaveCount(0, { timeout: 1_000 });
  await expect.soft(page.getByTestId('story-text-scroll-mobile'), `a reader is open after ${after}`).not.toBeVisible({ timeout: 1_000 });
  await expect.soft(page.locator('#timer-display'), `a reading timer is on screen after ${after}`).toHaveCount(0, { timeout: 1_000 });
}

/** Everything the browser still holds that has the ended story's words in it. */
const stored = (page: Page) => page.evaluate((words) => [localStorage, sessionStorage]
  .flatMap((store) => Object.keys(store).filter((key) => (store.getItem(key) ?? '').includes(words))), FIRST.slice(0, 26));

for (const who of ['guest', 'free account', 'Premium'] as const) {
  test(`${who}: a story ended without saving does not come back on Back`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await writeStory(page, who);
    await endWithoutSaving(page, who);
    await page.goBack();
    await gone(page, testInfo, 'the Back button, no reload');
  });

  test(`${who}: a story ended without saving does not come back after a reload`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const state = await writeStory(page, who);
    await endWithoutSaving(page, who);
    const written = () => state.calls.filter(c => c.fn === 'generate-adaptive-story').length;
    const before = written();
    console.log(who, 'kept after ending:', await stored(page));

    await page.reload();
    await gone(page, testInfo, 'reload');
    await page.goBack();
    await gone(page, testInfo, 'the Back button');
    await page.reload();
    await gone(page, testInfo, 'Back then reload');
    await page.goto('/');
    await gone(page, testInfo, 'going home');
    await page.reload();
    await gone(page, testInfo, 'reload at home');
    console.log(who, 'kept at the end:', await stored(page), 'stories written after ending:', written() - before);
    expect.soft(written(), 'no new story is written on its own').toBe(before);
    expect(state.tables.saved_stories ?? []).toEqual([]);
  });
}

// A real phone: touch, and the dock's touch handlers rather than a mouse click.
test.describe('a guest on a phone', () => {
  test.use({ hasTouch: true });

  for (const width of [320, 390]) {
    test(`at ${width}px the dock End takes two taps and ends the story`, async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      await writeStory(page, 'guest');
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      const end = dock(page).getByRole('button', { name: 'End Session', exact: true });
      await expect(end).toBeEnabled();
      await dock(page).screenshot({ path: testInfo.outputPath(`dock-en-${width}.png`) });
      await end.tap();
      const again = dock(page).getByRole('button', { name: 'Tap again to end', exact: true });
      await expect(again).toBeVisible();
      await dock(page).screenshot({ path: testInfo.outputPath(`dock-en-${width}-armed.png`) });
      const box = (await again.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      // One tap alone ends nothing.
      expect(page.url()).not.toContain('session-ended');
      await again.tap();
      await expect(page).toHaveURL(/session-ended/, { timeout: 20_000 });
      await expect(page.getByText(/saved/i)).toHaveCount(0);
    });

    test(`at ${width}px the Arabic dock End asks twice in Arabic`, async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      const ar = JSON.parse(readFileSync('src/i18n/locales/ar.json', 'utf8'));
      await writeStory(page, 'guest');
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
      await page.addInitScript(() => localStorage.setItem('i18nextLng', 'ar'));
      await page.reload();
      const end = dock(page).getByRole('button', { name: ar.nav.endSession, exact: true });
      await expect(end).toBeEnabled({ timeout: 30_000 });
      await dock(page).screenshot({ path: testInfo.outputPath(`dock-ar-${width}.png`) });
      await end.tap();
      const again = dock(page).getByRole('button', { name: ar.floatingTimer.endNowConfirm, exact: true });
      await expect(again).toBeVisible();
      await dock(page).screenshot({ path: testInfo.outputPath(`dock-ar-${width}-armed.png`) });
      await again.tap();
      await expect(page).toHaveURL(/session-ended/, { timeout: 20_000 });
    });
  }
});

// The steps of the live walk that found the story coming back (23 Dec 2026), in its own order.
test('guest: ended from the timer pill, the story stays gone on Back, reload and the home address', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await writeStory(page, 'guest');
  await page.locator('#timer-display').click();
  const slot = page.getByTestId('reading-timer-slot');
  await slot.getByRole('button', { name: 'End Reading Session', exact: true }).click();
  await slot.getByRole('button', { name: 'Tap again to end', exact: true }).click();
  await expect(page).toHaveURL(/session-ended/, { timeout: 20_000 });
  await page.goBack();
  await gone(page, testInfo, 'pill then Back');
  await page.reload();
  await gone(page, testInfo, 'pill then reload');
  await page.goto('/');
  await gone(page, testInfo, 'pill then the home address');
});

test('guest on a computer: the End dialog offers no saving a guest does not have', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await writeStory(page, 'guest');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('button', { name: 'End Session', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'End without saving', exact: true })).toBeVisible();
  await dialog.screenshot({ path: testInfo.outputPath('end-dialog-guest.png') });
  await expect(dialog.getByRole('button', { name: 'Save story and end', exact: true })).toHaveCount(0);
  await expect(dialog).not.toContainText('option to save');
});
