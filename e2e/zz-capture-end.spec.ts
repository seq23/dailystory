// Temporary capture walk (check branch only, never merged): the closing screen ended on page 1 and
// after the last page, and the library's level filter open, in English and Urdu at 320 and 390 px.
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

const catalog = (lang: string) => JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8'));
const paths = (value: object, at = ''): [string, string][] => Object.entries(value).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v] as [string, string]] : paths(v, `${at}${k}.`)));
function say(lang: string, text: string): string {
  const key = paths(catalog('en')).find(([, value]) => value === text)?.[0];
  if (!key) throw new Error(`not in the catalog: ${text}`);
  return Object.fromEntries(paths(catalog(lang)))[key] ?? text;
}

const PAGES = [
  'The little fox walks past the quiet pond and finds a tiny red boat.',
  'The boat has a soft green sail and one small silver bell on a string.',
  'The little fox rings the bell, and a sleepy frog looks up from a leaf.',
  'The frog asks to come along, so they push the boat into the water.',
  'A warm wind carries them past tall reeds and a family of brown ducks.',
  'At sunset they drift home, and the little fox says goodnight to the pond.',
];

async function parent(page: Page, lang: string, { library = false, premium = true } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript((language) => {
    localStorage.setItem('i18nextLng', language);
    localStorage.setItem('storyImagesEnabled', '0');
    localStorage.setItem('cookie-consent-status', 'essential');
  }, lang);
  const user = makeUser();
  const saved = (id: string, title: string, grade: string) => ({ id, user_id: user.id, title, content: { title, segments: [{ text: PAGES[0] }], difficulty: 'developing' }, difficulty: 'developing', reading_grade: grade, word_count: 80, estimated_reading_time: 2, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z' });
  await mockSupabase(page, { user, story: { success: true, pages: PAGES, story: PAGES.join('\n\n') }, tables: {
    child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
    subscribers: premium ? [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }] : [],
    saved_stories: library ? [saved('fixture-a', 'The Red Boat', '2'), saved('fixture-b', 'The Blue Door', '3')] : [],
  } });
  await signInAs(page, user);
  await page.goto('/');
}

async function shots(page: Page, info: TestInfo, name: string) {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: info.outputPath(`${name}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
}

for (const lang of ['en', 'ur']) {
  // A Premium story is written page by page: ended on page 1, or ended after its ending page
  for (const end of ['page1', 'ending'] as const) {
    test.skip(`closing screen ${lang} ${end}`, async ({ page }, info) => {
      test.setTimeout(150_000);
      await parent(page, lang);
      await page.getByRole('button', { name: catalog(lang).welcomeHero.ctaButtonNew }).first().click();
      const dialog = page.getByTestId('new-story-dialog');
      await dialog.getByRole('button', { name: /^\+ / }).first().click();
      await dialog.getByTestId('write-story').click();
      const text = page.getByTestId('story-text-scroll-mobile');
      await expect(text).toContainText('The little fox walks', { timeout: 30_000 });
      if (end === 'ending') {
        await page.waitForTimeout(2_000);
        await page.getByRole('button', { name: catalog(lang).nav.endStory }).first().click();
        await page.getByTestId('ending-choice').locator('[data-ending]').first().click();
        await expect(page.getByTestId('ending-choice')).toBeHidden({ timeout: 40_000 });
        // the ending page is shown; the session record below proves it is page 2 of 2
        await expect(text).not.toContainText('The little fox walks', { timeout: 30_000 });
      }
      await page.waitForTimeout(4_000);
      await page.getByRole('button', { name: catalog(lang).nav.endSession }).first().click();
      await page.getByRole('button', { name: catalog(lang).nav.endSessionConfirm.endWithoutSaving }).click();
      await expect(page).toHaveURL(/session-ended/, { timeout: 20_000 });
      const ended = catalog(lang).sessionEnded;
      const heading = page.getByRole('heading', { level: 1 });
      if (end === 'page1') {
        await expect(heading).toContainText(ended.premiumEnded);
        await expect(page.getByTestId('session-pages')).toHaveCount(0);
      } else {
        await expect(heading).toContainText(ended.premiumCompleted);
        await expect(page.getByTestId('session-pages')).toContainText('2');
      }
      await shots(page, info, `closing-${lang}-${end}`);
    });
  }

  // A guest's story has six fixed pages, so the closing screen knows the page total
  for (const end of ['page1', 'lastpage'] as const) {
    test(`guest closing screen ${lang} ${end}`, async ({ page }, info) => {
      test.setTimeout(150_000);
      await page.setViewportSize({ width: 320, height: 640 });
      await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
        ? route.continue() : route.abort());
      await page.addInitScript((language) => {
        localStorage.setItem('i18nextLng', language);
        localStorage.setItem('storyImagesEnabled', '0');
        localStorage.setItem('cookie-consent-status', 'essential');
      }, lang);
      await mockSupabase(page, { user: null, story: { success: true, pages: PAGES, story: PAGES.join('\n\n') }, tables: {} });
      await page.goto('/');
      await page.getByRole('button', { name: catalog(lang).welcomeHero.ctaButtonNew }).first().click();
      await page.locator('#name').fill('Pip');
      const pick = async (box: number, option: number) => {
        await page.getByRole('combobox').nth(box).click();
        await page.getByRole('option').nth(option).click();
      };
      await pick(0, 4);
      await pick(1, 3);
      const skip = catalog(lang).formStep1.skipAndCreate;
      await page.getByRole('button', { name: skip }).click();
      await expect(page.getByText(PAGES[0].slice(0, 14)).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(3_000);
      if (end === 'lastpage') {
        for (let next = 0; next < 5; next += 1) {
          await page.locator('.story-navigation-controls:visible .navigation-button').last().click();
          await page.waitForTimeout(700);
        }
      }
      const dock = page.locator('nav').filter({ has: page.locator('button svg.lucide-square') });
      await dock.locator('button:has(svg.lucide-square)').click();
      await dock.getByRole('button', { name: catalog(lang).floatingTimer.endNowConfirm, exact: true }).click();
      await expect(page).toHaveURL(/session-ended/, { timeout: 20_000 });
      const ended = catalog(lang).sessionEnded;
      await expect(page.getByRole('heading', { level: 1 })).toContainText(end === 'page1' ? ended.ended : ended.completed);
      await expect(page.getByTestId('session-pages')).toContainText('6');
      await shots(page, info, `guest-closing-${lang}-${end}`);
    });
  }

  test.skip(`library filter open ${lang}`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await parent(page, lang, { library: true });
    await page.getByTestId('menu-button').first().click();
    await page.getByText(say(lang, 'Story Library'), { exact: true }).last().click();
    await page.waitForLoadState('networkidle');
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const trigger = page.getByTestId('library-reads-at').filter({ visible: true }).first();
      // Put the filter just under the header so the list opens downward and shows its first item
      await trigger.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 130));
      await page.waitForTimeout(400);
      // The closed filter shows all of its wording: nothing clipped sideways or below
      const clipped = await trigger.locator('span').first().evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
      expect(clipped, `filter wording clipped at ${width}`).toBe(false);
      await page.screenshot({ path: info.outputPath(`filter-closed-${lang}-${width}.png`) });
      await trigger.click();
      await expect(page.getByRole('option').nth(3)).toBeVisible();
      await page.waitForTimeout(600);
      await page.screenshot({ path: info.outputPath(`filter-${lang}-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(page.getByRole('option')).toHaveCount(0);
    }
  });
}
