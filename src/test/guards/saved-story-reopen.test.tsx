import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BrowserRouter } from "react-router-dom";

// A saved story is opened in the real reading screen: its stored pictures are shown and
// nothing is drawn, so nothing is paid for twice.
const cloud = vi.hoisted(() => {
  const invoke = vi.fn();
  const answer = { data: null, error: null };
  const chain: any = new Proxy({}, {
    get: (_t, prop) => (prop === "then" ? (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok) : () => chain),
  });
  const supabase = {
    functions: { invoke },
    from: () => chain,
    rpc: async () => answer,
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  };
  const draw = vi.fn();
  const save = vi.fn();
  return { invoke, supabase, draw, save };
});
vi.mock("@/services/StoryImageService", () => ({
  StoryImageService: { generateStoryImage: cloud.draw, clearSession() {} },
}));
vi.mock("@/services/premiumStoryManager", () => ({ PremiumStoryManager: { saveStory: cloud.save } }));
vi.mock("@/hooks/useSessionAwareImageLoader", () => ({
  useSessionAwareImageLoader: () => ({ loadImage: async () => true }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: cloud.supabase }));
vi.mock("@/hooks/useSecurityMonitoring", () => ({ useSecurityMonitoring() {} }));
// The test window never loads a picture file, so the picture frame is a plain image here.
vi.mock("@/components/ImageWithFallback", () => ({ ImageWithFallback: ({ src, alt }: any) => <img src={src} alt={alt} /> }));

import CleanStoryDisplay from "@/components/CleanStoryDisplay";
import { deleteStoryAndPictures, keepStoryPictures, latePictures, openStoryPictures, picturesInStory } from "@/services/savedStoryPictures";

const STORY_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const PAGES = ["A fox finds a red kite by the gate.", "The kite flies over the hill."];
const STORED = "https://storage.test/sign/story-pictures/page-0.webp?token=t";
const actions = () => cloud.invoke.mock.calls.map(([name, options]) => `${name}:${options?.body?.action ?? "draw"}`);
const drawingCalls = () => [
  ...cloud.draw.mock.calls,
  ...cloud.invoke.mock.calls.filter(([name]) => /generate-image|generate-story/.test(String(name))),
];

const open = (savedId: string | undefined) =>
  render(
    <BrowserRouter>
      <CleanStoryDisplay
        userInfo={{ name: "Comet", age: 7, grade: "2", nativeLanguage: "en", difficultyLevel: "beginner" } as never}
        isPremium
        onSessionEnded={() => {}}
        onHome={() => {}}
        onUpgrade={() => {}}
        currentStory={{ isFromSavedStory: true, savedId, title: "Kite", segments: PAGES.map((text) => ({ text })) }}
      />
    </BrowserRouter>,
  );

beforeEach(() => {
  cloud.invoke.mockReset();
  cloud.draw.mockReset();
  cloud.draw.mockResolvedValue({ success: false });
  cloud.save.mockReset();
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("what a save and a delete may claim", () => {
  const two = { 0: "https://im.runware.ai/0.webp", 1: "https://im.runware.ai/1.webp" };

  it("counts only the pictures the server says it kept", async () => {
    cloud.invoke.mockResolvedValue({ data: { kept: [1] }, error: null });
    await expect(keepStoryPictures(STORY_ID, two)).resolves.toEqual({ kept: 1, wanted: 2 });
  });

  it.each([
    ["refuses", { data: null, error: { message: "402" } }],
    ["answers nothing", { data: null, error: null }],
  ])("claims none when the server %s", async (_what, answer) => {
    cloud.invoke.mockResolvedValue(answer);
    await expect(keepStoryPictures(STORY_ID, two)).resolves.toEqual({ kept: 0, wanted: 2 });
  });

  it("never treats a stand-in drawn in the browser as a picture to keep", () => {
    expect(picturesInStory({ cachedImages: { 0: "data:image/svg+xml;base64,AAAA", 1: two[1] } })).toEqual({ 1: two[1] });
  });

  it("says a delete failed, so the story is not shown as gone", async () => {
    cloud.invoke.mockResolvedValue({ data: null, error: { message: "503" } });
    await expect(deleteStoryAndPictures(STORY_ID)).rejects.toThrow();
  });

  it("takes a late picture only for the words that were saved, and only once", () => {
    const copy = { id: STORY_ID, pages: PAGES, asked: new Set([two[0]]) };
    expect(latePictures(copy, PAGES, two)).toEqual({ 1: two[1] });
    expect(latePictures(copy, [PAGES[0], "The same page at another level."], two)).toEqual({});
    expect(latePictures(copy, [...PAGES, "A new page."], { 2: two[1] })).toEqual({});
  });

  it("gives up on stored pictures that never come, so the story still opens", async () => {
    cloud.invoke.mockReturnValue(new Promise(() => {}));
    await expect(openStoryPictures(STORY_ID, 20)).resolves.toEqual({});
  });
});

describe("a saved story opened again", () => {
  it("shows its stored picture and draws nothing", async () => {
    let answer!: (value: unknown) => void;
    cloud.invoke.mockImplementation((name: string) =>
      name === "story-pictures" ? new Promise((resolve) => (answer = resolve)) : Promise.resolve({ data: null, error: null }),
    );
    open(STORY_ID);
    await waitFor(() => expect(actions()).toContain("story-pictures:open"));
    // The words are up while the pictures are still coming, and nothing is drawn meanwhile.
    expect(screen.getAllByText(/fox/i).length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 1500));
    expect(drawingCalls()).toEqual([]);
    answer({ data: { pictures: [{ page: 0, url: STORED }] }, error: null });
    await waitFor(() => expect(document.querySelector(`img[src="${STORED}"]`)).not.toBeNull());
    await new Promise((r) => setTimeout(r, 1500));
    expect(drawingCalls()).toEqual([]);
    // What is already stored is not sent to be stored again.
    expect(actions()).not.toContain("story-pictures:keep");
  }, 20_000);

  it("keeps a picture that had to be drawn after the save", async () => {
    const late = "https://im.runware.ai/late.webp";
    cloud.draw.mockResolvedValue({ success: true, url: late });
    cloud.invoke.mockImplementation((name: string, options: any) =>
      Promise.resolve(
        name !== "story-pictures"
          ? { data: null, error: null }
          : { data: options.body.action === "keep" ? { kept: [0] } : { pictures: [] }, error: null },
      ),
    );
    open(STORY_ID);
    await waitFor(() => expect(actions()).toContain("story-pictures:keep"), { timeout: 8000 });
    const sent = cloud.invoke.mock.calls.find(([, options]) => options?.body?.action === "keep")![1].body;
    expect(sent).toEqual({ action: "keep", storyId: STORY_ID, pictures: [{ page: 0, url: late }] });
  }, 20_000);

  it("keeps a picture that was still being drawn when the story was saved", async () => {
    const late = "https://im.runware.ai/after-save.webp";
    let finish!: (value: unknown) => void;
    cloud.draw.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    cloud.save.mockResolvedValue({ id: STORY_ID, pictures: { kept: 0, wanted: 0 } });
    cloud.invoke.mockResolvedValue({ data: { kept: [0] }, error: null });
    open(undefined);
    await waitFor(() => expect(cloud.draw).toHaveBeenCalled(), { timeout: 8000 });
    fireEvent.click(screen.getAllByRole("button", { name: /^save/i })[0]);
    await waitFor(() => expect(cloud.save).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 100));
    expect(actions()).not.toContain("story-pictures:keep");
    finish({ success: true, url: late });
    await waitFor(() => expect(actions()).toContain("story-pictures:keep"), { timeout: 8000 });
  }, 20_000);
});
