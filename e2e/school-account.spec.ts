// One app for schools: an invented school account uses the family app in a real browser, and the
// whole network log is read the way a district technology director would read it. The server side
// of the school lane is proved in src/test/edge/school-account-walk.test.ts; here the question is
// what the browser itself asks for, and what the screen says. CI runs it twice: on the site as it
// is built today (switch off), and on a site built with the school switch on. The switch changes the
// sentence on /schools only. The stand-in's words follow the reader's language, so Arabic is walked too.
// Every name and school here is invented test data. Nothing leaves the machine.
import { readFileSync } from 'node:fs';
import { expect, test, type Page, type Request } from '@playwright/test';
import { makeUser, mockSupabase, signInAs, SUPABASE_HOST } from './support/mockSupabase';

const ON = process.env.VITE_SCHOOLS_ONE_APP === 'on';

const TEACHER = makeUser('test-teacher@example.test', { display_name: 'TEST Teacher' });
const SCHOOL = 'aaaaaaaa-0000-4000-8000-0000000000e1';
const CLASS = 'aaaaaaaa-0000-4000-8000-0000000000e2';
const PUPIL = { id: 'aaaaaaaa-0000-4000-8000-0000000000e3', school_id: SCHOOL, external_id: 'TEST-1', display_name: 'TEST Pupil', school_grade: '2', reading_grade: '2', created_at: '2026-09-01T12:00:00Z' };
const PAGE_ONE = 'The little fox walks to a big tree. A bird sits on a low branch. The fox sees a blue door and a small red key.';

// What the picture function answers a school account (supabase/functions/runware-generate-image).
const REFUSED = { success: false, skipped: 'school-privacy', error: 'Pictures are off for school accounts' };

async function schoolAccount(page: Page, picture: object = REFUSED) {
  const asked: string[] = [];
  page.on('request', (r: Request) => { if (/^(https?|wss?):/.test(r.url())) asked.push(r.url()); });
  page.on('websocket', (ws) => asked.push(ws.url()));
  await signInAs(page, TEACHER);
  await mockSupabase(page, {
    user: TEACHER,
    story: { success: true, pages: [PAGE_ONE] },
    tables: {
      institution_schools: [{ id: SCHOOL, name: 'TEST School' }],
      institution_members: [{ school_id: SCHOOL, user_id: TEACHER.id, role: 'teacher' }],
      institution_classes: [{ id: CLASS, school_id: SCHOOL, teacher_user_id: TEACHER.id, name: 'TEST Class' }],
      institution_students: [PUPIL],
      institution_enrollments: [{ class_id: CLASS, student_id: PUPIL.id, school_id: SCHOOL }],
      institution_app_links: [],
      child_profiles: [{ id: '22222222-2222-4222-8222-2222222222e4', parent_user_id: TEACHER.id, display_name: 'TEST Reader', age: 7, grade_level: '2', avatar: { type: 'preset' } }],
      subscribers: [{ id: 'test-sub', user_id: TEACHER.id, email: TEACHER.email, subscribed: true, subscription_end: '2035-01-01T00:00:00Z', subscription_tier: 'monthly' }],
    },
  });
  await page.route(`${SUPABASE_HOST}/functions/v1/runware-generate-image`, (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
      : route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(picture) }),
  );
  return asked;
}

// Phone and desktop lay the story out separately; only one of the two is on screen.
async function writeStory(page: Page, width: number) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Only needed', exact: true }).click();
  await page.getByRole('button', { name: /create your first story/i }).click();
  const dialog = page.getByTestId('new-story-dialog');
  await dialog.getByRole('button', { name: /\+ space/i }).click();
  await dialog.getByTestId('write-story').click();
  const story = page.getByTestId(width < 768 ? 'story-text-scroll-mobile' : 'story-text-scroll').filter({ visible: true });
  await expect(story).toContainText('The little fox', { timeout: 20_000 });
}

