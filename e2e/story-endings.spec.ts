import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';
import { readyEnding, type EndingKind } from '../supabase/functions/_shared/storyEndings';
import ar from '../src/i18n/locales/ar.json' with { type: 'json' };

// Finish Story asks how the story should end. Invented fixtures only: no paid inference,
// images, email or database requests.
const FIRST = 'The little fox walks to a big tree. A bird sits on a low branch. The fox sees a blue door and a small red key. The bird waves a wing and sings a song.';
const WRITTEN: Record<EndingKind, string> = {
  home: 'The fox and the bird take the key home. They share warm soup by a soft lamp. The end.',
  cheer: 'The blue door swings open and all the friends shout hooray. They dance under the big tree. The end.',
  find: 'Behind the blue door the fox finds a tiny garden of silver leaves. The bird sings to them. The end.',
};
const LABELS: Record<EndingKind, string> = { home: 'Home and cozy', cheer: 'Everyone cheers', find: 'Find something new' };
const reader = (page: Page) => page.getByTestId('story-text-scroll-mobile');
const screenOf = (page: Page) => page.getByTestId('ending-choice');
const card = (page: Page, kind: EndingKind | 'surprise') => page.locator(`[data-ending="${kind}"]`);

// No walk may leave an uncaught error on the page.
let crashes: string[] = [];
test.beforeEach(({ page }) => {
  crashes = [];
  page.on('pageerror', (error) => crashes.push(error.message));
});
test.afterEach(() => expect(crashes).toEqual([]));

async function openChoice(page: Page, { width = 390, lang = 'en' } = {}) {
  await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript((language) => {
    localStorage.setItem('storyImagesEnabled', '0');
    localStorage.setItem('cookie-consent-status', 'essential');
    localStorage.setItem('i18nextLng', language);
  }, lang);
  const user = makeUser();
  const state = await mockSupabase(page, { user, story: { success: true, pages: [FIRST] }, tables: {
    child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
    subscribers: [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }],
  } });
  await signInAs(page, user);
  await page.goto('/');
  await page.getByRole('button', { name: lang === 'ar' ? ar.welcomeHero.ctaButtonNew : /create your first story/i }).click();
  const dialog = page.getByTestId('new-story-dialog');
  await dialog.getByRole('button', { name: /^\+ / }).first().click();
  await dialog.getByTestId('write-story').click();
  await expect(reader(page)).toContainText('The little fox walks', { timeout: 20_000 });
  await page.getByRole('button', { name: lang === 'ar' ? ar.nav.endStory : /^finish story!?$/i }).first().click();
  await expect(screenOf(page)).toBeVisible();
  const endings = () => state.calls.filter(c => c.fn === 'generate-adaptive-story' && c.body.config.isEndingPage);
  return { state, endings };
}

/** Every card and button sits inside the screen, big enough for a small finger. */
async function fits(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(await screenOf(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const kind of ['home', 'cheer', 'find'] as const) {
    const box = (await card(page, kind).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(112);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
  for (const button of await screenOf(page).getByRole('button').all()) {
    await button.scrollIntoViewIfNeeded();
    const box = (await button.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
}

const shot = (page: Page, testInfo: TestInfo, name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`) });

for (const width of [320, 390]) {
  test(`the choice screen fits a ${width}px phone`, async ({ page }, testInfo) => {
    const { endings } = await openChoice(page, { width });
    await expect(screenOf(page)).toContainText('How should it end?');
    await expect(page.getByRole('button', { name: /^Hear: / })).toHaveCount(3);
    await shot(page, testInfo, `endings-choice-${width}`);
    await fits(page, width);
    await page.getByRole('button', { name: 'Keep reading', exact: true }).click();
    await expect(screenOf(page)).toHaveCount(0);
    await expect(reader(page)).toContainText('The little fox walks');
    expect(endings()).toHaveLength(0);
  });
}

test('a right-to-left screen mirrors, has no English speaker, and the ending stays English left to right', async ({ page }, testInfo) => {
  const { state, endings } = await openChoice(page, { width: 320, lang: 'ar' });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(screenOf(page)).toContainText(ar.endStory.choose.title);
  await expect(screenOf(page).getByRole('button')).toHaveCount(5);
  await shot(page, testInfo, 'endings-choice-ar-320');
  await fits(page, 320);
  state.story = { success: true, pages: [WRITTEN.cheer], metadata: { endingKind: 'cheer' } };
  await card(page, 'cheer').click();
  await expect(reader(page)).toContainText('shout hooray');
  await expect(reader(page).locator('[lang="en"][dir="ltr"]').first()).toContainText('shout hooray');
  expect(endings()).toHaveLength(1);
});

for (const kind of ['home', 'cheer', 'find'] as const) {
  test(`${LABELS[kind]}: the pick is sent and its written ending is read`, async ({ page }, testInfo) => {
    const { state, endings } = await openChoice(page);
    await page.route('**/functions/v1/generate-adaptive-story', async route => {
      await new Promise(resolve => setTimeout(resolve, 1500));
      await route.fallback();
    });
    state.story = { success: true, pages: [WRITTEN[kind]], metadata: { endingKind: kind } };
    await card(page, kind).click();
    await expect(page.getByTestId('ending-writing')).toHaveText('Writing your ending...');
    for (const other of (['home', 'cheer', 'find'] as const).filter(k => k !== kind)) await expect(card(page, other)).toBeDisabled();
    await card(page, kind).click({ force: true });
    if (kind === 'home') await shot(page, testInfo, 'endings-writing-390');
    await expect(screenOf(page)).toHaveCount(0);
    await expect(reader(page)).toContainText(WRITTEN[kind]);
    if (kind === 'home') await shot(page, testInfo, 'endings-written-390');
    expect(endings()).toHaveLength(1);
    expect(endings()[0].body.config).toMatchObject({ endingKind: kind, sessionType: 'premium' });
  });

  test(`${LABELS[kind]}: a failed request still ends the story that way`, async ({ page }, testInfo) => {
    const { state, endings } = await openChoice(page);
    state.story = { success: false, error: 'invented failure' };
    await card(page, kind).click();
    await expect(screenOf(page)).toHaveCount(0);
    await expect(reader(page)).toContainText(readyEnding(kind, '2', 'Pip'));
    await shot(page, testInfo, `endings-readymade-${kind}-390`);
    expect(endings()).toHaveLength(1);
  });
}

test('Surprise me lights one of the three and writes that one', async ({ page }) => {
  const { state, endings } = await openChoice(page);
  state.story = { success: true, pages: [WRITTEN.cheer], metadata: { endingKind: 'cheer' } };
  await page.evaluate(() => { Math.random = () => 0.5; });
  await card(page, 'surprise').click();
  await expect(card(page, 'cheer')).toHaveAttribute('aria-pressed', 'true');
  await expect(reader(page)).toContainText(WRITTEN.cheer);
  expect(endings()).toHaveLength(1);
  expect(endings()[0].body.config.endingKind).toBe('cheer');
});
