// Temporary capture walk (check branch only, never merged): the public pages whose wording changed,
// in English and Urdu at 320, 390 and 1280 px. Signed-out, Supabase mocked, nothing generated.
import { test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';
import { cutOff } from './support/nothingCut';
import { landingPages } from '../src/data/landingPagesSlugs';

const WIDTHS = [320, 390, 1280];
const SLICE = 1500;

async function prepare(page: Page, lang: string, premium: boolean) {
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript((language) => {
    localStorage.setItem('i18nextLng', language);
    localStorage.setItem('cookie-consent-status', 'essential');
  }, lang);
  const user = makeUser();
  await mockSupabase(page, { user, tables: {
    subscribers: premium ? [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }] : [],
  } });
  if (premium) await signInAs(page, user);
}

/** Grids whose last row holds one card while the rows above hold more, and icons drawn as specks. */
async function shape(page: Page) {
  return page.evaluate(() => {
    const lone: string[] = [];
    for (const grid of document.querySelectorAll('body *')) {
      if (getComputedStyle(grid).display !== 'grid') continue;
      const cards = [...grid.children].filter((c) => c.getBoundingClientRect().height > 20);
      if (cards.length < 3) continue;
      const rows = new Map<number, number>();
      for (const c of cards) {
        const top = Math.round(c.getBoundingClientRect().top);
        rows.set(top, (rows.get(top) ?? 0) + 1);
      }
      const counts = [...rows.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
      if (counts.length > 1 && counts[counts.length - 1] === 1 && Math.max(...counts) > 1) {
        lone.push(`${counts.join('+')} ${(grid.textContent ?? '').trim().slice(0, 60)}`);
      }
    }
    const specks = [...document.querySelectorAll('svg.lucide')]
      .filter((s) => { const r = s.getBoundingClientRect(); return r.width > 0 && (r.width < 12 || r.width < r.height - 1); })
      .map((s) => `${Math.round(s.getBoundingClientRect().width)}px ${(s.parentElement?.textContent ?? '').trim().slice(0, 40)}`);
    return { lone, specks };
  });
}

/** The full page cut into columns side by side, so one picture stays readable. */
async function sheet(page: Page, sheetPage: Page, out: string) {
  const width = page.viewportSize()!.width;
  const png = await page.screenshot({ fullPage: true });
  const height = png.readUInt32BE(20);
  const columns = Math.ceil(height / SLICE);
  const scale = width > 800 ? 0.5 : 1;
  const w = width * scale;
  const cells = Array.from({ length: columns }, (_, i) =>
    `<div style="width:${w}px;height:${SLICE * scale}px;background:url(data:image/png;base64,${png.toString('base64')}) 0 ${-i * SLICE * scale}px / ${w}px auto no-repeat;border-right:6px solid #e11"></div>`).join('');
  await sheetPage.setViewportSize({ width: Math.ceil((w + 6) * columns), height: SLICE * scale });
  await sheetPage.setContent(`<body style="margin:0;display:flex;background:#fff">${cells}</body>`);
  await sheetPage.screenshot({ path: out });
}

const PATHS = ['/', '/pricing', '/about', '/gdpr', '/accessibility', '/session-ended', ...landingPages.map((p) => `/${p.slug}`)];
const URDU = ['/', '/pricing', '/about', '/session-ended'];

for (const { lang, premium, paths } of [
  { lang: 'en', premium: false, paths: PATHS },
  { lang: 'ur', premium: false, paths: URDU },
  { lang: 'en', premium: true, paths: ['/', '/session-ended'] },
  { lang: 'ur', premium: true, paths: ['/'] },
]) {
  for (const path of paths) {
    test(`capture ${lang} ${premium ? 'premium' : 'guest'} ${path}`, async ({ page, context }, info) => {
      test.setTimeout(120_000);
      await prepare(page, lang, premium);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(path);
      await page.waitForTimeout(1500);
      const sheetPage = await context.newPage();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        await page.waitForTimeout(700);
        const found = await shape(page);
        const cut = width < 800 ? await cutOff(page) : [];
        const name = `${lang}-${premium ? 'premium' : 'guest'}-${path.replace(/\//g, '') || 'home'}-${width}`;
        console.log(`SHAPE ${name} ${JSON.stringify({ cut, ...found })}`);
        await sheet(page, sheetPage, info.outputPath(`${name}.png`));
      }
    });
  }
}
