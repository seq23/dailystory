// Guard: the words that may describe a scene to the picture maker (R-KID-01). First names are
// off the list; a word that is also a name stays only where it is an everyday thing.
import { describe, expect, it } from "vitest";
import { fixedScene } from "../../../supabase/functions/_shared/imagePrompt.ts";
import { SCENE_WORDS, refusedPositions } from "../../../supabase/functions/_shared/sceneWords.ts";

const words = (text: string) => text.split(" ");
/** Common first names that are not everyday words. */
const NAMES = words(
  "olivia emma charlotte amelia sophia mia isabella ava evelyn luna harper camila sofia scarlett elizabeth eleanor emily chloe mila ella nora zoe aria maya hannah layla madison zoey penelope lillian addison abigail anna " +
    "liam noah oliver t j li bo james elijah mateo theodore henry lucas william benjamin levi sebastian daniel michael alexander owen asher samuel ethan leo jackson ezra john david joseph luke dylan gabriel julian wyatt matthew " +
    "amara aaliyah imani nia zuri jayden malik xavier andre tyrone priya aarav diego mateo santiago valentina ximena kai mei yuki omar fatima aisha molly lucy sally max sam ben nick mike tom harry josh john peter jimmy rick dick fanny jade maria billie jo al ed li bo na",
);
/** Everyday things a picture needs, some of which people are also called. */
const KEPT = words(
  "a an the child autumn summer winter spring sky river forest sunny star hill lake rock sand rose lily daisy robin brook willow red green brown black white gray grey king queen prince princess lion tiger bear fox wolf " +
    "daytime treehouse soccer playground sandbox teddy grandma mommy swings nightlight tiptoes popsicle dropping hitting wrapping tomatoes potatoes scarves",
);
const ADULT = words("beer wine vodka tequila cigarette drunk gun rifle pistol bomb corpse murder kill naked nude sex sexy stripper hell damn retard retarded chink gypsy gypsies");
/** Mostly heard as names, and not something a picture needs. */
const KEPT_OUT = words(
  "mark hope will may june april grace faith joy dawn holly ivy violet ruby pearl jade amber jay wren max sam leo bill frank art angel chip penny ginger basil sage reed olive bo li na jo al ed billy bob carol heather eve",
);

describe("the scene word list", () => {
  it("has the tens of thousands of everyday words a story needs", () => {
    expect(SCENE_WORDS.size).toBeGreaterThan(40_000);
    expect(KEPT.filter((w) => !SCENE_WORDS.has(w))).toEqual([]);
  });

  it("leaves off words that are mostly heard as names", () => {
    expect(KEPT_OUT.filter((w) => SCENE_WORDS.has(w))).toEqual([]);
  });

  it("leaves off first names", () => {
    expect(NAMES.filter((w) => SCENE_WORDS.has(w))).toEqual([]);
  });

  it("leaves off adult words", () => {
    expect(ADULT.filter((w) => SCENE_WORDS.has(w))).toEqual([]);
  });

  it("is all lower-case letters, so a name is never sent with its capital", () => {
    expect([...SCENE_WORDS].filter((w) => !/^[a-z]+$/.test(w))).toEqual([]);
  });

  it("refuses a word that is not listed, by its position", () => {
    expect(refusedPositions("the child and zephyrine's kite")).toEqual([4]);
    expect(refusedPositions("the child and a friend's kite")).toEqual([]);
  });
});

describe("the fixed scene, used only when the writer's sentence cannot be", () => {
  it("is made of what the page does, holds and where it is", () => {
    expect(fixedScene("Mina ran to the park with her dog and a red kite.")).toBe(
      "the child running with a dog and a kite, setting: park",
    );
    expect(fixedScene("They fed the ducks and ate an apple by the pond.")).toBe(
      "the child eating with ducks and an apple, setting: pond",
    );
    expect(fixedScene("Nothing to draw here.")).toBe("the child drawing");
    expect(fixedScene("Once upon a time.")).toBe("the child");
  });

  it("never draws a sad, sick or scared page as a happy one", () => {
    for (const page of [
      "Mina cried because her puppy was lost.",
      "He felt sick and stayed in bed with a fever.",
      "She was scared of the dark cave.",
    ]) {
      expect(fixedScene(page)).not.toMatch(/happ|smil|laugh|play/);
    }
    expect(fixedScene("Mina cried because her puppy was lost.")).toBe("the child crying with a puppy");
  });

  it("only ever holds listed words", () => {
    const every =
      "runs jumps walks reads sleeps eats swims climbs digs draws paints builds plants rides dances sings hugs hides waves throws catches kicks bakes cooks washes cries rests holds carries sits looks " +
      "dog puppies cat kittens rabbit bunnies bear foxes frog ducks bird owls fish turtles horse ponies cow pigs sheep lambs goat hens chicken mice squirrel deer lion tigers elephant monkeys giraffe zebras penguin whales dolphin butterflies bee snails ladybug hedgehogs dinosaur dragons unicorn crabs seal " +
      "ball balloons kite books blanket beds box bags basket buckets cake cupcakes cookie apples flower leaves stick rocks shell bikes scooter wagons sled boats drum crayons lamp flashlights lantern umbrellas hat boots coat scarves mittens socks shoes cup bowls spoon pillows teddy dolls robot blocks puzzle ladders map keys letter seeds pumpkin snowmen sandcastle swings slide windows door tables chair " +
      "forest park kitchen beach school space farm indoors underwater";
    for (const word of every.split(" ")) {
      const scene = fixedScene(`Then ${word}.`);
      expect(scene, word).not.toBe("the child");
      expect(refusedPositions(scene.replace("setting:", "setting")), word).toEqual([]);
    }
  });
});
