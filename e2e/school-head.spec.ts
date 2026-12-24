// The two public school screens, /schools/read and /schools/sample, as a search engine and a visitor
// get them: in the sitemap, with their own title, description and canonical in the page as built
// and in the open app, the author named, and the old head put back on the way out.
import { expect, test, type Page } from '@playwright/test';
import { mockSupabase } from './support/mockSupabase';

const SITE = 'https://time-2-read.com';
const PAGES = [
  { path: '/schools/read', door: /Read to a group/, title: 'Read to a group: one story, no sign-in | Time-2-Read', back: /Back to schools/ },
  { path: '/schools/sample', door: /See a sample class/, title: 'Sample class: what a school sees | Time-2-Read', back: /Leave the sample/ },
];

const head = (page: Page) =>
  page.evaluate(() => ({
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
  }));

for (const { path, door, title, back } of PAGES) {
  test(`${path} is in the sitemap with its own title, description and canonical`, async ({ page, request }) => {
    expect(await (await request.get('/sitemap.xml')).text()).toContain(`<loc>${SITE}${path}</loc>`);

    // The file as built, before any script runs: what a crawler reads.
    const built = await (await request.get(`${path}/index.html`)).text();
    expect(built).toContain(`<title>${title}</title>`);
    expect(built).toContain(`<link rel="canonical" href="${SITE}${path}"`);

    await mockSupabase(page, { user: null });
    await page.goto('/schools');
    await expect(page.getByRole('link', { name: door })).toBeVisible();
    const before = await head(page);
    await page.getByRole('link', { name: door }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator('a[rel="author"]')).toBeVisible();
    await expect.poll(async () => (await head(page)).title).toBe(title);
    const open = await head(page);
    expect(open.canonical).toBe(`${SITE}${path}`);
    expect(built).toContain(`<meta name="description" content="${open.description}"`);
    expect(open.description).not.toBe(before.description);

    await page.getByRole('link', { name: back }).first().click();
    await expect(page).toHaveURL(/\/schools$/);
    await expect.poll(() => head(page)).toEqual(before);
  });
}
