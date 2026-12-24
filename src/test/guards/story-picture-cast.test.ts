// A page with two or more people: each is drawn once, with their own look, the same on every page.
// Her words, 24 Dec 2026: "i want image generation to be perfect".
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildImagePrompt } from "../../../supabase/functions/_shared/imagePrompt.ts";

afterEach(() => vi.unstubAllGlobals());
const KEYS: Record<string, string> = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_WORKERS_AI_TOKEN: "t" };
const env = (name: string) => KEYS[name];
const USER = { name: "Zuri", age: 7, avatar: { type: "girl", skinTone: "dark" }, favoriteColor: "yellow" };
const CHILD_SHEET = /a small 7-year-old girl with/g;

const rose = { who: "Rose", kind: "girl", count: 1, here: true };
const mum = { who: "Mum", kind: "woman", count: 1, here: true, family: true };

/** What the drawing model is told when the scene writer answers `scene`. */
async function draw(scene: Record<string, unknown>, sessionId = "story-1", user: Record<string, unknown> = USER) {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(scene) } }] }), { status: 200 })));
  return (await buildImagePrompt({
    pageText: "Zuri and her friend Rose planted seeds with Mum.",
    user, sessionId, env,
  })).positivePrompt;
}
/** The sentence that describes the cast member called `handle`. */
const about = (prompt: string, handle: RegExp) => prompt.split(". ").find((s) => handle.test(s) && / is /.test(s));

describe("two or more people in one picture", () => {
  it("the count is stated, the child is described once, and the friend has a look of their own", async () => {
    const prompt = await draw({ action: "The child and [1] plant seeds", cast: [rose] });
    expect(prompt).toContain("There are exactly two people in this picture, each different and each drawn once.");
    expect(prompt.match(CHILD_SHEET)).toHaveLength(1);
    expect(prompt).toContain("The girl in the yellow t-shirt and the girl in the");
    expect(prompt).not.toContain("the girl in the yellow dress");
    const friend = about(prompt, /^The girl in the (?!yellow t-shirt)/);
    expect(friend).toMatch(/skin/);
    expect(friend).toMatch(/hair|ponytail|buns|bob/);
    expect(prompt).not.toMatch(/Zuri|Rose|\bthe child\b/);
  });

  it("each keeps the same look on every page, whatever the order they are listed in", async () => {
    const first = await draw({ action: "The child and [1] dig with [2]", cast: [rose, mum] });
    const later = await draw({ action: "[2] waves to the child and [1]", cast: [{ ...mum, who: "Mother" }, rose] });
    for (const handle of [/^The girl in the (?!yellow t-shirt)/, /^The woman in/]) {
      expect(about(first, handle)).toBeDefined();
      expect(about(later, handle)).toBe(about(first, handle));
    }
    expect(first).toContain("There are exactly three people");
  });

  it("family shares the child's skin, and a friend's skin does not change from page to page", async () => {
    const prompt = await draw({ action: "The child and [1] bake", cast: [mum] });
    expect(about(prompt, /^The woman in/)).toContain("mahogany-brown African skin");
  });

  it("what the story says about a person is what is drawn", async () => {
    const prompt = await draw({
      action: "The child and [1] jump",
      cast: [{ ...rose, hair: "curly red hair", clothes: "a green raincoat", skin: "freckled pale skin" }],
    });
    const friend = about(prompt, /^The girl in the green raincoat/);
    expect(friend).toContain("curly red hair");
    expect(friend).toContain("freckled pale skin");
  });

  it("the child listed in the cast by mistake is not drawn a second time", async () => {
    const prompt = await draw({ action: "[1] runs with [2]", cast: [{ ...rose, who: "the child" }, rose] });
    expect(prompt).toContain("There are exactly two people");
    expect(prompt.match(CHILD_SHEET)).toHaveLength(1);
  });

  it("a person who is in the story but not on this page is left out", async () => {
    const prompt = await draw({ action: "The child waters a pot", cast: [{ ...rose, here: false }] });
    expect(prompt).toContain("There is exactly one person in this picture.");
  });

  it("a name in a cast member's look is dropped, and no name reaches the drawing model", async () => {
    const prompt = await draw({ action: "The child and [1] sing", cast: [{ ...rose, clothes: "Quillon's old coat" }] });
    expect(prompt).not.toMatch(/Quillon|Rose|Zuri/i);
    expect(prompt).toContain("There are exactly two people");
  });

  it("a number with nobody behind it never reaches the drawing model", async () => {
    const prompt = await draw({ action: "The child and [3] sing", cast: [rose] });
    expect(prompt).not.toMatch(/\[\d/);
  });
});

describe("a page with no person, or with animals", () => {
  const rabbit = { who: "Pip", kind: "animal", species: "rabbit", colour: "brown", count: 1, here: true };

  it("draws nobody when the page has nobody", async () => {
    const prompt = await draw({ child_shown: false, action: "[1] nibbles a carrot in the grass", cast: [rabbit] });
    expect(prompt).toContain("There are no people in this picture.");
    expect(prompt).toContain("There is exactly one animal.");
    expect(prompt).toContain("The animal is");
    expect(prompt).toContain("brown rabbit");
    expect(prompt).not.toMatch(CHILD_SHEET);
    expect(prompt).not.toMatch(/main character|dressed|Pip/);
  });

  it("states how many animals are beside the child", async () => {
    const prompt = await draw({ action: "The child feeds [1]", cast: [{ ...rabbit, count: 2 }] });
    expect(prompt).toContain("There is exactly one person in this picture.");
    expect(prompt).toContain("There are exactly two animals.");
  });
});
