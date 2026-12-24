// Guard (24 Dec 2026, seen live): the closing screen showed numbers nothing had measured.
// "100% Accuracy" was a constant, "1 of 1 pages" sat on a six-page story, the heading said
// "Completed" after one page, and the story's own level read as "Reads at 2nd grade".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n/config";
import SessionEnded from "@/pages/SessionEnded";
import { readsAtLabel } from "@/lib/readingLevelMap";
import { saveLastReadStory } from "@/lib/lastReadStory";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() }, auth: { getUser: vi.fn() }, from: vi.fn() },
}));

const ROOT = join(__dirname, "../../..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// What the reading page sends after 26 seconds on page 1 of a six-page guest story.
const ONE_PAGE = { wordsRead: 37, pagesRead: 1, totalPages: 6, lastPageReached: false, timeSpent: 26000, readingGrade: "2" };

const show = (stats: Record<string, unknown>) => {
  render(
    <MemoryRouter initialEntries={[`/session-ended?stats=${encodeURIComponent(JSON.stringify(stats))}`]}>
      <SessionEnded onHome={() => {}} onNewStory={() => {}} />
    </MemoryRouter>,
  );
  return () => document.body.textContent ?? "";
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await i18n.changeLanguage("en");
});
afterEach(cleanup);

describe("the closing screen shows only what this session did", () => {
  it("a session that stopped on page 1 of 6", () => {
    const text = show(ONE_PAGE);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Reading Session Ended/);
    expect(text()).not.toMatch(/completed/i);
    expect(screen.getByTestId("session-pages").textContent).toContain("1 of 6 pages");
    expect(screen.getByText("Words Read").previousElementSibling?.textContent).toBe("37");
    expect(screen.getByText("Time Spent").previousElementSibling?.textContent).toBe("0:26");
    expect(screen.getByTestId("story-level").textContent).toBe("Story level: 2nd grade");
  });

  it("says Completed only when the last page was reached", () => {
    show({ ...ONE_PAGE, pagesRead: 6, lastPageReached: true });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Reading Session Completed!/);
    expect(screen.getByTestId("session-pages").textContent).toContain("6 of 6 pages");
  });

  it("shows no accuracy, vocabulary or worked-out page figure, even when the address carries one", () => {
    const text = show({ ...ONE_PAGE, accuracy: 100 });
    expect(text()).not.toMatch(/accuracy|100%|pages read|level up|reads at/i);
    expect(screen.queryByText(/^Vocabulary$/)).toBeNull(); // the Premium benefit line may name it
  });

  it("draws no page bar when the story's page total is unknown", () => {
    show({ wordsRead: 37, pagesRead: 1, timeSpent: 26000 });
    expect(screen.queryByTestId("session-pages")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/^Reading Session Ended/);
  });

  it("one second is one second, not 16:40", () => {
    show({ ...ONE_PAGE, timeSpent: 1000 });
    expect(screen.getByText("Time Spent").previousElementSibling?.textContent).toBe("0:01");
  });

  it("takes the page total from the story kept on the reading page when the stats have no words", () => {
    saveLastReadStory({ text: "The fox ran home.", title: "Fox", pagesRead: 2, wordsRead: 12, totalPages: 6, lastPageReached: false });
    show({ wordsRead: 0, pagesRead: 0, timeSpent: 26000 });
    expect(screen.getByTestId("session-pages").textContent).toContain("2 of 6 pages");
  });

  it("the story level is translated in every other language", async () => {
    for (const lang of ["ar", "es", "fr", "hi", "pt", "ur", "zh"]) {
      await i18n.changeLanguage(lang);
      const own = JSON.parse(read(`src/i18n/locales/${lang}.json`));
      for (const label of [readsAtLabel("2"), readsAtLabel(null, "developing")]) {
        expect(label, lang).toContain(own.ui.story_level.replace("{{grade}}", "").trim());
        expect(label, lang).not.toMatch(/Story level|Reads at/);
      }
      expect(own.sessionEnded.ended, lang).not.toMatch(/Session/);
      expect(own.sessionEnded.premiumEnded, lang).not.toMatch(/Session/);
    }
  });
});

describe("the two places that build the stats", () => {
  const page = read("src/components/CleanStoryDisplay.tsx");
  const timer = read("src/hooks/useStoryLogic.tsx");

  it("send the story's page total and whether its last page was reached, and no accuracy", () => {
    for (const source of [page, timer]) {
      expect(source).toMatch(/totalPages: \w+\??\.totalPages/);
      expect(source).toMatch(/lastPageReached: \w+\??\.lastPageReached/);
      expect(source).not.toMatch(/accuracy:/);
    }
  });

  it("the screen works out no figure from the word count", () => {
    expect(read("src/pages/SessionEnded.tsx")).not.toMatch(/\/ *200\b|sessionStartStats|sessionStats\.accuracy/);
  });

  it("time read counts the minutes an extension added", () => {
    expect(page).toMatch(/addedSecondsRef\.current \+= newValue - timeRemaining;/);
    expect(page).toMatch(/const timeSpent = Math\.max\(0, 20 \* 60 \+ addedSecondsRef\.current - timeRemaining\) \* 1000;/);
  });
});
