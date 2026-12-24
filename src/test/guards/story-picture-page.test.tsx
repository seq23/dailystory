import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StoryImageService } from "@/services/StoryImageService";
import { ImageGenerationTrigger } from "@/utils/imageGenerationTrigger";
import { isStillThePage } from "@/utils/isStillThePage";

// One picture per page: the reading screen and the automatic trigger share one request, and a
// picture that arrives late is kept only beside the words it was drawn for.
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const drawn = (url: string) => ({ data: { success: true, imageURL: url }, error: null });
/** A request that answers only when the test says so. */
const held = () => {
  let answer!: (value: unknown) => void;
  invoke.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  return (url: string) => answer(drawn(url));
};
const ask = (words: string, page = 1) => StoryImageService.generateStoryImage(words, {}, "story-a", page);

beforeEach(() => {
  invoke.mockReset();
  StoryImageService.clearSession();
  sessionStorage.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("a later page is drawn knowing the story so far", () => {
  const sent = (n: number) => invoke.mock.calls[n][1].body;

  it("page two carries page one's words and its scene, and a new story starts clean", async () => {
    invoke.mockResolvedValue({ data: { success: true, imageURL: "https://pictures.test/1.webp", scene: "a fox by a gate" }, error: null });
    await ask("A fox finds a kite.", 1);
    await ask("The kite is stuck.", 2);
    expect(sent(1)).toMatchObject({ storySoFar: "A fox finds a kite.", previousScene: "a fox by a gate" });
    StoryImageService.clearSession("story-a");
    sessionStorage.clear();
    await ask("A snail wakes up.", 2);
    expect(sent(2).storySoFar).toBe("");
  });

  it("the reading screen's own earlier pages are sent when it has them", async () => {
    invoke.mockResolvedValue(drawn("https://pictures.test/3.webp"));
    await StoryImageService.generateStoryImage("The kite flies.", {}, "story-a", 3, ["A fox finds a kite.", "The kite is stuck."]);
    expect(sent(0).storySoFar).toBe("A fox finds a kite.\nThe kite is stuck.");
  });
});

describe("one picture per page", () => {
  it("the automatic trigger and the reading screen pay for one picture of page one", async () => {
    invoke.mockResolvedValue(drawn("https://pictures.test/1.webp"));
    const events: CustomEvent[] = [];
    const hear = (event: Event) => events.push(event as CustomEvent);
    window.addEventListener("image:generated", hear);
    await ImageGenerationTrigger.triggerAutoGeneration({
      currentPage: 0, totalPages: 6, hasCurrentImage: false, allImages: [], isNetworkAvailable: true,
      userInfo: {}, storyTitle: "Kite", pageText: "A fox finds a kite.", sessionId: "story-a",
    });
    window.removeEventListener("image:generated", hear);
    await ask("A fox finds a kite.", 1); // what the reading screen asks for the same page
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(events[0].detail).toMatchObject({ pageIndex: 0, pageText: "A fox finds a kite." });
  });

  it("two asks while one is being drawn share it", async () => {
    const answer = held();
    const both = Promise.all([ask("A fox finds a kite."), ask("A fox finds a kite.")]);
    answer("https://pictures.test/1.webp");
    const [first, second] = await both;
    expect([first.url, second.url]).toEqual(["https://pictures.test/1.webp", "https://pictures.test/1.webp"]);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("a story that ended gets no late picture, and none is kept for the next one", async () => {
    const answer = held();
    const late = ask("A fox finds a kite.");
    StoryImageService.clearSession("story-a");
    answer("https://pictures.test/old.webp");
    await expect(late).resolves.toMatchObject({ success: false, url: "" });
    invoke.mockResolvedValue(drawn("https://pictures.test/new.webp"));
    await expect(ask("A fox finds a kite.")).resolves.toMatchObject({ url: "https://pictures.test/new.webp" });
  });

  it("a page number with new words is drawn again, never served the old picture", async () => {
    invoke.mockResolvedValueOnce(drawn("https://pictures.test/fox.webp"));
    await ask("A fox finds a kite.");
    invoke.mockResolvedValueOnce(drawn("https://pictures.test/owl.webp"));
    await expect(ask("An owl reads at night.")).resolves.toMatchObject({ url: "https://pictures.test/owl.webp" });
  });

  it("new words do not join a request still drawing the old ones", async () => {
    const fox = held();
    const first = ask("A fox finds a kite.");
    const owl = held();
    const second = ask("An owl reads at night.");
    fox("https://pictures.test/fox.webp");
    owl("https://pictures.test/owl.webp");
    expect((await first).url).toBe("https://pictures.test/fox.webp");
    expect((await second).url).toBe("https://pictures.test/owl.webp");
  });

  it("a late picture belongs only to the page whose words it was drawn for", () => {
    const story = ["A fox finds a kite.", "The kite flies."];
    expect(isStillThePage(story, 0, "A fox finds a kite.")).toBe(true);
    expect(isStillThePage(story, 1, "A fox finds a kite.")).toBe(false);
    expect(isStillThePage(["A new story."], 0, "A fox finds a kite.")).toBe(false);
    expect(isStillThePage(story, 5, undefined)).toBe(false);
  });

  // The reader screen is too big to render here, so its three ways in are read from the file.
  it("the reader screen asks that of every picture before it shows it", () => {
    const screen = readFileSync(join(process.cwd(), "src/components/CleanStoryDisplay.tsx"), "utf8");
    expect(screen.match(/isStillThePage\(storyNowRef\.current, /g)).toHaveLength(3);
  });
});
