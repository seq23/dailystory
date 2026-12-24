// A saved story reopened on the built site, on a phone and on a computer: the parent sees the
// story's own words and title with the pictures kept in the account, and nothing is drawn again.
// A free reader's closing screen says in one line that quizzes are part of Premium.
// Each screen is captured (SHOTS=<folder> says where); SHOT_PICTURE=<file> is the picture shown.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { makeUser, mockSupabase, signInAs, SUPABASE_HOST } from "./support/mockSupabase";

const SIZES = [
  { name: "small-phone", width: 320, height: 640 },
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
];

const ONE_PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const STORY = {
  id: "story-garden",
  title: "Zuri and the Sunflower Seeds",
  difficulty: "easy",
  estimatedReadingTime: 1,
  wordCount: 18,
  segments: [
    { text: "Zuri stood at the garden gate holding her red watering can." },
    { text: "Her friend Rose came running with a blue bucket of water." },
  ],
};

const link = (page: number) =>
  `${SUPABASE_HOST}/storage/v1/object/sign/story-pictures/u/s/page-${page}.webp?token=t`;

async function dismissCookies(page: Page) {
  const essential = page.getByRole("button", { name: /only needed|essential/i });
  if (await essential.count()) await essential.first().click();
}

/** Each screen is kept with the run's captures (CI uploads test-results), or in SHOTS. */
async function shoot(page: Page, name: string) {
  const path = process.env.SHOTS ? `${process.env.SHOTS}/${name}.png` : test.info().outputPath(`saved-story-${name}.png`);
  await page.screenshot({ path });
}

// An uncaught error on any screen fails the walk; console errors are printed in the run log.
let crashes: string[] = [];
test.beforeEach(({ page }) => {
  crashes = [];
  page.on("pageerror", (error) => crashes.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.log(`CONSOLE_ERROR ${test.info().title} | ${message.text().slice(0, 200)}`);
  });
});
test.afterEach(() => expect(crashes).toEqual([]));

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("a saved story opens with its own words and its kept pictures, and draws nothing", async ({ page }) => {
      const user = makeUser();
      const until = new Date(Date.now() + 15 * 86_400_000).toISOString();
      const state = await mockSupabase(page, {
        user,
        tables: {
          subscribers: [{ id: "s1", user_id: user.id, email: user.email, subscribed: false, override_premium: true, override_end: until, subscription_tier: "premium" }],
          child_profiles: [{ id: "22222222-2222-4222-8222-222222222222", parent_user_id: user.id, display_name: "Zuri", age: 7, grade_level: "2", avatar: { type: "prefer-not-to-answer" } }],
          saved_stories: [{ id: "44444444-4444-4444-8444-444444444444", user_id: user.id, title: STORY.title, content: STORY, difficulty: "easy", is_favorite: false, word_count: 18, estimated_reading_time: 1, created_at: "2026-12-01T00:00:00Z" }],
        },
      });
      await page.route(`${SUPABASE_HOST}/functions/v1/story-pictures`, async (route) => {
        const asked = route.request().postDataJSON() ?? {};
        state.calls.push({ fn: "story-pictures", body: asked });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(asked.action === "open" ? { pictures: [{ page: 0, url: link(0) }, { page: 1, url: link(1) }] } : {}),
        });
      });
      await page.route(`${SUPABASE_HOST}/storage/v1/object/sign/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: process.env.SHOT_PICTURE ? "image/webp" : "image/png",
          body: process.env.SHOT_PICTURE ? readFileSync(process.env.SHOT_PICTURE) : ONE_PIXEL,
        }),
      );

      await signInAs(page, user);
      await page.goto("/");
      await dismissCookies(page);
      await expect(page.getByTestId("premium-badge")).toContainText(/Premium active until/, { timeout: 15_000 });
      // The menu starts open on a computer, where a press would close it.
      const menu = page.getByTestId("menu-button").first();
      if ((await menu.getAttribute("aria-expanded")) === "false") await menu.click();
      await page.getByText("Story Library", { exact: true }).filter({ visible: true }).last().click();
      // My Stories stays on the page out of sight, with the same story in it: ask only for what is seen.
      await expect(page.getByRole("heading", { level: 1, name: "Story Library" })).toBeVisible();
      await expect(page.getByText(STORY.title).filter({ visible: true }).first()).toBeVisible();
      await shoot(page, `library-${size.name}`);
      // By its full name: "Reading settings" in the side menu also starts with "Read".
      await page.getByRole("button", { name: "Read Story" }).filter({ visible: true }).first().click();

      // The reading screen is laid out once for phones and once for wider screens; one is shown.
      await expect(page.getByText(STORY.segments[0].text).filter({ visible: true })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(STORY.title).filter({ visible: true }).first()).toBeVisible();
      await expect(page.locator(`img[src="${link(0)}"]`).filter({ visible: true }).first()).toBeVisible();
      await shoot(page, `reopened-${size.name}`);

      expect(state.calls.filter((c) => c.fn === "story-pictures").map((c) => c.body.action)).toContain("open");
      expect(state.calls.filter((c) => c.fn === "runware-generate-image")).toEqual([]);
    });

    test("a free reader's closing screen says quizzes are part of Premium", async ({ page }) => {
      const user = makeUser();
      await mockSupabase(page, { user });
      await signInAs(page, user);
      const stats = { wordsRead: 60, timeSpent: 90, pagesRead: 2, isPremium: false };
      await page.goto(`/session-ended?stats=${encodeURIComponent(JSON.stringify(stats))}`);
      await dismissCookies(page);
      const line = page.getByText("Quizzes are part of Premium.");
      await expect(line).toBeVisible({ timeout: 15_000 });
      await line.scrollIntoViewIfNeeded();
      await shoot(page, `quiz-line-${size.name}`);
    });
  });
}
