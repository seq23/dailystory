import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';
import { nothingCut } from './support/nothingCut';

// The narrowest phones we support (320 and 390 px): nothing squeezed into slivers, no example cut off.

const WIDTHS = [320, 390];

async function start(page: Page, width: number, lang: string) {
  await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript((language) => {
    localStorage.setItem('cookie-consent-status', 'essential');
    localStorage.setItem('i18nextLng', language);
  }, lang);
}

async function open(page: Page, width: number, lang: string, path: string) {
  await start(page, width, lang);
  await mockSupabase(page, { tables: {} });
  await page.goto(path);
}

for (const width of WIDTHS) {
  for (const lang of ['en', 'ur']) {
    test(`the home footer at ${width}px in ${lang} is not squeezed into columns`, async ({ page }, testInfo) => {
      await open(page, width, lang, '/');
      const footer = page.locator('footer').filter({ has: page.getByTestId('footer-pitch') });
      await footer.scrollIntoViewIfNeeded();
      await footer.screenshot({ path: testInfo.outputPath(`footer-${lang}-${width}.png`) });
      // A piece of footer text either fits on one line or gets most of the screen to wrap in.
      const slivers = await footer.evaluate((el) => [...el.querySelectorAll('span, a')]
        .filter((node) => node.textContent!.trim().length > 1 && node.checkVisibility())
        .filter((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
          // A link inside a sentence has no width of its own to wrap in: its sentence's box does.
          let room = node;
          while (getComputedStyle(room).display === 'inline') room = room.parentElement!;
          return lines.size > 1 && room.getBoundingClientRect().width < 200;
        })
        .map((node) => `${Math.round(node.getBoundingClientRect().width)}px: ${node.textContent!.trim().slice(0, 40)}`));
      expect(slivers).toEqual([]);
      await nothingCut(page);
    });

    test(`the sign-up code example at ${width}px in ${lang} is whole`, async ({ page }, testInfo) => {
      await open(page, width, lang, '/auth');
      const example = page.getByTestId('signup-code-example');
      await example.scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath(`signup-code-${lang}-${width}.png`) });
      expect(await example.evaluate((el) => el.scrollWidth <= el.clientWidth && el.textContent!.trim().length > 10)).toBe(true);
      // A placeholder cannot wrap, so the box has none.
      await expect(page.getByTestId('signup-code-input')).not.toHaveAttribute('placeholder', /.+/);
    });
  }

  test(`reading time in Arabic at ${width}px is written in Arabic, not as 8m`, async ({ page }, testInfo) => {
    await start(page, width, 'ar');
    const user = makeUser();
    const at = new Date().toISOString();
    await mockSupabase(page, { user, tables: {
      child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
      subscribers: [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }],
      reading_sessions: [{ id: 'read-1', user_id: user.id, started_at: at, completed_at: at, time_spent: 68, words_read: 400 }],
    } });
    await signInAs(page, user);
    await page.goto('/');
    const arabic = JSON.parse(readFileSync('src/i18n/locales/ar.json', 'utf8'));
    const english = JSON.parse(readFileSync('src/i18n/locales/en.json', 'utf8'));
    // the menu entry is found by what Arabic shows where English shows "Progress"
    const paths = (value: object, at_ = ''): [string, string][] => Object.entries(value).flatMap(([k, v]) => (typeof v === 'string' ? [[at_ + k, v] as [string, string]] : paths(v, `${at_}${k}.`)));
    const key = paths(english).find(([, value]) => value === 'Progress')![0];
    await page.getByTestId('menu-button').first().click();
    await page.getByText(Object.fromEntries(paths(arabic))[key], { exact: true }).last().click();
    const hour = new Intl.NumberFormat('ar', { style: 'unit', unit: 'hour', unitDisplay: 'narrow' }).format(1);
    const time = page.getByText(hour, { exact: false }).first();
    await expect(time).toBeVisible();
    await time.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`progress-ar-${width}.png`) });
    await expect(page.getByText(/^\s*(\d+h )?\d+m\s*$/)).toHaveCount(0);
  });
}

// Whole-page pictures at phone widths, each with nothing cut off at the side.
async function wholePage(page: Page, width: number, path: string) {
  await page.screenshot({ path, fullPage: true });
  await nothingCut(page);
}

