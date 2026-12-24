import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Route, type TestInfo } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

// A family using Time-2-Read in any of its languages never meets an English phrase. Each
// language is walked on a 390 px and a 320 px phone (Arabic and Urdu also on a desktop), every
// screen is photographed whole, and every word drawn (and every label a screen reader says) is
// read. English is walked too, for the layout.
const LANGUAGES = ['en', 'ar', 'ur', 'hi', 'zh', 'es', 'fr', 'pt'] as const;
const flat = (value: object): string[] => Object.values(value).flatMap((v) => (typeof v === 'string' ? [v] : flat(v)));
const catalog = (lang: string) => JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8'));
const english = flat(catalog('en'));
// the words a language shows where English shows `text`
const paths = (value: object, at = ''): [string, string][] => Object.entries(value).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v] as [string, string]] : paths(v, `${at}${k}.`)));
function say(lang: string, text: string): string {
  const key = paths(catalog('en')).find(([, value]) => value === text)?.[0];
  if (!key) throw new Error(`not in the catalog: ${text}`);
  return Object.fromEntries(paths(catalog(lang)))[key] ?? text;
}

// Names, and the stories themselves, which are English.
// an invented story for the reader and the ending-choice screen
const STORY = 'The little fox walks to a big tree. A bird sits on a low branch. The fox sees a blue door and a small red key. The bird waves a wing and sings a song.';
const NAMES = /Time-2-Read|Time2Read|HeyGetOnMyLevel|Cookie|alt\+T|Spry Labs|Spry|Premium|Stripe|Buddy|Sami|Sam|parent@example\.test|privacy@time-2-read\.com|PDF|CCPA|GDPR|FERPA|DPO|OK|AI|URL|EN|ES|FR|PT|Enter|JSON|Español|Português|Français|English|Google|Apple|DELETE/g;

