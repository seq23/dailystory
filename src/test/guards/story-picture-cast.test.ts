// A page with two or more people: each is drawn once, with their own look, the same on every page.
// Her words, 24 Dec 2026: "i want image generation to be perfect".
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildImagePrompt } from "../../../supabase/functions/_shared/imagePrompt.ts";

afterEach(() => vi.unstubAllGlobals());
const KEYS: Record<string, string> = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_WORKERS_AI_TOKEN: "t" };
const env = (name: string) => KEYS[name];
const USER = { name: "Zuri", age: 7, avatar: { type: "girl", skinTone: "dark" }, favoriteColor: "yellow" };
const CHILD_SHEET = /a small 7-year-old girl with/g;

const rose = { who: "Rose", kind: "girl", count: 1, on_page: "Rose" };
const mum = { who: "Mum", kind: "woman", count: 1, on_page: "Mum", family: true };
const PAGE = "Zuri and her friend Rose planted seeds with Mum.";

/** What the drawing model is told when the scene writer answers `scene`. */
async function draw(scene: Record<string, unknown>, sessionId = "story-1", user: Record<string, unknown> = USER, pageText = PAGE) {
  vi.stubGlobal("fetch", vi.fn(async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(scene) } }] }), { status: 200 })));
  return (await buildImagePrompt({
    pageText,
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

  it("that mistaken entry takes no colour or hair away from the friend, so their look holds on every page", async () => {
    const action = "The child and [2] run";
    const self = { ...rose, who: "the child" };
    for (let n = 0; n < 30; n++) {
      const listed = await draw({ action, cast: [self, rose] }, `story-${n}`);
      const unlisted = await draw({ action: "The child and [1] run", cast: [rose] }, `story-${n}`);
      expect(about(listed, /^The girl in the (?!yellow t-shirt)/)).toBe(about(unlisted, /^The girl in the (?!yellow t-shirt)/));
    }
  });

  it("a person who is in the story but not on this page is left out", async () => {
    const prompt = await draw({ action: "The child waters a pot", cast: [{ ...rose, on_page: "" }] });
    expect(prompt).toContain("There is exactly one person in this picture, shown only once, alone.");
  });

  it("someone the writer adds with words the page does not hold is left out", async () => {
    const prompt = await draw({ action: "The child waters a pot", cast: [{ ...rose, who: "teacher", kind: "woman", on_page: "the teacher" }] });
    expect(prompt).toContain("There is exactly one person in this picture");
    expect(prompt).not.toContain("The woman in");
  });

  it("a friend named in the action is drawn as themself, and a name that is a plain word never leaves", async () => {
    const prompt = await draw({ action: "The child and Rose pour water with her Mum", place: "Rose's garden", objects: "a red rose by the wall", cast: [rose, mum] });
    expect(prompt).toContain("There are exactly three people");
    expect(prompt).toMatch(/and the girl in the [a-z]+ dress pour water with the woman in the [a-z]+ cardigan/);
    expect(prompt).not.toMatch(/Rose|Mum|her the|the the/);
    expect(prompt).toContain("A red rose by the wall.");
    expect(prompt).toContain("Place: Garden.");
  });

  it("a friend's orange clothes read as English", async () => {
    let all = "";
    for (let i = 0; i < 40; i++) all += await draw({ action: "The child and [1] sing", cast: [rose] }, `story-${i}`);
    expect(all).toContain(" an orange ");
    expect(all).not.toContain(" a orange ");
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

describe("what the drawing model is told only once", () => {
  const rabbit = { who: "Pip", kind: "animal", species: "rabbit", colour: "brown", count: 1, on_page: "seeds" };
  const dad = { ...mum, who: "Dad", kind: "man" };

  it("a lone child is one sentence with what they are doing, never a second mention", async () => {
    const prompt = await draw({ action: "The child sits by the window", cast: [] });
    expect(prompt).toMatch(/A small 7-year-old girl with [^.]+, wearing a yellow t-shirt, blue jeans and white sneakers, sits by the window\./);
    expect(prompt).not.toMatch(/\bthe child is\b|\bthe child sits\b|main character/i);
    expect(prompt).toContain("Framed from the knees up or whole.");
  });

  it("a lone child with a pet in the same action keeps both", async () => {
    const prompt = await draw({ action: "The child and [1] run", cast: [rabbit] });
    expect(prompt).toContain("The child is a small 7-year-old girl");
    expect(prompt).toContain("The child and the brown rabbit run.");
  });

  it("an animal is named once, not as \"a brown the brown rabbit\"", async () => {
    for (const before of ["a brown", "a little brown", "the", "a little"]) {
      const prompt = await draw({ action: `The child digs while ${before} [1] hops nearby`, cast: [rabbit] });
      expect(prompt).toContain("digs while the brown rabbit hops nearby.");
    }
  });

  it("the words around a name stay", async () => {
    const prompt = await draw({ action: "The child holds a bone for [1] and sits in [2]", cast: [rabbit, mum] });
    expect(prompt).toContain("holds a bone for the brown rabbit and sits in the woman in");
  });

  it("a grown-up of the family shares the child's ancestry without being called a child", async () => {
    const prompt = await draw({ action: "The child and [1] cook with [2]", cast: [mum, dad] });
    for (const who of [/^The woman in/, /^The man in/]) {
      expect(about(prompt, who)).toMatch(/descent|features/);
      expect(about(prompt, who)).not.toMatch(/\bchild\b/);
    }
  });

  it("every garment of a grown-up has its own colour, so none changes from page to page", async () => {
    const prompt = await draw({ action: "The child and [1] cook with [2]", cast: [mum, dad] });
    expect(prompt).toContain("cardigan and long navy skirt");
    expect(prompt).toContain("sweater and brown trousers");
  });
});

describe("a page with no person, or with animals", () => {
  const rabbit = { who: "Pip", kind: "animal", species: "rabbit", colour: "brown", count: 1, on_page: "seeds" };

  it("draws nobody when the page has nobody", async () => {
    const prompt = await draw({ child_shown: false, action: "[1] nibbles a carrot in the grass", cast: [rabbit] });
    expect(prompt).toContain("There are no people in this picture.");
    expect(prompt).toContain("There is exactly one brown rabbit.");
    expect(prompt).not.toMatch(CHILD_SHEET);
    expect(prompt).not.toMatch(/main character|dressed|Pip/);
  });

  it("states how many animals are beside the child", async () => {
    const prompt = await draw({ action: "The child feeds [1]", cast: [{ ...rabbit, count: 2 }] });
    expect(prompt).toContain("There is exactly one person in this picture, shown only once, alone.");
    expect(prompt).toContain("There are exactly two brown rabbits.");
  });
});

describe("what the story says about how somebody looks", () => {
  const robot = { who: "Bolt", kind: "animal", species: "green robot", colour: "green", look: "one round blue eye", count: 1, on_page: "seeds" };

  it("a colour the species already names is said once", async () => {
    const prompt = await draw({ action: "The child and [1] wave", cast: [robot] });
    expect(prompt).not.toContain("green green");
    expect(prompt).toContain("The child and the green robot wave.");
  });

  it("the extra look is drawn, for an animal and for a person, with \"with\" said once", async () => {
    const prompt = await draw({ action: "The child, [1] and [2] wave", cast: [robot, { ...rose, look: "with round glasses" }] });
    expect(prompt).toContain("one green robot with one round blue eye");
    expect(prompt).toMatch(/wearing [^.]+ with round glasses/);
    expect(prompt).not.toContain("with with");
  });

  it("a name in the extra look never reaches the drawing model", async () => {
    const prompt = await draw({ action: "The child and [1] wave", cast: [{ ...robot, look: "a badge saying Quillon" }] });
    expect(prompt).not.toMatch(/Quillon|badge/i);
  });
});

describe("a busy page", () => {
  it("a writer that needs nine seconds still gets its scene drawn", async () => {
    const reply = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ action: "The child and [1] dig", cast: [rose] }) } }] });
    vi.stubGlobal("fetch", vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(new Response(reply, { status: 200 })), 9_000);
      init?.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(init.signal!.reason); });
    })));
    const built = await buildImagePrompt({ pageText: "Zuri and Rose dig a hole.", user: USER, sessionId: "slow", env });
    expect(built.sceneSource).toBe("ai");
    expect(built.positivePrompt).toContain("There are exactly two people");
  }, 45_000);
});
