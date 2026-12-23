// /schools for a teacher with no account: one working door, then the invented sample class.
// Walked over the built site at 320, 390 and 1280 px with Supabase mocked, so every request the
// app would make is seen. The sample must ask the database and the school functions for nothing,
// and every screen and printed page of it must say the children are invented. Captures are kept.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs, SUPABASE_HOST } from './support/mockSupabase';

const BANNER = 'Sample class, invented children';
const SCHOOL_REQUEST = /institution|\/rest\/v1\/rpc\//i;

function requests(page: Page) {
  const seen: string[] = [];
  page.on('request', (request) => seen.push(request.url()));
  return seen;
}

/** Nothing hangs off the side of the screen, and no table cell is clipped. */
async function fits(page: Page, where: string) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) out.push(`page scrolls sideways by ${root.scrollWidth - root.clientWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>('main th, main td, main h1, main p, main a')) {
      const box = el.getBoundingClientRect();
      // On a phone a stacked table hides its header row on purpose (index.css .stack-on-phone).
      const head = el.closest('thead');
      if (!box.width || (head && head.getBoundingClientRect().width <= 1)) continue;
      if (box.right > root.clientWidth + 1 || el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') {
        out.push(`${el.tagName} "${el.textContent?.slice(0, 40)}"`);
      }
    }
    return out;
  });
  expect(bad, `${where}: nothing clipped`).toEqual([]);
}

/** Scroll to the bottom in steps, as a person does; the banner stays on screen all the way. */
async function walk(page: Page, where: string) {
  const height = page.viewportSize()!.height;
  for (let step = 0; step < 30; step++) {
    await expect(page.getByText(BANNER), `${where}: banner in view at step ${step}`).toBeInViewport({ ratio: 0.9 });
    const atEnd = await page.evaluate(() => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2);
    if (atEnd) return;
    await page.mouse.wheel(0, Math.round(height * 0.7));
    await page.waitForTimeout(150);
  }
  throw new Error(`${where}: never reached the bottom`);
}

for (const [width, height] of [[320, 568], [390, 844], [1280, 800]] as const) {
  test(`a teacher with no account sees a class at ${width} px, with no school request`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockSupabase(page);
    const seen = requests(page);

    await page.goto('/schools');
    const door = page.getByRole('link', { name: /See a sample class/ });
    await expect(door).toBeInViewport({ ratio: 1 });
    const signIn = page.getByRole('link', { name: 'School sign-in' });
    await expect(signIn).toBeVisible();
    expect((await signIn.boundingBox())!.y, 'school sign-in sits below the door').toBeGreaterThan((await door.boundingBox())!.y);
    await expect(page.getByText('School reading workspace')).toHaveCount(0);
    await fits(page, `doors at ${width}`);
    await page.screenshot({ path: `test-results/sample-doors-${width}.png`, fullPage: true });

    await door.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Room 4 reading group' })).toBeVisible();
    await expect(page.getByText('What a school sees under a signed agreement')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pip Marigold' })).toBeVisible();
    await fits(page, `class at ${width}`);
    await page.screenshot({ path: `test-results/sample-first-screen-${width}.png` });
    await page.screenshot({ path: `test-results/sample-class-${width}.png`, fullPage: true });
    await walk(page, `class at ${width}`);

    await page.getByRole('link', { name: 'Bramble Kite' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Bramble Kite' })).toBeFocused();
    await expect(page.getByText(BANNER)).toBeInViewport();
    await fits(page, `child at ${width}`);
    await page.screenshot({ path: `test-results/sample-child-${width}.png`, fullPage: true });
    await walk(page, `child at ${width}`);

    // Loaded cold, as from a shared link.
    await page.goto('/schools/sample?child=maple');
    await expect(page.getByRole('heading', { level: 1, name: 'Maple Thundercloud' })).toBeVisible();
    await expect(page.getByText(BANNER)).toBeVisible();
    await page.waitForLoadState('networkidle');

    expect(seen.length, 'the request log saw the page load').toBeGreaterThan(0);
    expect(seen.filter((url) => url.startsWith(SUPABASE_HOST) || SCHOOL_REQUEST.test(url.replace(/\/assets\/.*/, '')))).toEqual([]);
  });
}

test('a signed-in adult opening the sample asks for no school record', async ({ page }) => {
  const user = makeUser('teacher@example.test');
  await signInAs(page, user);
  await mockSupabase(page, { user });
  const seen = requests(page);
  await page.goto('/schools/sample');
  await expect(page.getByRole('link', { name: 'Pip Marigold' })).toBeVisible();
  await page.getByRole('link', { name: 'Pip Marigold' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Pip Marigold' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(seen.filter((url) => url.startsWith(SUPABASE_HOST) && SCHOOL_REQUEST.test(url))).toEqual([]);
});

test('an account with no school gets the doors, not an empty workspace', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const user = makeUser('parent@example.test');
  await signInAs(page, user);
  await mockSupabase(page, { user });
  await page.goto('/schools');
  await expect(page.getByText('No school records are linked to this account.')).toBeVisible();
  await expect(page.getByRole('link', { name: /See a sample class/ })).toBeVisible();
  await expect(page.getByText('School reading workspace')).toHaveCount(0);
  await expect(page.getByRole('table')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/sample-doors-account-390.png', fullPage: true });
});

test('the sample works from the keyboard, with focus that can be seen', async ({ page }) => {
  await mockSupabase(page);
  await page.goto('/schools');
  const tabTo = async (name: RegExp) => {
    const target = page.getByRole('link', { name });
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      if (await target.evaluate((el) => el === document.activeElement)) return target;
    }
    throw new Error(`Tab never reached ${name}`);
  };
  await expect(page.getByRole('link', { name: /See a sample class/ })).toBeVisible();
  const door = await tabTo(/See a sample class/);
  expect(await door.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Pip Marigold' })).toBeVisible();
  await tabTo(/^Pip Marigold$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Pip Marigold' })).toBeFocused();
});

test('every printed page of the sample says the children are invented', async ({ page }, info) => {
  await mockSupabase(page);
  for (const [name, path] of [['class', '/schools/sample'], ['child', '/schools/sample?child=juniper']] as const) {
    await page.goto(path);
    await expect(page.getByText(BANNER)).toBeVisible();
    // Small paper, so both views run past one sheet and the repeat is really tested;
    // Letter is the sheet a school printer really gets, where a blank last sheet would show.
    for (const format of ['A6', 'Letter'] as const) {
      const file = info.outputPath(`${name}-${format}.pdf`);
      writeFileSync(file, await page.pdf({ format, printBackground: true }));
      writeFileSync(`test-results/sample-${format.toLowerCase()}-${name}.pdf`, readFileSync(file));
      // pdftotext ends every sheet with a form feed, so only the last piece is not a sheet.
      const sheets = execFileSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' }).split('\f').slice(0, -1);
      expect(sheets.length, `${name} on ${format}`).toBeGreaterThan(format === 'A6' ? 1 : 0);
      sheets.forEach((sheet, i) => expect(sheet.replace(/\s+/g, ' '), `${name} ${format} sheet ${i + 1}`).toContain(BANNER));
    }
  }
});
