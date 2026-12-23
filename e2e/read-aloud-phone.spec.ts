import { expect, test } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

// A paid reader on a phone taps Read to me: the page text, first name included, goes to
// the app's own voice function (Cloudflare Workers AI behind it); the browser never
// talks to ElevenLabs, and no talking-helper button is shown. Invented fixtures only.
test.use({ viewport: { width: 390, height: 844 } });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a paid reader hears a story with no voice helper on a phone (${colorScheme})`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme });
    const outside: string[] = [];
    page.on('request', (r) => { if (/elevenlabs/i.test(new URL(r.url()).host)) outside.push(r.url()); });
    page.on('websocket', (ws) => { if (/elevenlabs/i.test(ws.url())) outside.push(ws.url()); });
    await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
      ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem('storyImagesEnabled', '0'));
    const user = makeUser();
    const first = 'Pip walks to a big tree. A bird sits on a low branch. Pip sees a blue door and a small red key.';
    const state = await mockSupabase(page, { user, story: { success: true, pages: [first] }, tables: {
      child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
      subscribers: [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }],
    } });
    await signInAs(page, user);
    await page.goto('/');
    await page.getByRole('button', { name: 'Only needed', exact: true }).click();
    await page.getByRole('button', { name: /create your first story/i }).click();
    const dialog = page.getByTestId('new-story-dialog');
    await dialog.getByRole('button', { name: /\+ space/i }).click();
    await dialog.getByTestId('write-story').click();
    await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('Pip walks', { timeout: 20_000 });

    const read = page.getByRole('button', { name: 'Read to me', exact: true });
    await expect(read).toBeVisible();
    await expect(page.getByRole('button', { name: /buddy|charlotte|voice chat/i })).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`read-aloud-${colorScheme}.png`) });
    await read.click();
    await expect.poll(() => state.calls.filter((c) => c.fn === 'elevenlabs-tts-smart').length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(JSON.stringify(state.calls.find((c) => c.fn === 'elevenlabs-tts-smart')!.body)).toContain('Pip walks');
    expect(state.calls.filter((c) => c.fn === 'elevenlabs-agent-signed-url')).toEqual([]);
    // The mock answers with no audio, which is the failure path: the device voice, never ElevenLabs.
    await page.waitForTimeout(1500);
    expect(outside).toEqual([]);
    await expect(page.getByText(/connection failed/i)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}
