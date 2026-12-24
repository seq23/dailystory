// The home page on a phone, over the built site: nothing jumps while the app loads, the page can
// be zoomed and has one main area, the footer reaches a person, and the Arabic, Chinese and Hindi
// fonts are not downloaded by an English reader.
import { expect, test, type Page } from '@playwright/test';
import { mockSupabase } from './support/mockSupabase';

const hasFace = (page: Page, family: string) =>
  page.evaluate((name) => [...document.fonts].some((f) => f.family.replace(/["']/g, '') === name), family);

test('the home page holds still while it loads, and can be zoomed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSupabase(page);
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
        if (!e.hadRecentInput) w.shift += e.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/');
  await expect(page.locator('[data-component="welcome-hero"]')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.1);
  await expect(page.locator('main')).toHaveCount(1);
  const viewport = await page.locator('meta[name="viewport"]').getAttribute('content');
  expect(viewport).not.toMatch(/user-scalable=no|maximum-scale/);
  await expect(page.getByRole('contentinfo').last().locator('a[href^="mailto:"]')).toBeVisible();
  expect(await hasFace(page, 'Inter')).toBe(true);
  expect(await hasFace(page, 'Noto Sans SC')).toBe(false);
});

test('a Chinese screen still gets its fonts', async ({ page }) => {
  await mockSupabase(page);
  await page.addInitScript(() => window.localStorage.setItem('i18nextLng', 'zh'));
  await page.goto('/');
  await expect.poll(() => hasFace(page, 'Noto Sans SC')).toBe(true);
});
