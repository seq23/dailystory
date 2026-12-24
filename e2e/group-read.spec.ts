// "Read to a group" walked over the built site on a phone and on a projector, signed out and signed in
// as a parent with a child profile. Supabase is mocked, so every request the app would make is seen.
// No screen may carry a timer, price, account name, menu or child switcher; the only call is the
// story itself, with a topic, a level and a random id. Captures are kept for review.
import { expect, test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs, SUPABASE_HOST } from './support/mockSupabase';

const CHILD = 'Juniper Testchild';
const PARENT = 'quist.parent@example.test';
const TITLE = 'The Blue Shell';
const END = 'The end for today. What do you think happens next?';
const PAGES = Array.from(
  { length: 8 },
  (_, i) =>
    `Page ${i + 1} of the story. The Reading Crew walked along the shore and found a blue shell that hummed ` +
    'when the tide came in. One of them held it up so everyone could listen, and they all leaned close to hear it.',
);
const STORY = { success: true, title: TITLE, pages: PAGES };
const NEVER = /premium|upgrade|\$\s?\d|pricing|sign in|sign up|log in|minutes left|timer|\d:\d\d/i;

function writes(page: Page) {
  const seen: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (url.startsWith(`${SUPABASE_HOST}/rest/v1/`) && !['GET', 'HEAD', 'OPTIONS'].includes(request.method())) seen.push(url);
  });
  return seen;
}

/** Nothing hangs off the side, and the whole screen holds only the group screen's own controls. */
async function screenOnly(page: Page, buttons: string[], where: string) {
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sideways, `${where}: no sideways scroll`).toBeLessThanOrEqual(0);
  // Everything a person can see and press, anywhere in the document: pop-ups and banners included.
  await expect(page.locator('button:visible'), `${where}: buttons`).toHaveText(buttons);
  const text = await page.evaluate(() => document.body.innerText);
  expect(text, `${where}: nothing to buy, sign in to or watch run out`).not.toMatch(NEVER);
  expect(text).not.toContain(CHILD);
  expect(text).not.toContain('quist');
  for (const button of await page.locator('button:visible').all()) {
    expect((await button.boundingBox())!.height, `${where}: a button a finger can hit`).toBeGreaterThanOrEqual(43);
  }
}

const sizes = [[320, 568], [390, 844], [1280, 720], [1920, 1080]] as const;

for (const [width, height] of sizes) {
  for (const signedIn of [false, true]) {
    const who = signedIn ? 'a signed-in parent' : 'a leader with no account';
    test(`${who} reads one story to a room at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const user = signedIn ? makeUser(PARENT) : null;
      const mock = await mockSupabase(page, {
        user,
        story: STORY,
        tables: { child_profiles: user ? [{ id: 'child-9', user_id: user.id, name: CHILD, age: 7 }] : [] },
      });
      if (user) await signInAs(page, user);

      const shot = (name: string) =>
        page.screenshot({ path: `test-results/group-${name}-${width}${signedIn ? '-signed-in' : ''}.png` });

      await page.goto('/schools');
      const door = page.getByRole('link', { name: /Read to a group/ });
      if (!signedIn) {
        await expect(door).toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('link', { name: /See a sample class/ })).toBeInViewport({ ratio: 1 });
        await shot('doors');
      }
      const written = writes(page);
      const crashed: string[] = [];
      page.on('pageerror', (error) => crashed.push(error.message));
      await door.click();
      await expect(page).toHaveURL(/\/schools\/read$/);
      await expect(page.getByRole('radio')).toHaveCount(8);
      await screenOnly(page, ['Start'], 'choices');
      await shot('choices');

      await page.getByText('The ocean', { exact: true }).click();
      await page.getByRole('button', { name: 'Start' }).dblclick();
      await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
      await screenOnly(page, ['Done', 'Read aloud', 'Start reading'], 'title card');
      expect(await page.evaluate(() => String(window.getSelection())), 'a double press selects nothing').toBe('');
      await shot('title');

      // Only the keyboard from here, as with a presenter's clicker.
      await page.keyboard.press('ArrowRight');
      await expect(page.getByText('Page 1 of 8')).toBeVisible();
      await screenOnly(page, ['Done', 'Back', 'Read aloud', 'Next'], 'story page');
      const line = page.locator('.group-page');
      await expect(line).toHaveText(PAGES[0]);
      const box = await page.locator('.group-text').evaluate((el) => getComputedStyle(el).outlineStyle);
      expect(box, 'no box round the words on the wall').toBe('none');
      if (width >= 1280) {
        const size = await line.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(size, 'words read from the back of a room').toBeGreaterThanOrEqual(40);
        await expect(page.getByRole('button', { name: 'Next' })).toBeInViewport({ ratio: 1 });
        await expect(line).toBeInViewport({ ratio: 1 });
      }
      await shot('page');

      await page.reload();
      await expect(page.getByText('Page 1 of 8')).toBeVisible();
      for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('heading', { name: END })).toBeVisible();
      await screenOnly(page, ['Another story', 'Done'], 'ending');
      await shot('end');

      await page.getByRole('button', { name: 'Another story' }).click();
      await expect(page.getByRole('radio', { name: 'The ocean' })).toBeChecked();

      const stories = mock.calls.filter((call) => call.fn === 'generate-adaptive-story');
      expect(stories.map((call) => call.body)).toEqual([
        { group: { topic: 'ocean', level: '2' }, config: { sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/) } },
      ]);
      expect(written, 'nothing is written to any record').toEqual([]);
      expect(crashed, 'no error on any screen').toEqual([]);
    });
  }
}

test('a failed story call shows the kept story, in a dark system setting and a right-to-left language', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  // No story in the mock: the function answers without one.
  await mockSupabase(page);
  await page.addInitScript(() => window.localStorage.setItem('i18nextLng', 'ar'));
  await page.goto('/schools/read');
  await page.locator('.group-start').click();
  await expect(page.getByRole('heading', { name: 'The Reading Crew and the Humming Box' })).toBeVisible();
  await page.screenshot({ path: 'test-results/group-kept-story-390-dark-ar.png' });
  const controls = page.locator('.group-controls button');
  await controls.last().click();
  await expect(page.locator('.group-page')).toHaveAttribute('dir', 'ltr');
  // Next stays on the right of Back, as the English story reads.
  expect((await controls.last().boundingBox())!.x).toBeGreaterThan((await controls.first().boundingBox())!.x);
  await page.screenshot({ path: 'test-results/group-kept-page-390-dark-ar.png' });
});
