import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';
import { readyEnding, type EndingKind } from '../supabase/functions/_shared/storyEndings';
import ar from '../src/i18n/locales/ar.json' with { type: 'json' };
import ur from '../src/i18n/locales/ur.json' with { type: 'json' };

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

const WORDS: Record<string, typeof ar | typeof ur> = { ar, ur };

async function openChoice(page: Page, { width = 390, lang = 'en', beforeFinish = async () => {} } = {}) {
  const words = WORDS[lang];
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
  await page.getByRole('button', { name: words?.welcomeHero.ctaButtonNew ?? /create your first story/i }).click();
  const dialog = page.getByTestId('new-story-dialog');
  await dialog.getByRole('button', { name: /^\+ / }).first().click();
  await dialog.getByTestId('write-story').click();
  await expect(reader(page)).toContainText('The little fox walks', { timeout: 20_000 });
  await beforeFinish();
  await page.getByRole('button', { name: words?.nav.endStory ?? /^finish story!?$/i }).first().click();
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

// The reading-tools rail (the floating star and book counters) must never sit on words or a button.

/** Scrolls the whole page and names every word or control the rail is painted over. */
async function underRail(page: Page) {
  return page.evaluate(async () => {
    const rail = document.querySelector('[data-testid="reading-tools-rail"]')!;
    const mine = (el: Element | null) => !!el && rail.contains(el);
    const seen = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const hidden = new Set<string>();
    let words = 0;
    let reachable = false;
    for (let y = 0; ; y += Math.floor(innerHeight / 4)) {
      window.scrollTo(0, y);
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      const targets: [string, DOMRect[]][] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent!.trim();
        // The finish button's sparkle burst is 2 s of randomly placed stars, not words: counting it
        // failed this test by chance when one star landed where the rail is (run 51503906837).
        if (node.parentElement!.closest('[data-testid="sparkles"]')) continue;
        if (!text || mine(node.parentElement) || !seen(node.parentElement!)) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        words += 1;
        targets.push([text.slice(0, 40), [...range.getClientRects()]]);
      }
      for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"]')) {
        if (mine(el) || !seen(el)) continue;
        targets.push([el.getAttribute('aria-label') || el.textContent!.trim().slice(0, 40) || el.tagName, [el.getBoundingClientRect()]]);
      }
      for (const [name, rects] of targets) {
        for (const r of rects) {
          if (r.width < 2 || r.height < 2) continue;
          for (const [fx, fy] of [[0.5, 0.5], [0.05, 0.5], [0.95, 0.5], [0.95, 0.15], [0.95, 0.85]]) {
            if (mine(document.elementFromPoint(r.left + r.width * fx, r.top + r.height * fy))) hidden.add(name);
          }
        }
      }
      const toggle = rail.querySelector('button');
      if (toggle) {
        const box = toggle.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        if (hit && toggle.contains(hit)) reachable = true;
      }
      if (y + innerHeight >= document.documentElement.scrollHeight) break;
    }
    return { hidden: [...hidden], reachable, words };
  });
}

/** Nothing is under the rail, a finger can still reach it, and it adds no sideways scroll. */
async function railIsClear(page: Page, width: number) {
  const rail = page.getByTestId('reading-tools-rail');
  await expect(rail.getByRole('button').first()).toBeAttached();
  const found = await underRail(page);
  expect(found.words).toBeGreaterThan(0);
  expect(found.hidden).toEqual([]);
  expect(found.reachable).toBe(true);
  const box = (await rail.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

/** The screen as a child sees it, at the line under the story and at the bottom of the page. */
async function railShots(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, testInfo, `${name}-top`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await shot(page, testInfo, `${name}-end`);
}

for (const width of [320, 390]) {
  for (const lang of ['en', 'ar', 'ur']) {
    test(`the reading-tools rail covers nothing at ${width}px in ${lang}`, async ({ page }, testInfo) => {
      const { state } = await openChoice(page, { width, lang, beforeFinish: async () => {
        await railShots(page, testInfo, `rail-reading-${lang}-${width}`);
        await railIsClear(page, width);
      } });
      state.story = { success: true, pages: [WRITTEN.home], metadata: { endingKind: 'home' } };
      await card(page, 'home').click();
      await expect(screenOf(page)).toHaveCount(0);
      await expect(reader(page)).toContainText(WRITTEN.home);
      await railShots(page, testInfo, `rail-finished-${lang}-${width}`);
      await railIsClear(page, width);
      // Opened, the panel still covers nothing: it takes its own room in the page.
      const rail = page.getByTestId('reading-tools-rail');
      const closed = (await rail.boundingBox())!.width;
      await rail.getByRole('button').first().click();
      await expect.poll(async () => (await rail.boundingBox())!.width).toBeGreaterThan(closed + 40);
      await page.waitForTimeout(600);
      await railShots(page, testInfo, `rail-open-${lang}-${width}`);
      await railIsClear(page, width);
    });
  }
}

test('a hidden rail leaves a trophy that covers nothing and brings it back', async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem('progressTowersEnabled', '0'));
  await openChoice(page, { width: 320, beforeFinish: async () => {
    await railShots(page, testInfo, 'rail-trophy-320');
    await railIsClear(page, 320);
    const rail = page.getByTestId('reading-tools-rail');
    await rail.getByRole('button').first().click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('progressTowersEnabled'))).toBe('1');
    await railIsClear(page, 320);
  } });
});

test('a tablet-width reader has nothing under the rail either', async ({ page }, testInfo) => {
  await openChoice(page, { width: 768, beforeFinish: async () => {
    await railShots(page, testInfo, 'rail-reading-en-768');
    await railIsClear(page, 768);
  } });
});