const picture = (page: Page, name: string) => page.locator(`img[src*="${name}"]`).filter({ visible: true }).first();
const takingABreak = (page: Page) => page.getByText('Pictures are taking a break', { exact: true }).filter({ visible: true });

// The account could not be checked, so it may be a family: today's picture and notice stay. This also
// proves the walk below can see the notice it says is absent.
test('a picture refused because the account could not be checked keeps the usual picture and notice', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await schoolAccount(page, { ...REFUSED, laneUnread: true });
  await writeStory(page, 390);
  await expect(picture(page, 'story-picture-placeholder')).toBeVisible({ timeout: 20_000 });
  await expect(takingABreak(page).first()).toBeVisible();
});

for (const width of [320, 390, 1280] as const) {
  test(`an invented school account reads a story and opens its school page at ${width} px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const broke: string[] = [];
    const errors: string[] = [];
    page.on('pageerror', (e) => broke.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
    const asked = await schoolAccount(page);

    await writeStory(page, width);
    // The picture was asked for, refused, and the page shows the stand-in, not a picture from anywhere else.
    await expect(picture(page, 'story-picture-off')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('pictures-off-words').filter({ visible: true })).toHaveText('Pictures are off for school accounts and accounts linked to a class');
    // The other notice promises pictures "come back on their own". This account's never do while it is
    // linked, so it must not be said. Counted once, not retried: it closes by itself.
    await page.waitForTimeout(1_000);
    expect(await takingABreak(page).count()).toBe(0);
    expect(asked.some((u) => u.endsWith('/functions/v1/runware-generate-image'))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`school-story-${width}.png`) });

    await page.goto('/schools');
    await page.getByText('Link an app profile to a roster child', { exact: true }).click();
    const list = page.getByTestId('school-ai-text');
    await expect(list.locator('li')).toHaveCount(ON ? 8 : 7);
    // Switched off: the page says nothing yet about one app for schools.
    await expect(page.getByTestId('schools-one-app')).toHaveCount(ON ? 1 : 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`school-page-${width}.png`) });

    // The network log: this site and our database, nothing else, from first load to the school page.
    const hosts = [...new Set(asked.map((u) => new URL(u).hostname))].sort();
    await testInfo.attach(`school-hosts-${width}.txt`, { body: hosts.join('\n'), contentType: 'text/plain' });
    console.log(`school account hosts at ${width} px: ${hosts.join(', ')}`);
    const database = new URL(SUPABASE_HOST).hostname;
    console.log(`school account console errors at ${width} px: ${errors.length ? errors.join(' | ') : 'none'}`);
    expect(broke).toEqual([]);
    expect(hosts).toContain(database);
    expect(hosts.filter((h) => h !== database && h !== 'localhost' && h !== '127.0.0.1')).toEqual([]);
  });
}

const ARABIC = JSON.parse(readFileSync('src/i18n/locales/ar.json', 'utf8'));

for (const width of [320, 390] as const) {
  test(`a school account reading in Arabic is told pictures are off, in Arabic, at ${width} px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await schoolAccount(page);
    await page.addInitScript(() => {
      localStorage.setItem('i18nextLng', 'ar');
      localStorage.setItem('cookie-consent-status', 'essential');
    });
    await page.goto('/');
    await page.getByRole('button', { name: ARABIC.welcomeHero.ctaButtonNew }).first().click();
    const dialog = page.getByTestId('new-story-dialog');
    await dialog.getByRole('button', { name: /^\+ / }).first().click();
    await dialog.getByTestId('write-story').click();
    await expect(page.getByTestId('story-text-scroll-mobile')).toContainText('The little fox', { timeout: 20_000 });
    await expect(picture(page, 'story-picture-off')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('pictures-off-words').filter({ visible: true })).toHaveText(ARABIC.ui.pictures_are_off_for_school_accounts_and_accounts_linked_to_a_class);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`school-story-ar-${width}.png`) });
  });
}
