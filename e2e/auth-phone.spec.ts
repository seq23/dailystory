// The sign-up page on a phone with the cookie bar showing: the bar must not sit on the boxes a
// parent has to fill in. At 390 px the password box is clear; at 320 px the first boxes are.
import { expect, test } from '@playwright/test';

const SIZES = [
  { width: 390, height: 844, clear: '#signup-password' },
  { width: 390, height: 664, clear: '#signup-password' },
  { width: 320, height: 568, clear: '#signup-email' },
] as const;

for (const { width, height, clear } of SIZES) {
  test(`cookie bar leaves the sign-up form clear at ${width}x${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.route('**/*', route =>
      /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url()) ? route.continue() : route.abort());
    await page.goto('/auth');
    const bar = page.getByTestId('cookie-banner');
    await expect(bar).toBeVisible({ timeout: 20_000 });
    // All three choices and the privacy link stay on the bar.
    for (const name of ['Choices', 'Only needed', 'OK, allow all']) {
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
    }
    await expect(bar.getByRole('link', { name: 'Privacy' })).toBeVisible();
    const box = page.locator(clear);
    await expect(box).toBeVisible();
    // The bar slides in: measure it where it comes to rest, not on the way up.
    await bar.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished)));
    await page.evaluate(() => document.fonts.ready);
    await testInfo.attach(`auth-${width}x${height}`, { body: await page.screenshot(), contentType: 'image/png' });
    await expect.poll(async () => {
      const field = (await box.boundingBox())!;
      const top = (await bar.boundingBox())!.y;
      return Math.round(field.y + field.height - top);
    }, { message: `${clear} ends above the cookie bar` }).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'nothing runs off the side').toBeLessThanOrEqual(width);
    await bar.getByRole('button', { name: 'Only needed', exact: true }).click();
    await expect(bar).toBeHidden();
  });
}
