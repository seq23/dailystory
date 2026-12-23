import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

// A family using Time-2-Read in any of its languages never meets an English phrase. Each
// language is walked on a 390 px phone (Arabic and Urdu also on a desktop), every screen is
// photographed whole, and every word drawn (and every label a screen reader says) is read.
const LANGUAGES = ['ar', 'ur', 'hi', 'zh', 'es', 'fr', 'pt'] as const;
const flat = (value: object): string[] => Object.values(value).flatMap((v) => (typeof v === 'string' ? [v] : flat(v)));
const catalog = (lang: string) => JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8'));
const english = flat(catalog('en'));

// Names, and the stories themselves, which are English.
const NAMES = /Time-2-Read|Time2Read|HeyGetOnMyLevel|Cookie|alt\+T|Spry Labs|Spry|Premium|Stripe|Buddy|Sami|Sam|parent@example\.test|privacy@time-2-read\.com|PDF|CCPA|GDPR|FERPA|DPO|OK|AI|URL|EN|ES|FR|PT|Español|Português|Français|English|Google|Apple/g;

async function words(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const shown = (el: Element) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.closest('[lang="en"]');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const el = node.parentElement;
      if (el && !el.closest('script,style,noscript') && shown(el)) found.push(node.textContent ?? '');
    }
    for (const el of Array.from(document.body.querySelectorAll('[aria-label],[placeholder],[title],img[alt]'))) {
      if (!shown(el)) continue;
      for (const a of ['aria-label', 'placeholder', 'title', 'alt']) found.push(el.getAttribute(a) ?? '');
    }
    return found.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  });
}

async function look(page: Page, info: TestInfo, lang: string, screen: string, problems: string[]) {
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: info.outputPath(`lang-${lang}-${screen}-${page.viewportSize()!.width}.png`), fullPage: true, animations: 'disabled' });
  const drawn = await words(page);
  if (drawn.join(' ').length < 40) problems.push(`${screen}: the screen is empty`);
  const local = new Set(flat(catalog(lang)));
  for (const line of drawn) {
    // a catalog sentence drawn in English
    if (english.includes(line) && !local.has(line) && /\p{L}{2,}\s+\p{L}{2,}/u.test(line)) problems.push(`${screen}: English "${line}"`);
    // in a script with its own letters, any English word at all
    if (['ar', 'ur', 'hi', 'zh'].includes(lang) && /[A-Za-z]{3,}/.test(line.replace(NAMES, ''))) problems.push(`${screen}: Latin "${line}"`);
  }
  // a translation longer than the English can spill out of its button, where it is cut off
  const spilled = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button')].filter((button) => {
    const box = button.getBoundingClientRect();
    if (box.width <= 1) return false;
    const texts = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      // screen-reader-only words sit in a 1px box on purpose
      if ((node.parentElement?.offsetWidth ?? 0) <= 1) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      if ([...range.getClientRects()].some((text) => text.left < box.left - 1 || text.right > box.right + 1)) return true;
    }
    return false;
  }).map((button) => button.innerText.trim()));
  for (const text of spilled) problems.push(`${screen}: words spill out of the button "${text}"`);
  // inside Arabic or Urdu "$99" is drawn "99$" unless the price is held left to right
  const prices = await page.evaluate(() => {
    const backwards: string[] = [];
    let seen = 0;
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      for (const price of (node.textContent ?? '').matchAll(/\$\d/g)) {
        const [sign, digit] = [price.index, price.index + 1].map((at) => {
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          return range.getClientRects()[0];
        });
        if (!sign?.width || !digit) continue;
        seen += 1;
        if (Math.abs(sign.top - digit.top) < 2 && sign.left > digit.left) backwards.push((node.textContent ?? '').trim());
      }
    }
    return { backwards, seen };
  });
  if (screen.includes('pricing') && !prices.seen) problems.push(`${screen}: no price seen`);
  for (const text of prices.backwards) problems.push(`${screen}: price drawn backwards "${text}"`);
  const { scroll, width } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: window.innerWidth }));
  if (scroll > width + 1) problems.push(`${screen}: scrolls sideways (${scroll} of ${width})`);
}

for (const lang of LANGUAGES) {
  test(`${lang}: every family screen is in ${lang}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const rtl = lang === 'ar' || lang === 'ur';
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    await page.route('**/*', (route) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
      ? route.continue() : route.abort()));
    await page.addInitScript((l) => window.localStorage.setItem('i18nextLng', l), lang);
    const user = makeUser();
    const tables = { child_profiles: [] as Record<string, unknown>[] };
    const state = await mockSupabase(page, { user, tables });

    await page.setViewportSize({ width: 390, height: 844 });
    for (const [screen, path] of [['home', '/'], ['pricing', '/pricing'], ['auth', '/auth']]) {
      await page.goto(path);
      await look(page, info, lang, screen, problems);
    }
    expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual([lang, rtl ? 'rtl' : 'ltr']);

    await signInAs(page, user);
    await page.goto('/');
    await look(page, info, lang, 'first-child', problems);

    state.tables.child_profiles.push({ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Sami', age: 6, grade_level: '1', avatar: { type: 'prefer-not-to-answer' } });
    for (const width of rtl ? [390, 320, 1280] : [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      await look(page, info, lang, 'reading', problems);
      const menu = page.getByTestId('menu-button').first();
      if (await menu.isVisible()) {
        await menu.click();
        await look(page, info, lang, 'menu', problems);
      }
      await page.goto('/pricing');
      await look(page, info, lang, 'account-pricing', problems);
    }
    expect([...new Set(problems)]).toEqual([]);
  });
}
