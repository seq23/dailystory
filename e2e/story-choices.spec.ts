import { expect, test, type Page } from '@playwright/test';
import { makeUser, mockSupabase, signInAs } from './support/mockSupabase';

test.use({ viewport: { width: 390, height: 844 } });

test('Premium choices fit a phone, drive the next page, and disappear after Finish Story', async ({ page }, testInfo) => {
  // Invented fixtures only. No paid inference, images, email or database requests.
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript(() => localStorage.setItem('storyImagesEnabled', '0'));
  const user = makeUser();
  const first = 'The little fox walks to a big tree. A bird sits on a low branch. The fox sees a blue door and a small red key. The bird waves a wing and sings a song.';
  const next = 'The fox asks the bird for help. The bird points to the key and smiles. Together they lift the key to the blue door. A soft light shines from the lock. Something inside begins to sing.';
  const ending = 'The fox opens the door and finds a warm room full of books. The bird reads a story with the fox. They walk home under the bright stars, happy to have made a new friend. The end.';
  const options = ['Open the door', 'Ask the bird for help', 'Look at the key'];
  const state = await mockSupabase(page, { user, story: { success: true, pages: [first], choices: options }, tables: {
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
  // The Start here! chip has its own spec at 390/820/1280: e2e/start-here-chip.spec.ts.
  await expect(page.getByTestId('story-text-scroll-mobile')).toBeVisible({ timeout: 20_000 });
  const choices = page.getByRole('region', { name: 'Pick what happens next' });
  await expect(choices).toBeVisible({ timeout: 20_000 });
  const buttons = choices.getByRole('button');
  await expect(buttons).toHaveCount(3);
  for (const button of await buttons.all()) {
    await button.scrollIntoViewIfNeeded();
    const rect = await button.boundingBox();
    expect(rect).not.toBeNull();
    expect(rect!.height).toBeGreaterThanOrEqual(48);
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(390);
  }
  await choices.screenshot({ path: testInfo.outputPath('choices-phone.png') });
  const generated = () => state.calls.filter(c => c.fn === 'generate-adaptive-story');
  const before = generated().length;
  state.story = { success: true, pages: [next], choices: ['Turn the key', 'Listen to the song', 'Look for a window'] };
  await choices.getByRole('button', { name: options[1], exact: true }).click();
  await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('The fox asks the bird for help');
  expect(generated()).toHaveLength(before + 1);
  expect(generated()[before].body.config).toMatchObject({ selectedChoice: options[1], sessionType: 'premium', pageNumber: 2 });

  // Going back is reading, not a new branch or another generation call.
  await page.getByRole('button', { name: /^back$/i }).first().click();
  await expect(choices).toHaveCount(0);
  await page.getByRole('button', { name: /^next$/i }).first().click();
  await expect(choices).toBeVisible();
  expect(generated()).toHaveLength(before + 1);

  state.story = { success: true, pages: [ending], metadata: { endingKind: 'home' } };
  await page.getByRole('button', { name: /^finish story!?$/i }).first().click();
  await page.getByRole('button', { name: 'Home and cozy', exact: true }).click();
  await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('The end.');
  expect(generated()[generated().length - 1].body.config.isEndingPage).toBe(true);
  await expect(choices).toHaveCount(0);
});

// The submit check on the built site at 390 px: an address is named back to the parent and no story
// is asked for; the same screen then sends an ordinary wish. All text is made up.
const ADDRESS = 'make a story about me, I live at 12 Oak Street';
const REFUSED = 'Personal information detected - please review for safety';

const offline = async (page: Page) => {
  await page.route('**/*', route => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(route.request().url())
    ? route.continue() : route.abort());
  await page.addInitScript(() => localStorage.setItem('storyImagesEnabled', '0'));
};
const page1 = 'The little dragon wakes up. She is seven today. Her friend brings a kite. They run up the green hill and laugh together in the sun.';

test('the new-story box refuses an address and sends an ordinary wish', async ({ page }, testInfo) => {
  await offline(page);
  const user = makeUser();
  const state = await mockSupabase(page, { user, story: { success: true, pages: [page1] }, tables: {
    child_profiles: [{ id: '22222222-2222-4222-8222-222222222222', parent_user_id: user.id, display_name: 'Pip', age: 7, grade_level: '2', avatar: { type: 'prefer-not-to-answer' } }],
    subscribers: [{ id: 'fixture-sub', user_id: user.id, email: user.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }],
  } });
  const generated = () => state.calls.filter(c => c.fn === 'generate-adaptive-story');
  await signInAs(page, user);
  await page.goto('/');
  await page.getByRole('button', { name: 'Only needed', exact: true }).click();
  await page.getByRole('button', { name: /create your first story/i }).click();
  const dialog = page.getByTestId('new-story-dialog');
  const box = dialog.getByRole('textbox').first();
  await box.fill(ADDRESS);
  await dialog.getByTestId('write-story').click();
  const message = dialog.getByRole('alert').filter({ hasText: REFUSED });
  await expect(message).toBeVisible();
  await expect(message).not.toContainText('Oak');
  await message.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('wish-box-refused-phone.png') });
  await page.waitForTimeout(1500);
  expect(generated()).toHaveLength(0);

  await box.fill('a dragon who is 7');
  await dialog.getByTestId('write-story').click();
  await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('The little dragon wakes up', { timeout: 20_000 });
  // The app sends a wish on as theme keywords, so "dragon" is what reaches the story.
  expect(JSON.stringify(generated().map(c => c.body))).toContain('keywords: dragon');
  expect(JSON.stringify(generated().map(c => c.body))).not.toContain('Oak');
});

test('the story form refuses an address on each step that can create', async ({ page }, testInfo) => {
  await offline(page);
  const state = await mockSupabase(page, { story: { success: true, pages: [page1] } });
  const generated = () => state.calls.filter(c => c.fn === 'generate-adaptive-story');
  await page.goto('/?action=new-story');
  await page.getByRole('button', { name: 'Only needed', exact: true }).click();
  await page.locator('#name').fill(ADDRESS);
  const message = page.getByRole('alert').filter({ hasText: REFUSED });
  const refused = async (shot: string) => {
    await expect(message).toBeVisible();
    await expect(message).not.toContainText('Oak');
    await message.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(shot) });
    await page.waitForTimeout(1500);
    expect(generated()).toHaveLength(0);
  };
  await page.getByRole('button', { name: 'Skip and create story now' }).click();
  await refused('story-form-step1-refused-phone.png');

  await page.getByRole('button', { name: /Add Reading Preferences/ }).click();
  await page.getByRole('button', { name: /Add Personal Details/ }).click();
  await page.getByRole('button', { name: /Create My Perfect Story/ }).click();
  await refused('story-form-step3-refused-phone.png');
});