async function words(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    // (inside the body: on the English walk the whole page says lang="en")
    const shown = (el: Element) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !el.closest('body [lang="en"]');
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
  // a sliding menu or toast is measured where it stops, not half way (a spinner never stops and is left alone)
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => null))));
  // first, while the "Start here" chip is still up (it leaves after a few seconds)
  // whole means inside the screen and inside every box around it that cuts what sticks out
  for (const [id, selector] of screen === 'reading'
    ? [['new-story-button', '[data-testid="new-story-button"]'], ['start-here-coach', '[data-testid="start-here-coach"] > span']] : []) {
    const box = await page.evaluate((target) => {
      const element = [...document.querySelectorAll(target)].find((e) => e.getBoundingClientRect().width > 1);
      if (!element) return null;
      const { left, right } = element.getBoundingClientRect();
      let from = 0;
      let to = window.innerWidth;
      for (let around = element.parentElement; around; around = around.parentElement) {
        if (getComputedStyle(around).overflowX === 'visible') continue;
        from = Math.max(from, around.getBoundingClientRect().left);
        to = Math.min(to, around.getBoundingClientRect().right);
      }
      return { cut: left < from - 1 || right > to + 1, at: `${Math.round(left)} to ${Math.round(right)}, room ${Math.round(from)} to ${Math.round(to)}`, width: window.innerWidth };
    }, selector);
    if (!box) problems.push(`${screen}: no ${id} seen`);
    else if (box.cut) problems.push(`${screen}: ${id} cut at ${box.width} (${box.at})`);
  }
  // no button or link lies on a page title (23 Dec 2026: New story covered the end of "My Stories")
  const onTitle = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('h1')]
    .filter((title) => title.checkVisibility() && title.getBoundingClientRect().width > 1)
    .filter((title) => {
      const range = document.createRange();
      range.selectNodeContents(title);
      const words = [...range.getClientRects()];
      return [...document.querySelectorAll<HTMLElement>('button, a')].some((control) => {
        if (title.contains(control) || control.contains(title) || !control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
        for (let around: HTMLElement | null = control; around; around = around.parentElement) {
          if (['fixed', 'sticky'].includes(getComputedStyle(around).position)) return false;
        }
        const c = control.getBoundingClientRect();
        return c.width > 1 && words.some((w) => w.left < c.right - 1 && w.right > c.left + 1 && w.top < c.bottom - 1 && w.bottom > c.top + 1);
      });
    }).map((title) => title.innerText));
  for (const text of onTitle) problems.push(`${screen}: a button covers the title "${text}" at ${page.viewportSize()!.width}`);
  // a logo is drawn at its own shape or not at all, never a sliver
  const squashed = await page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>('img[src$="icon-192.png"]')]
    .filter((logo) => logo.checkVisibility() && logo.naturalHeight)
    .map((logo) => {
      let { left, right, top, bottom } = logo.getBoundingClientRect();
      for (let around = logo.parentElement; around; around = around.parentElement) {
        if (getComputedStyle(around).overflowX === 'visible') continue;
        const box = around.getBoundingClientRect();
        [left, right, top, bottom] = [Math.max(left, box.left), Math.min(right, box.right), Math.max(top, box.top), Math.min(bottom, box.bottom)];
      }
      const [width, height] = [right - left, bottom - top];
      return width > 0 && height > 0 && Math.abs(width / height / (logo.naturalWidth / logo.naturalHeight) - 1) > 0.1
        ? `${Math.round(width)} by ${Math.round(height)}` : '';
    }).filter(Boolean));
  for (const size of squashed) problems.push(`${screen}: the logo is squashed to ${size} at ${page.viewportSize()!.width}`);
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
    // a button inside a screen-reader-only block is not drawn at all
    if (box.width <= 1 || button.closest('.sr-only')) return false;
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
  // nothing a person can press or read as a control hangs off either edge (23 Dec 2026: Arabic "New story" did)
  const outside = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [role="button"], [role="tab"]')].filter((control) => {
    const box = control.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || !control.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    for (let parent = control.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      // a row the person can swipe
      if (['auto', 'scroll'].includes(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth + 1) return false;
    }
    return box.left < -1 || box.right > window.innerWidth + 1;
  }).map((control) => (control.getAttribute('aria-label') || control.innerText || control.outerHTML.slice(0, 120)).trim()));
  for (const text of outside) problems.push(`${screen}: control off the screen "${text}"`);
  // under a story, Back and Next stay inside their card and never cover the page number (23 Dec 2026: at 320 px they did)
  const nav = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.story-navigation-controls')]
    .filter((row) => row.checkVisibility()).map((row) => {
      const card = row.parentElement!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(row.querySelector(':scope > div > span')!);
      const counter = range.getBoundingClientRect();
      const buttons = [...row.querySelectorAll('.navigation-button')].map((button) => button.getBoundingClientRect());
      return {
        covered: buttons.some((b) => counter.left < b.right - 1 && counter.right > b.left + 1 && counter.top < b.bottom - 1 && counter.bottom > b.top + 1),
        outside: buttons.some((b) => b.left < card.left - 1 || b.right > card.right + 1),
        dropped: buttons.some((b) => Math.abs(b.top - buttons[0].top) > 6),
      };
    }));
  if (screen === 'story' && !nav.length) problems.push(`${screen}: no page number seen`);
  if (nav.some((row) => row.covered)) problems.push(`${screen}: the page number is covered at ${page.viewportSize()!.width}`);
  if (nav.some((row) => row.outside)) problems.push(`${screen}: Back or Next is cut by its card at ${page.viewportSize()!.width}`);
  if (nav.some((row) => row.dropped)) problems.push(`${screen}: Back and Next are not on one line at ${page.viewportSize()!.width}`);
  // a close button (X) never sits on words, a picture or another button (23 Dec 2026: in Arabic it covered "Back" and the logo)
  const closes = await page.evaluate(() => [...document.querySelectorAll('svg.lucide-x')]
    .map((icon) => icon.closest('button'))
    .filter((close): close is HTMLButtonElement => !!close && close.checkVisibility())
    .map((close) => {
      const x = close.getBoundingClientRect();
      const box = close.closest('[role="dialog"]') ?? close.parentElement!;
      const rects: [DOMRect, string][] = [...box.querySelectorAll('img, button, a')]
        .filter((other) => other !== close && !other.contains(close) && other.checkVisibility())
        .map((other) => [other.getBoundingClientRect(), other.textContent!.trim() || other.tagName]);
      const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement!;
        if (close.contains(node) || parent.closest('.sr-only') || !node.textContent!.trim() || !parent.checkVisibility()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...[...range.getClientRects()].map((r): [DOMRect, string] => [r, node.textContent!.trim()]));
      }
      return rects.find(([r]) => r.width > 1 && r.left < x.right - 2 && r.right > x.left + 2 && r.top < x.bottom - 2 && r.bottom > x.top + 2)?.[1].slice(0, 40) ?? '';
    }));
  // at desktop width the menu is a fixed side panel and has no X
  if (['auth', 'menu'].includes(screen) && page.viewportSize()!.width < 1000 && !closes.length) problems.push(`${screen}: no close button seen`);
  for (const what of closes.filter(Boolean)) problems.push(`${screen}: the close button covers "${what}" at ${page.viewportSize()!.width}`);
  // a show-password eye never sits on what is typed in its field
  const underButton = await page.evaluate(() => [...document.querySelectorAll('input')]
    .filter((input) => input.checkVisibility())
    .filter((input) => {
      const box = input.getBoundingClientRect();
      const style = getComputedStyle(input);
      const [left, right] = [box.left + parseFloat(style.paddingLeft), box.right - parseFloat(style.paddingRight)];
      return [...input.parentElement!.querySelectorAll(':scope > button')].some((button) => {
        const b = button.getBoundingClientRect();
        return b.width > 1 && b.left < right - 1 && b.right > left + 1 && b.top < box.bottom - 1 && b.bottom > box.top + 1;
      });
    }).map((input) => input.id || input.type));
  for (const field of underButton) problems.push(`${screen}: a button covers the field "${field}" at ${page.viewportSize()!.width}`);
  // the brand name is shown whole or not at all, never "Tim"
  const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid="brand-name"]')].some((name) => {
    const box = name.getBoundingClientRect();
    const row = name.parentElement!.getBoundingClientRect();
    if (!box.width || box.top >= row.bottom - 1) return false;
    return name.scrollWidth > name.clientWidth + 1 || box.left < row.left - 1 || box.right > row.right + 1;
  }));
  if (cut) problems.push(`${screen}: the brand name is cut`);
  if (['ar', 'ur'].includes(lang)) {
    const latinComma = await page.evaluate(() => document.body.innerText.split('\n').filter((line) => /[\u0600-\u06FF]\s*,|,\s*[\u0600-\u06FF]/.test(line)));
    for (const line of latinComma) problems.push(`${screen}: Latin comma in "${line}"`);
    // no part of the page that carries Arabic or Urdu words is laid out left to right (Radix tabs and menus default to it)
    const leftToRight = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body [dir="ltr"]')]
      .filter((part) => /[\u0600-\u06FF]/.test(part.innerText)).map((part) => part.innerText.split('\n')[0]));
    for (const line of leftToRight) problems.push(`${screen}: laid out left to right "${line}"`);
    // "back" points to the right where the page reads right to left
    if (screen === 'auth') {
      const arrows = await page.evaluate(() => [...document.querySelectorAll('.lucide-arrow-left')].map((arrow) => getComputedStyle(arrow).transform));
      if (!arrows.length) problems.push(`${screen}: no back arrow seen`);
      if (arrows.some((transform) => !transform.startsWith('matrix(-1'))) problems.push(`${screen}: the back arrow points left`);
    }
  }
  // a price stays on one line with its "/month" or "/year"
  const split = await page.evaluate(() => [...document.querySelectorAll('button bdi')].filter((price) => {
    const after = price.nextSibling;
    if (!after) return false;
    const range = document.createRange();
    range.selectNodeContents(after);
    const top = price.getBoundingClientRect().top;
    return [...range.getClientRects()].some((rect) => Math.abs(rect.top - top) > 6);
  }).map((price) => price.closest('button')!.innerText.replace(/\n/g, ' / ')));
  for (const text of split) problems.push(`${screen}: price parted from its period "${text}"`);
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