test('the whole California privacy page at 390px names the real delete screen, with nothing cut off', async ({ page }, testInfo) => {
  await open(page, 390, 'en', '/ccpa');
  await expect(page.getByRole('heading', { name: 'How to Exercise Your Rights' })).toBeVisible();
  await expect(page.getByText('open "Grown-up settings" and choose "Delete My Account"')).toBeVisible();
  await wholePage(page, 390, testInfo.outputPath('ccpa-whole-en-390.png'));
});

for (const width of WIDTHS) {
  for (const lang of ['en', 'ar']) {
    test(`the whole home page, signed out, at ${width}px in ${lang} has nothing cut off`, async ({ page }, testInfo) => {
      await open(page, width, lang, '/');
      await expect(page.locator('[data-component="welcome-hero"]')).toBeVisible();
      await expect(page.getByTestId('footer-pitch')).toBeAttached();
      await expect(page.getByTestId('made-by')).toBeAttached(); // the second footer, site links
      await page.screenshot({ path: testInfo.outputPath(`home-first-${lang}-${width}.png`) });
      await wholePage(page, width, testInfo.outputPath(`home-whole-${lang}-${width}.png`));
    });
  }

  test(`the whole GDPR page at ${width}px shows the request steps with nothing cut off`, async ({ page }, testInfo) => {
    await open(page, width, 'en', '/gdpr');
    await expect(page.getByRole('heading', { name: 'How do you make a request?' })).toBeVisible();
    await expect(page.locator('ol > li')).toHaveCount(4);
    await wholePage(page, width, testInfo.outputPath(`gdpr-whole-en-${width}.png`));
  });
}

test('the classroom first step at 320px offers the home plan with nothing cut off', async ({ page }, testInfo) => {
  await open(page, 320, 'en', '/schools/read');
  await expect(page.getByRole('link', { name: 'Reading at home? Start a free week' })).toBeVisible();
  await wholePage(page, 320, testInfo.outputPath('classroom-first-en-320.png'));
});

// ". Schools:" once started a line of its own (24 Dec 2026). Each language ends with its own stop.
const STOPS: Record<string, string> = { en: '.', es: '.', fr: '.', pt: '.', ar: '.', ur: '۔', hi: '।', zh: '。' };

for (const [lang, stop] of Object.entries(STOPS)) {
  test(`the home footer sentence at 320px in ${lang} never starts a line with a stop or colon`, async ({ page }) => {
    await open(page, 320, lang, '/');
    const pitch = page.getByTestId('footer-pitch');
    await pitch.scrollIntoViewIfNeeded();
    const strays = await pitch.evaluate((el) => {
      const out: string[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let before: number | null = null;
      let spaced = false;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent!;
        for (let i = 0; i < text.length; i += 1) {
          if (/\s/.test(text[i])) { spaced = true; continue; }
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const box = range.getClientRects()[0];
          if (!box) continue;
          const newLine = before !== null && Math.abs(box.top - before) > box.height / 2;
          if (/[.:。：۔।]/.test(text[i]) && newLine) out.push(`a line starts with "${text.slice(i, i + 12)}"`);
          if (/[.。۔।]/.test(text[i]) && spaced) out.push(`a space before "${text.slice(i, i + 12)}"`);
          before = box.top;
          spaced = false;
        }
      }
      return out;
    });
    expect(strays).toEqual([]);
    expect((await pitch.textContent())!.endsWith(stop)).toBe(true);
    await expect(pitch.getByRole('link')).toHaveCount(2);
  });
}

// The grown-up tick is the consent for the microphone: pictured in every language the screen has.
const MICROPHONE = { en: 'microphone', es: 'micrófono', fr: 'micro', ar: 'الميكروفون', hi: 'माइक्रोफ़ोन', pt: 'microfone', ur: 'مائیکروفون', zh: '麦克风' };
for (const width of WIDTHS) {
  for (const [lang, word] of Object.entries(MICROPHONE)) {
    test(`the sign-up tick names the microphone at ${width}px in ${lang}`, async ({ page }, testInfo) => {
      await open(page, width, lang, '/auth');
      const tick = page.getByTestId('signup-guardian-consent');
      await expect(tick).toContainText(word);
      await expect(tick.getByRole('link')).toHaveAttribute('href', '/privacy');
      await tick.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: testInfo.outputPath(`signup-tick-${lang}-${width}.png`) });
      await nothingCut(page);
    });
  }
}
