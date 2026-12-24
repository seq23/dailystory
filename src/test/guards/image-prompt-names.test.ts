// R-KID-01 (risk brain): a child's name never goes to a model route that may train on it.
// The picture step sends each story page to Cloudflare Workers AI and to nobody else. The child's
// name is swapped for a stand-in first.
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildImagePrompt, SceneWriterFailure } from "../../../supabase/functions/_shared/imagePrompt.ts";

afterEach(() => vi.unstubAllGlobals());
const KEYS: Record<string, string> = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_WORKERS_AI_TOKEN: "t", OPENAI_API_KEY: "o" };
const env = (name: string) => KEYS[name];

describe("image prompt: the child's name never leaves for the scene writer", () => {
  it("the request carries a stand-in, not the name, in the page and the previous scene", async () => {
    const bodies: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: "The child runs after a small dog in a sunny park." } }] }), { status: 200 });
    }));
    const built = await buildImagePrompt({
      pageText: "Aiden Brooks ran to the park, and Aiden laughed as the dog chased the ball.",
      previousScene: "Aiden sits under a big oak tree.",
      user: { name: "Aiden Brooks", age: 7, avatar: { type: "boy" } },
      sessionId: "s1",
      env,
    });
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain("ran to the park");
    expect(bodies[0]).not.toMatch(/Aiden|Brooks/);
    expect(built.scene).toBe("the child runs after a small dog in a sunny park");
  });

  it("with no scene writer key nothing is asked and no picture request is built", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await expect(buildImagePrompt({
      pageText: "Mia climbed the tall hill and Mia waved at the red kite in the sky.",
      user: { name: "Mia", age: 6, avatar: { type: "girl" } },
      sessionId: "s2",
      env: (name) => (name === "OPENAI_API_KEY" ? "o" : undefined),
    })).rejects.toThrow(new SceneWriterFailure("no-scene-writer-key"));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("words refused twice: the scene is our own words and a setting", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "The child waves to Mia on the hill" } }] }), { status: 200 })));
    const built = await buildImagePrompt({
      pageText: "Mia climbed the tall hill and Mia waved at the red kite in the sky.",
      user: { name: "Mia", age: 6, avatar: { type: "girl" } },
      sessionId: "s2",
      env,
    });
    expect(built).toMatchObject({ scene: "the child climbing with a kite, setting: hill", sceneSource: "code", sceneFault: "scene-words-refused" });
    expect(built.positivePrompt).not.toMatch(/Mia|climbed|red kite|waved/);
  });
});

// Her words, 22 Dec 2026: "the whole point of t2r is the child sees themselves in thep ic and their
// first name is in the story!!!" Each description below is pinned whole: it is what the drawing
// model is told about the child on every page, and what the story writer is told in short.
const SEED = 1035351572;
const TONES: Array<[string, string]> = [
  ["pale", "coppery red hair and very pale porcelain skin with rosy cheeks"],
  ["light", "golden blonde hair and light peach skin"],
  ["medium", "chestnut brown hair and warm medium-brown tan skin"],
  ["olive", "dark brown hair and golden olive-tan skin, clearly darker than peach"],
];
const CUT: Record<string, string> = { boy: "short", girl: "long wavy" };
const DEEP: Record<string, string> = {
  boy: "short natural 4C coily afro with a neatly shaped hairline",
  girl: "neat cornrow braids in even rows gathered into a small ponytail",
};
const DEEP_SKIN =
  "rich deep mahogany-brown African skin with warm golden-red undertones, luminous and even, natural healthy sheen, full tonal range with soft readable shadows";
const SHEETS: Array<[string, string, string]> = ["boy", "girl"].flatMap((type): Array<[string, string, string]> => [
  ...TONES.map(([tone, looks]): [string, string, string] => [
    type,
    tone,
    `a small 6-year-old ${type} with ${CUT[type]} ${looks}, North American features`,
  ]),
  [type, "dark", `a small 6-year-old ${type} with ${DEEP[type]} and ${DEEP_SKIN}, African American Black child of West African descent`],
]);

describe("the finished picture request says who the child is and what they are doing", () => {
  it.each(SHEETS)("%s, %s skin: the whole description, the seed and the child in the scene", async (type, skinTone, sheet) => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "The child flies a red kite in the park" } }] }), { status: 200 })));
    const built = await buildImagePrompt({
      pageText: "Zephyrine flew the red kite in the park all afternoon.",
      user: { name: "Zephyrine", age: 6, avatar: { type, skinTone } },
      sessionId: "story-1",
      env,
    });
    expect(built.positivePrompt.startsWith(
      `A wordless children's picture-book illustration. There is exactly one person in this picture, shown only once, alone. ${sheet[0].toUpperCase()}${sheet.slice(1)}, wearing a blue t-shirt, blue jeans and white sneakers, flies a red kite in the park. `,
    )).toBe(true);
    expect(built.positivePrompt).toContain("Framed from the knees up or whole.");
    expect(built.positivePrompt).toContain("Everyone is dressed modestly.");
    expect(built.positivePrompt).not.toContain("Zephyrine");
    expect(built.seed).toBe(SEED);
  });
});