// a short message that leaves by itself: read while it is still up, or the walk has read nothing
async function toastLook(page: Page, info: TestInfo, lang: string, screen: string, problems: string[]) {
  const toast = page.locator('[data-sonner-toast]').first();
  await expect(toast).toBeVisible();
  await toast.hover();
  await look(page, info, lang, screen, problems);
  if (!(await toast.isVisible())) problems.push(`${screen}: the message was gone before it was read`);
}

for (const lang of LANGUAGES) {
  test(`${lang}: every family screen is in ${lang}`, async ({ page }, info) => {
    test.setTimeout(300_000);
    const rtl = lang === 'ar' || lang === 'ur';
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
    await page.route('**/*', (route) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
      ? route.continue() : route.abort()));
    await page.addInitScript((l) => window.localStorage.setItem('i18nextLng', l), lang);
    const user = makeUser();
    const tables = { child_profiles: [] as Record<string, unknown>[] };
    const state = await mockSupabase(page, { user, tables });

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [screen, path] of [['home', '/'], ['pricing', '/pricing'], ['auth', '/auth']]) {
        await page.goto(path);
        await look(page, info, lang, screen, problems);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual([lang, rtl ? 'rtl' : 'ltr']);

    await page.goto('/auth');
    await page.getByRole('tab', { name: catalog(lang).loginScreen.tabs.signIn }).click();
    await page.locator('#signin-email').fill('parent@example.test');
    await page.locator('#signin-password').fill('wrong-password-1');
    const refuse = (route: Route) => route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) });
    await page.route('**/auth/v1/token**', refuse);
    await page.locator('form:has(#signin-password) button[type="submit"]').click();
    await toastLook(page, info, lang, 'sign-in-refused', problems);
    await page.unroute('**/auth/v1/token**', refuse);

    await signInAs(page, user);
    await page.goto('/');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await look(page, info, lang, 'first-child', problems);
    }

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

    // a Premium child reads a story and taps Finish Story (story pictures stay off)
    state.tables.subscribers.push({ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' });
    state.story = { success: true, pages: [STORY] };
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      localStorage.setItem('storyImagesEnabled', '0');
      localStorage.setItem('cookie-consent-status', 'essential');
    });
    await page.goto('/');
    await page.getByRole('button', { name: catalog(lang).welcomeHero.ctaButtonNew }).first().click();
    const dialog = page.getByTestId('new-story-dialog');
    await expect(dialog).toBeVisible();
    await look(page, info, lang, 'dialog', problems);
    await dialog.getByRole('button', { name: /^\+ / }).first().click();
    await dialog.getByTestId('write-story').click();
    await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('The little fox walks', { timeout: 20_000 });
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await look(page, info, lang, 'story', problems);
      // Back and Next point the way the page reads: mirrored right to left, as drawn left to right
      const mirrored = await page.locator('.story-navigation-controls:visible .navigation-button svg')
        .evaluateAll((arrows) => arrows.map((arrow) => new DOMMatrix(getComputedStyle(arrow).transform).a < 0));
      expect(mirrored.length, `the story page shows Back and Next at ${width}px`).toBeGreaterThanOrEqual(2);
      expect(mirrored, `Back and Next arrows mirrored in ${lang} at ${width}px`).toEqual(mirrored.map(() => rtl)); // top and bottom bars
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: catalog(lang).nav.endStory }).first().click();
    await expect(page.getByTestId('ending-choice')).toBeVisible();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await look(page, info, lang, 'ending-choice', problems);
    }

    // the session ends and the child plays both word games
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: catalog(lang).endStory.choose.keepReading }).click();
    await page.getByRole('button', { name: catalog(lang).nav.endSession }).first().click();
    await page.getByRole('button', { name: catalog(lang).nav.endSessionConfirm.endWithoutSaving }).click();
    await expect(page).toHaveURL(/session-ended/);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await look(page, info, lang, 'session-ended', problems);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [game, chance] of [['game-words', 0.1], ['game-feelings', 0.9]] as const) {
      await page.evaluate((c) => { Math.random = () => c; }, chance);
      await page.getByRole('button', { name: catalog(lang).postSession.playGames }).click();
      const close = page.getByRole('button', { name: '\u2715' });
      await expect(close).toBeVisible();
      await look(page, info, lang, game, problems);
      await close.click();
    }

    // every screen in the menu, and every tab on it, for a child who has been reading
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    state.tables.reading_sessions = [0, 5].map((hours) => ({ id: `read-${hours}`, user_id: user.id, started_at: hoursAgo(hours), completed_at: hoursAgo(hours), time_spent: 4, words_read: 40 }));
    state.tables.quiz_attempts = [{ id: 'quiz-1', user_id: user.id, created_at: hoursAgo(30), score: 3, total_questions: 4, story_title: null }];
    state.tables.game_sessions = [{ id: 'game-1', user_id: user.id, created_at: hoursAgo(80), game_type: 'word-match', score: 2, max_score: 3, duration_seconds: 30 }];
    state.tables.child_profiles.push({ id: '33333333-3333-4333-8333-333333333333', parent_user_id: user.id, display_name: 'Sam', age: 8, grade_level: '3', avatar: { type: 'prefer-not-to-answer' } });
    const open = async (item: string) => {
      await page.goto('/');
      await page.getByTestId('menu-button').first().click();
      await page.getByText(say(lang, item), { exact: true }).last().click();
      await page.waitForLoadState('networkidle');
    };
    for (const [screen, item] of [['stories', 'My Stories'], ['library', 'Story Library'], ['progress', 'Progress'], ['account', 'Grown-up settings'], ['reading-settings', 'Reading settings'], ['parent', 'Parent dashboard']]) {
      await open(item);
      await look(page, info, lang, screen, problems);
      if (screen !== 'progress' && screen !== 'parent') continue;
      const tabs = page.getByRole('tab');
      for (let i = 1; i < await tabs.count(); i += 1) {
        await tabs.nth(i).click();
        await look(page, info, lang, `${screen}-tab-${i}`, problems);
      }
    }

    // the feedback box, sent empty. Loaded from a page of its own: after a story, a phone hides
    // the feedback button on every screen that still has the reader behind it
    await page.goto('/cancel');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: catalog(lang).feedback.tooltip }).click();
    await page.getByRole('dialog').locator('button[type="submit"]').click();
    // all three warnings, each in the family's language
    for (const warning of ['Please choose a rating', 'Please select a category', 'Please enter your feedback']) {
      await expect.soft(page.getByRole('dialog').getByText(say(lang, warning))).toBeVisible();
    }
    await look(page, info, lang, 'feedback-empty', problems);
    await page.keyboard.press('Escape');

    // a child is removed
    await open('Grown-up settings');
    await page.getByRole('button', { name: say(lang, 'Edit {{name}}').replace('{{name}}', 'Sam'), exact: true }).click();
    await look(page, info, lang, 'child-edit', problems);
    await page.getByTestId('child-remove').click();
    await look(page, info, lang, 'child-remove', problems);
    await page.getByTestId('child-remove-confirm').click();
    await toastLook(page, info, lang, 'child-removed', problems);

    // the first-child screen's grade buttons, and the delete card, at phone width
    await open('Grown-up settings');
    const card = page.getByTestId('delete-account-card');
    await card.screenshot({ path: info.outputPath(`lang-${lang}-delete-card-390.png`), animations: 'disabled' });
    // the account is deleted: the words survive the reload that follows
    await card.getByRole('button', { name: say(lang, 'Delete My Account') }).click();
    await look(page, info, lang, 'delete-confirm', problems);
    await page.route('**/functions/v1/delete-user-account', (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"success":true}' }));
    await page.locator('#confirm-delete').fill('DELETE');
    await page.getByRole('button', { name: say(lang, 'Delete Forever') }).click();
    await expect(page.getByTestId('account-deleted')).toBeVisible();
    await look(page, info, lang, 'account-deleted', problems);
    expect([...new Set(problems)]).toEqual([]);
  });
}

