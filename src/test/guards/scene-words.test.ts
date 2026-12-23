// Guard: the words that may describe a scene to the picture maker (R-KID-01). A first name
// that is also a word stays off unless a picture needs it; KEPT are those that are needed.
import { describe, expect, it } from "vitest";
import { fixedScene } from "../../../supabase/functions/_shared/imagePrompt.ts";
import { SCENE_WORDS, refusedPositions } from "../../../supabase/functions/_shared/sceneWords.ts";

/** Colours, seasons, places and animals that some people are also called. */
const KEPT = "an autumn summer winter spring sky river forest sunny star hill lake rock sand red green brown black white gray grey king queen prince princess lion tiger bear fox wolf".split(" ");
const KEPT_OUT = "rose mark hope will may june april grace faith joy dawn brook daisy lily holly ivy willow violet ruby pearl jade amber robin jay wren max sam leo bill frank art angel chip rod penny pepper ginger basil sage clay reed olive bo li na jo al ed".split(" ");

describe("the scene word list", () => {
  it("leaves off words that are mostly heard as names", () => {
    expect(KEPT_OUT.filter((w) => SCENE_WORDS.has(w))).toEqual([]);
  });

  it("keeps the ones a picture needs", () => {
    expect(KEPT.filter((w) => !SCENE_WORDS.has(w))).toEqual([]);
  });

  it("is all lower case, so a name is never sent with its capital", () => {
    expect([...SCENE_WORDS].filter((w) => w !== w.toLowerCase())).toEqual([]);
  });

  it("refuses a word that is not listed, by its position", () => {
    expect(refusedPositions("the child and zephyrine's kite")).toEqual([4]);
    expect(refusedPositions("the child and a friend's kite")).toEqual([]);
  });

  it("passes our own fixed scene for every kind of setting", () => {
    for (const place of ["forest", "park", "kitchen", "beach", "school", "space", "farm", "nowhere"]) {
      const scene = fixedScene(`They went to the ${place}.`);
      expect(scene.startsWith("the child playing happily")).toBe(true);
      expect(refusedPositions(scene.replace("setting:", "setting"))).toEqual([]);
    }
  });
});