// The picker on the first screen changes the language without reloading the page: the menu
// the family meets after signing in has to follow it.
for (const [lang, option] of [['ar', 'العربية'], ['es', 'ES']] as const) {
  test(`${lang}: picked on the first screen, the menu follows after sign-in`, async ({ page }, info) => {
    const problems: string[] = [];
    await page.route('**/*', (route) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
      ? route.continue() : route.abort()));
    const user = makeUser();
    await mockSupabase(page, { user, tables: { child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Sami', age: 6, grade_level: '1', avatar: { type: 'prefer-not-to-answer' } }] } });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('combobox').filter({ visible: true }).first().click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await page.getByRole('button', { name: say(lang, 'Sign in'), exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('tab', { name: catalog(lang).loginScreen.tabs.signIn }).click();
    await page.locator('#signin-email').fill('parent@example.test');
    await page.locator('#signin-password').fill('right-password-1');
    await page.locator('form:has(#signin-password) button[type="submit"]').click();
    await page.getByTestId('menu-button').first().click();
    await look(page, info, lang, 'menu', problems);
    for (const item of ['My Stories', 'Progress', 'Parent dashboard']) {
      await expect.soft(page.getByText(say(lang, item), { exact: true }).last()).toBeVisible();
    }
    expect([...new Set(problems)]).toEqual([]);
  });
}

// The language list, the sign-up form and the school front pages follow the reading direction.
// English pages stay left to right, list and all.
for (const lang of ['en', 'ar', 'ur'] as const) {
  test(`${lang}: lists, sign-up and school pages read the right way`, async ({ page }, info) => {
    await page.route('**/*', (route) => (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
      ? route.continue() : route.abort()));
    await page.addInitScript((l) => window.localStorage.setItem('i18nextLng', l), lang);
    await mockSupabase(page, { user: makeUser(), tables: { child_profiles: [] } });
    await page.setViewportSize({ width: 390, height: 844 });
    const dir = lang === 'en' ? 'ltr' : 'rtl';
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`lang-${lang}-${name}-390.png`), animations: 'disabled' });

    await page.goto('/');
    await page.getByRole('combobox').filter({ visible: true }).first().click();
    await expect(page.getByRole('listbox')).toHaveAttribute('dir', dir);
    await shot('select');

    await page.goto('/auth');
    await expect(page.getByRole('tablist').locator('xpath=..')).toHaveAttribute('dir', dir);
    await shot('sign-up');
    await page.getByRole('tab').nth(1).click();
    await shot('sign-in');

    for (const [name, path] of [['schools', '/schools'], ['schools-sample', '/schools/sample']]) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('main.school-workspace').filter({ visible: true })).toHaveCSS('direction', dir);
      await page.screenshot({ path: info.outputPath(`lang-${lang}-${name}-390.png`), fullPage: true, animations: 'disabled' });
    }

    await page.goto('/privacy');
    await expect(page.locator('div[lang="en"][dir="ltr"]').filter({ visible: true }).first()).toHaveCSS('direction', 'ltr');
  });
}
