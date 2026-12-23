import { clampAge } from "./grades.ts";
import { deidentify, genderOf, wordRe } from "./deidentify.ts";
import { refusedPositions } from "./sceneWords.ts";
import { chatCompletionWithFallback } from "./storyTextProvider.ts";
// Her words, 22 Dec 2026. Every change here, a safety fix included, keeps both halves true:
// "the whole point of t2r is the child sees themselves in thep ic and their first name is in the story!!!"
// So: the character sheet, seed and family background come from our own settings and are never
// filtered; every picture has the child in it; only the one-sentence scene is checked. When the
// scene writer gives no usable answer there is no picture (the client shows its own drawing).
/**
 * imagePrompt.ts — THE single source of truth for story-image prompts.
 *
 * Replaces: CharacterConsistencyService.ts, CharacterConsistencyServiceInline.js,
 * ai-visual-scene-creator, runware-template-ab, runware-template-cd and the
 * TIER_1/DIRECT/T25A-D cascade.
 *
 * Three deterministic parts + one tiny AI part:
 *   1. SCENE     — AI-distilled one-liner describing what the page looks like.
 *   2. CHARACTER — deterministic, built from the reader's saved settings.
 *   3. BACKDROP  — cultural flavour derived from native_language.
 *   4. SEED      — deterministic, keeps the hero consistent page to page.
 *
 * IMPORTANT: story text is ALWAYS English. `nativeLanguage` is a *cultural
 * background* signal (a French reader may get a Parisian street), never a
 * translation instruction.
 */

export interface ImageUserInfo {
  name?: string;
  age?: number;
  grade?: string;
  gradeLevel?: string;
  nativeLanguage?: string;
  avatar?: { type?: string; skinTone?: string };
  favoriteColor?: string;
  favoriteAnimal?: string;
}

export interface BuiltPrompt {
  positivePrompt: string;
  negativePrompt: string;
  seed: number;
  scene: string;
  /** 'code' = the fixed scene, and sceneFault says why the writer's was not used. */
  sceneSource: 'ai' | 'code';
  sceneFault?: SceneFault;
}

// ---------------------------------------------------------------------------
// 1. CULTURE — from the reader's native language. Presentation + backdrop only.
// ---------------------------------------------------------------------------

interface Culture {
  appearance: string;
  /** Full location, used only when the page states no setting at all. */
  backdrop: string;
  /** Non-conflicting cultural styling, safe to add to ANY scene. */
  flavor: string;
}

const CULTURES: Record<string, Culture> = {
  en: {
    appearance: 'North American features',
    backdrop: 'a friendly North American neighbourhood',
    flavor:
      'North American everyday details',
  },
  'en-african-american': {
    appearance:
      'African American features with richly melanated skin and natural textured hair',
    backdrop: 'a warm American neighbourhood',
    flavor:
      'warm American community details',
  },
  es: {
    appearance: 'Latin American / Hispanic features',
    backdrop: 'a sunlit plaza with colourful tiled buildings',
    flavor:
      'Latin American cultural details, colourful tilework and textiles',
  },
  fr: {
    appearance: 'French European features',
    backdrop: 'a Parisian street with wrought-iron balconies and a distant Eiffel Tower',
    flavor:
      'French cultural details, café signage and wrought-iron trim',
  },
  'fr-francophone-african': {
    appearance:
      'West African features with deep melanated skin and natural textured hair',
    backdrop: 'a vibrant Francophone West African street market',
    flavor:
      'West African cultural details, bright wax-print fabrics',
  },
  pt: {
    appearance: 'Brazilian / Portuguese features',
    backdrop: 'a lush coastal Brazilian street with mosaic pavements',
    flavor:
      'Brazilian cultural details, tropical plants and mosaic patterns',
  },
  ar: {
    appearance: 'Middle Eastern / North African features',
    backdrop: 'a sunlit courtyard with arched doorways and geometric tilework',
    flavor:
      'Middle Eastern cultural details, arches and geometric tilework',
  },
  ur: {
    appearance: 'South Asian Pakistani features',
    backdrop: 'a lively South Asian street with colourful awnings and Mughal-style arches',
    flavor:
      'South Asian Pakistani cultural details, embroidered fabrics and truck-art patterns',
  },
  hi: {
    appearance: 'South Asian Indian features',
    backdrop: 'a bright Indian courtyard with marigold garlands and carved stonework',
    flavor:
      'South Asian Indian cultural details, marigolds and carved woodwork',
  },
  zh: {
    appearance: 'East Asian Chinese features',
    backdrop: 'a peaceful garden with curved rooftops and red lanterns',
    flavor:
      'East Asian Chinese cultural details, red lanterns and curved rooflines',
  },
};

export function getCulture(nativeLanguage?: string): Culture {
  if (!nativeLanguage) return CULTURES.en;
  return CULTURES[nativeLanguage] ?? CULTURES[nativeLanguage.split('-')[0]] ?? CULTURES.en;
}

// ---------------------------------------------------------------------------
// 2. CHARACTER SHEET — deterministic, identical on every page of a session.
// ---------------------------------------------------------------------------

const SKIN_TONES: Record<string, string> = {
  pale: 'pale fair skin',
  light: 'light skin',
  medium: 'warm medium-tan skin',
  olive: 'olive skin',
  dark: 'deep brown skin',
};

// "deep brown skin" alone renders medium-tan: the model washes deep tones out.
// Non-Afro readers (Urdu, Hindi, Arabic, Chinese…) keep their own ancestry
// wording from CULTURES and only get the tone fixed here.
const DEEP_SKIN =
  'deep rich brown skin with warm golden undertones, luminous and even, ' +
  'full tonal range with soft readable shadows';

// Anti-washout only — no ethnicity terms, those belong to the Afro path.
const DEEP_NEGATIVE =
  'washed out skin, desaturated skin, ashy grey skin, grey cast, pale skin, ' +
  'light brown skin, skin lightening, whitewashed, overexposed face, ' +
  'blown-out highlights, flat muddy skin tone';

const AVATAR_TYPES: Record<string, string> = {
  boy: 'boy',
  girl: 'girl',
  'prefer-not-to-answer': 'child',
};

// ---------------------------------------------------------------------------
// 2a. ANCESTRY LOCKS (non-Afro)
//
// "Middle Eastern features" and "South Asian Indian features" are too vague:
// the model drifts to a generic tanned face. Naming the nationality, the hair
// texture and the wrong-ethnicity negatives keeps Arabic readers looking
// Emirati/Gulf Arab and Hindi readers looking Indian.
// ---------------------------------------------------------------------------

interface AncestryLock {
  appearance: string;
  hair: { boy: string; girl: string; neutral: string };
  negative: string;
}

const ANCESTRY_LOCKS: Record<string, AncestryLock> = {
  ar: {
    appearance:
      'Emirati Gulf Arab child, Khaleeji features with softly rounded cheeks, ' +
      'dark almond eyes and full dark eyebrows',
    hair: {
      boy: 'short neat glossy black hair',
      girl: 'long glossy black hair, softly wavy and neatly kept',
      neutral: 'neat glossy black hair',
    },
    negative:
      'East Asian features, African features, European features, blonde hair, red hair',
  },
  hi: {
    appearance:
      'Indian child from India, South Asian Indian features with warm brown eyes ' +
      'and thick dark eyebrows',
    hair: {
      boy: 'short neat glossy black hair with a side part',
      girl: 'long glossy black hair in two neat braids with ribbons',
      neutral: 'neat glossy black hair',
    },
    negative:
      'East Asian features, Arab features, African features, European features, ' +
      'blonde hair, red hair',
  },
  ur: {
    appearance:
      'Pakistani child from Pakistan, South Asian Pakistani features with warm ' +
      'brown eyes, thick dark eyebrows and softly rounded cheeks',
    hair: {
      boy: 'short neat glossy black hair with a side part',
      girl: 'long glossy black hair in a single neat braid with a ribbon',
      neutral: 'neat glossy black hair',
    },
    negative:
      'East Asian features, African features, European features, ' +
      'blonde hair, red hair',
  },
  zh: {
    appearance:
      'Chinese child from China, East Asian features with warm almond-shaped ' +
      'dark eyes and round soft cheeks',
    hair: {
      boy: 'short straight glossy black hair with a neat fringe',
      girl: 'straight glossy black hair in a neat bob or twin ponytails with a fringe',
      neutral: 'neat straight glossy black hair',
    },
    negative:
      'South Asian features, Arab features, African features, European features, ' +
      'blonde hair, red hair, curly hair',
  },
};

function ancestryLock(user: ImageUserInfo): AncestryLock | null {
  const base = (user.nativeLanguage ?? '').split('-')[0];
  return ANCESTRY_LOCKS[base] ?? null;
}

// ---------------------------------------------------------------------------
// 2b. AFRO-DESCENT RENDERING
//
// "deep brown skin" alone gives diffusion models no ancestry anchor, so they
// fall back to their strongest dark-skin prior (usually South Asian / Middle
// Eastern features with straight hair). For readers whose cultural background
// is English / Spanish / Portuguese / French AND whose chosen skin tone is
// `dark`, we name the ancestry, the undertone and the hairstyle explicitly.
//
// Other languages are deliberately untouched: an Urdu reader with `dark`
// should still get South Asian features.
// ---------------------------------------------------------------------------

const AFRO_DESCENT: Record<string, string> = {
  en: 'African American Black child of West African descent',
  es: 'Afro-Latina/Afro-Latino Black child of African descent',
  pt: 'Afro-Brazilian Black child of African descent',
  fr: 'Black child of West African / Afro-Caribbean descent',
};

// Named tone word + explicit warm undertone (kills the grey/ashy cast) +
// "full tonal range" (kills shadows blocking up into black voids).
const AFRO_SKIN =
  'rich deep mahogany-brown African skin with warm golden-red undertones, ' +
  'luminous and even, natural healthy sheen, full tonal range with soft readable shadows';

// "curly hair" reliably produces loose Caucasian curls; type-4 coils only
// appear when the STYLE IS NAMED. One fixed style per boy/neutral, and four
// options for girls picked deterministically per child (see pickAfroHair).
const AFRO_HAIR_GIRL = [
  'natural 4C afro-textured hair in two neat afro puff buns with soft baby hairs',
  'shoulder-length box braids with colourful beads at the ends, neat parted rows',
  'neat cornrow braids in even rows gathered into a small ponytail',
  'soft rounded natural 4C afro, glossy and well-shaped',
];
const AFRO_HAIR_BOY = 'short natural 4C coily afro with a neatly shaped hairline';
const AFRO_HAIR_NEUTRAL = 'soft rounded natural 4C afro-textured hair';

// Lighting recipe for deep skin: large soft key + generous fill + gentle rim.
// Appended to STYLE on this path only.
const AFRO_LIGHTING =
  'soft warm wrap-around key light with generous fill, gentle rim light for ' +
  'separation, warm colour temperature that flatters deep skin';

const AFRO_NEGATIVE =
  // anti-washout / anti-ashy
  'washed out skin, desaturated skin, ashy grey skin, grey cast, purple shadow cast, ' +
  'pale skin, light brown skin, skin lightening, whitewashed, overexposed face, ' +
  'blown-out highlights, flat muddy skin tone, ' +
  // anti-wrong-ethnicity / anti-wrong-hair
  'straight hair, silky hair, loose wavy hair, blonde hair, South Asian features, ' +
  'Indian features, Middle Eastern features, Arab features, tanned white person';

/**
 * Returns the Afro-descent appearance/skin/hair triple, or null when this
 * reader is not on that path. Deterministic for a given (user, session).
 */
function afroProfile(
  user: ImageUserInfo,
  sessionId: string,
): { appearance: string; skin: string; hair: string } | null {
  if (user.avatar?.skinTone !== 'dark') return null;

  const lang = user.nativeLanguage ?? 'en';
  // The two explicitly Afro culture codes always qualify, whatever the base.
  const explicit = lang === 'en-african-american' || lang === 'fr-francophone-african';
  const base = lang.split('-')[0];
  const appearance = explicit ? AFRO_DESCENT[base] ?? AFRO_DESCENT.en : AFRO_DESCENT[base];
  if (!appearance) return null;

  const type = user.avatar?.type;
  let hair = AFRO_HAIR_NEUTRAL;
  if (type === 'boy') {
    hair = AFRO_HAIR_BOY;
  } else if (type === 'girl') {
    // Fixed for the whole session (same seed input as the image seed), but
    // different children get different styles.
    hair = AFRO_HAIR_GIRL[seedFrom(sessionId, sanitizeName(user.name)) % AFRO_HAIR_GIRL.length];
  }

  return { appearance, skin: AFRO_SKIN, hair };
}

function sanitizeName(name?: string): string {
  const raw = (name ?? '').trim();
  // Never let an email local-part or an id leak into the prompt.
  if (!raw || raw.includes('@') || /\d{3}/.test(raw)) return 'the child';
  return raw.split(/\s+/)[0].slice(0, 24);
}

export function buildCharacterSheet(user: ImageUserInfo, sessionId = ''): string {
  const culture = getCulture(user.nativeLanguage);
  const afro = afroProfile(user, sessionId);
  const lock = afro ? null : ancestryLock(user);
  const kind = AVATAR_TYPES[user.avatar?.type ?? ''] ?? 'child';
  const isDark = user.avatar?.skinTone === 'dark';
  const skin = isDark
    ? DEEP_SKIN
    : SKIN_TONES[user.avatar?.skinTone ?? ''] ?? 'warm medium-tan skin';
  const age = user.age ? clampAge(user.age, 7) : 7; // 3–15, from ./grades.ts

  const parts = [
    // Explicit child cues: without them the model happily paints a young adult.
    // For deep tones the tone word has to appear in the FIRST clause too — put
    // it only in the skin slot and the model washes it back to medium-tan.
    `a cheerful ${!afro && isDark ? 'dark-skinned ' : ''}young ${kind}, ` +
      `exactly ${age} years old, unmistakably a small child`,
    'child body proportions with a large head and short limbs',
    'round soft childlike face, no makeup, no jewellery',
    afro ? afro.appearance : lock ? lock.appearance : culture.appearance,
    afro ? afro.skin : skin,
    'expressive friendly eyes',
    afro
      ? afro.hair
      : lock
        ? lock.hair[
            user.avatar?.type === 'boy'
              ? 'boy'
              : user.avatar?.type === 'girl'
                ? 'girl'
                : 'neutral'
          ]
        : 'neat age-appropriate hair',
  ];

  // Only a colour from our picker: a typed one could be any word, a name included.
  const colour = String(user.favoriteColor ?? '').trim().toLowerCase();
  if (SHIRT_COLOURS.includes(colour)) parts.push(`wearing a ${colour} shirt`);

  return parts.join(', ');
}

// ---------------------------------------------------------------------------
// 3. SCENE — Workers AI writes it, checked word by word; a fixed scene when its words are refused.
// No usable answer from Workers AI = no picture. No other company is ever asked.
// ---------------------------------------------------------------------------

/** Both asks together get this long, so a slow writer cannot hold up the page. */
const SCENE_BUDGET_MS = 14_000;

/** The keys of src/components/ui/color-picker.tsx, and white. */
const SHIRT_COLOURS = [
  'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'gray', 'grey',
  'turquoise', 'black', 'white',
];

export type SceneFault =
  | 'no-scene-writer-key'
  | 'page-too-short'
  | 'scene-writer-down'
  | 'scene-writer-bad-reply'
  | 'scene-words-refused'
  | 'names-in-scene';

type EnvLike = (name: string) => string | undefined;

/** The writer's secrets: the same two the story writer uses on Workers AI. */
export function sceneWriterConfigured(env: EnvLike): boolean {
  return !!env('CLOUDFLARE_ACCOUNT_ID') && !!env('CLOUDFLARE_WORKERS_AI_TOKEN');
}

/** The scene writer gave no answer we can use, so there is no picture. Its message is a fixed code. */
export class SceneWriterFailure extends Error {}

/** Why an answer cannot be used, or null. Never quotes the answer: it can hold a name. */
function sceneProblem(content: string, finishReason: string | null): string | null {
  // Cut off by the token budget: debris, not a scene ("ually happening for an").
  if (finishReason === 'length') return 'cut off';
  const scene = tidyScene(content);
  return scene.includes('\n') || !isUsableScene(scene) ? 'not a scene' : null;
}
const tidyScene = (content: string) => content.replace(/^["'*\s]+|["'*\s.]+$/g, '');

/**
 * Turns one story page into one visual sentence about "the child". Cloudflare Workers AI is the
 * only route (`only`): it does not train on or keep the text, and when it fails nobody else is asked.
 */
export async function distillScene(
  pageText: string,
  previousScene: string | undefined,
  opts: { standIn?: string; again?: string; deadline?: number; env?: EnvLike } = {},
): Promise<{ scene: string } | { fault: SceneFault }> {
  if (!pageText || pageText.trim().length < 12) return { fault: 'page-too-short' };
  // deno-lint-ignore no-explicit-any
  const env: EnvLike = opts.env ?? ((n) => (globalThis as any).Deno?.env.get(n));
  if (!sceneWriterConfigured(env)) return { fault: 'no-scene-writer-key' };

  const { response, attempts } = await chatCompletionWithFallback(
    {
      messages: [
        {
          role: 'system',
          content:
            'You convert a page of a children\'s story into ONE short English sentence describing only what is VISUALLY happening, for an illustrator. ' +
            'Rules: concrete nouns, actions, objects and place only. Leave out the time of day unless it is night. ' +
            'The main character of the page' + (opts.standIn ? ` (called ${opts.standIn} there)` : '') +
            ' is always in the sentence: call them "the child", put them first and say what they are doing. ' +
            'Describe every other person and animal only by role and look ("a friend", "an older brother", "a small brown bear"), ' +
            'never by name or nickname, even when the page names them. ' +
            'Use only plain everyday words and write numbers as words. ' +
            'Never describe the main character\'s face, age, skin, hair or clothing. ' +
            'No dialogue, no thoughts, no emotions, no adjectives about feelings. ' +
            'Under 30 words. Reply with the sentence and nothing else.' +
            (opts.again ?? ''),
        },
        {
          role: 'user',
          content:
            (previousScene ? `Previous illustration: ${previousScene}\n\n` : '') +
            `Page text:\n${pageText.slice(0, 1200)}`,
        },
      ],
      max_tokens: 800,
    },
    { only: 'workers-ai', env, deadline: opts.deadline ?? Date.now() + SCENE_BUDGET_MS, accept: sceneProblem },
  );
  if (!response.ok) {
    const answered = attempts.some((a) => a.error?.startsWith('rejected:'));
    return { fault: answered ? 'scene-writer-bad-reply' : 'scene-writer-down' };
  }
  const data = await response.json();
  return { scene: tidyScene(String(data?.choices?.[0]?.message?.content ?? '')).slice(0, 300) };
}

/** Guards against truncated / meta / non-descriptive distiller output. */
export function isUsableScene(scene: string): boolean {
  const trimmed = (scene ?? '').trim();
  if (trimmed.length < 12) return false;
  if (trimmed.split(/\s+/).length < 4) return false;
  // Model talking about the task instead of describing the page.
  if (/\b(illustrator|page text|previous illustration|sentence|as an ai)\b/i.test(trimmed)) {
    return false;
  }
  // Truncated mid-word debris usually starts as a word fragment.
  if (/^[a-z]{1,6}\b/.test(trimmed) && !/^(a|an|the|two|three|inside|under|near|on|at|in)\b/i.test(trimmed)) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// 4. SEED — same hero look across every page of a session.
// ---------------------------------------------------------------------------

export function seedFrom(sessionId: string, characterName: string): number {
  const input = `${sessionId}::${characterName}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 2147483647;
}

// ---------------------------------------------------------------------------
// 5. ASSEMBLY
// ---------------------------------------------------------------------------

const STYLE =
  'warm hand-painted children\'s picture-book illustration, soft rounded shapes, ' +
  'gentle natural lighting, rich saturated colours, clean composition, ' +
  'wholesome and age-appropriate, single full-bleed illustration filling the whole frame';

const NEGATIVE =
  'text, letters, words, captions, watermark, signature, speech bubbles, ' +
  'blurry, low quality, deformed, extra limbs, extra fingers, distorted face, ' +
  'multiple heads, scary, horror, violence, blood, weapons, gore, ' +
  'adult content, nudity, suggestive, photorealistic, 3d render, collage, grid, ' +
  'picture frame, border, matte, vignette, inset panel, ' +
  // The model drifts to young adults unless this is spelled out.
  'adult, grown woman, grown man, teenager, mature face, makeup, lipstick, ' +
  'earrings, jewellery, high heels, cleavage, disembodied hand, extreme close-up';

export function assemblePrompt(opts: {
  scene: string;
  user: ImageUserInfo;
  sessionId: string;
}): { positivePrompt: string; negativePrompt: string; seed: number } {
  const { scene, user, sessionId } = opts;
  const culture = getCulture(user.nativeLanguage);
  const characterSheet = buildCharacterSheet(user, sessionId);
  const afro = afroProfile(user, sessionId);
  const lock = afro ? null : ancestryLock(user);
  const name = sanitizeName(user.name);
  // Any deep tone gets the warm fill-light recipe and the anti-washout
  // negatives; only the Afro path additionally gets ancestry/hair wording.
  const isDark = user.avatar?.skinTone === 'dark';

  // The page's own setting always wins; culture only fills an unstated backdrop.
  // A stated setting is never overridden — we only add non-conflicting
  // cultural styling. A setting-less scene gets the full cultural backdrop.
  const backdropHint = sceneHasSetting(scene)
    ? `, ${culture.flavor}`
    : `, set in ${culture.backdrop}`;

  const positivePrompt = [
    `${characterSheet}.`,
    `Scene: ${scene.replace(/[.\s]+$/, '')}${backdropHint}.`,
    // Keep the child whole and in context — stops close-ups of stray hands.
    'The child is the main character of the scene.',
    'The child is fully visible in the scene, head to at least the waist.',
    isDark ? `${STYLE}, ${AFRO_LIGHTING}` : STYLE,
  ].join(' ');

  return {
    positivePrompt,
    negativePrompt: afro
      ? `${NEGATIVE}, ${AFRO_NEGATIVE}`
      : [NEGATIVE, isDark ? DEEP_NEGATIVE : '', lock ? lock.negative : '']
          .filter(Boolean)
          .join(', '),
    seed: seedFrom(sessionId, name),
  };
}

/** Cheap check: does the distilled scene already state where we are? */
const SETTING_WORDS = [
  'forest', 'wood', 'tree', 'garden', 'park', 'house', 'home', 'kitchen', 'bedroom',
  'room', 'school', 'classroom', 'playground', 'beach', 'ocean', 'sea', 'lake',
  'river', 'mountain', 'hill', 'field', 'farm', 'city', 'town', 'village', 'castle',
  'library', 'store', 'shop', 'market', 'cafe', 'zoo', 'museum', 'space', 'ship',
  'cave', 'desert', 'island', 'bridge', 'street', 'road', 'train', 'boat', 'sky',
  'barn', 'attic', 'basement', 'yard', 'pond', 'meadow', 'jungle', 'snow', 'moon',
  'hall', 'hallway', 'corridor', 'doorway', 'porch', 'stairs', 'staircase', 'tent',
  'cabin', 'bus', 'car', 'plane', 'bathroom', 'hospital', 'stadium', 'rooftop',
  'tunnel', 'harbour', 'harbor', 'dock', 'alley', 'courtyard', 'stage', 'circus',
  'indoors', 'outdoors', 'inside', 'outside', 'underwater', 'planet', 'spaceship',
];

export function sceneHasSetting(scene: string): boolean {
  const lower = scene.toLowerCase();
  // Whole-word match: "street" must not count as "tree", "season" as "sea".
  return SETTING_WORDS.some((w) => new RegExp(`\\b${w}s?\\b`).test(lower));
}

/**
 * What a page can hold that a picture can show: what is done, an animal, a thing. Read only when
 * the model's own sentence cannot be used; "form/form" means the same picture.
 */
const ACTIONS: Record<string, string> = {
  running: 'run/runs/ran/running', jumping: 'jump/jumps/jumped/jumping', walking: 'walk/walks/walked/walking',
  reading: 'reads/reading', sleeping: 'sleep/sleeps/slept/sleeping/asleep', eating: 'eat/eats/ate/eating',
  swimming: 'swim/swims/swam/swimming', climbing: 'climb/climbs/climbed/climbing', digging: 'dig/digs/dug/digging',
  drawing: 'draw/draws/drew/drawing', painting: 'paints/painted/painting', building: 'build/builds/built/building',
  planting: 'plant/plants/planted/planting', riding: 'ride/rides/rode/riding', dancing: 'dance/dances/danced/dancing',
  singing: 'sing/sings/sang/singing', hugging: 'hug/hugs/hugged/hugging', hiding: 'hide/hides/hid/hiding',
  waving: 'waves/waved/waving', throwing: 'throw/throws/threw/throwing', catching: 'catch/catches/caught/catching',
  kicking: 'kick/kicks/kicked/kicking', baking: 'bake/bakes/baked/baking', cooking: 'cook/cooks/cooked/cooking',
  washing: 'wash/washes/washed/washing', crying: 'cry/cries/cried/crying', resting: 'rest/rests/rested/resting',
  holding: 'hold/holds/held/holding', carrying: 'carry/carries/carried/carrying', sitting: 'sit/sits/sat/sitting',
  looking: 'look/looks/looked/looking',
};
const ANIMALS = (
  'dog/dogs puppy/puppies cat/cats kitten/kittens rabbit/rabbits bunny/bunnies bear/bears fox/foxes frog/frogs ' +
  'duck/ducks bird/birds owl/owls fish turtle/turtles horse/horses pony/ponies cow/cows pig/pigs sheep lamb/lambs ' +
  'goat/goats hen/hens chicken/chickens mouse/mice squirrel/squirrels deer lion/lions tiger/tigers ' +
  'elephant/elephants monkey/monkeys giraffe/giraffes zebra/zebras penguin/penguins whale/whales ' +
  'dolphin/dolphins butterfly/butterflies bee/bees snail/snails ladybug/ladybugs hedgehog/hedgehogs ' +
  'dinosaur/dinosaurs dragon/dragons unicorn/unicorns crab/crabs seal/seals'
).split(' ');
const THINGS = (
  'ball/balls balloon/balloons kite/kites book/books blanket/blankets bed/beds box/boxes bag/bags basket/baskets ' +
  'bucket/buckets cake/cakes cupcake/cupcakes cookie/cookies apple/apples flower/flowers leaf/leaves ' +
  'stick/sticks rock/rocks shell/shells bike/bikes scooter/scooters wagon/wagons sled/sleds boat/boats ' +
  'drum/drums crayon/crayons lamp/lamps flashlight/flashlights lantern/lanterns umbrella/umbrellas hat/hats ' +
  'boots coat/coats scarf/scarves mittens socks shoes cup/cups bowl/bowls spoon/spoons pillow/pillows ' +
  'teddy/teddies doll/dolls robot/robots block/blocks puzzle/puzzles ladder/ladders map/maps key/keys ' +
  'letter/letters seed/seeds pumpkin/pumpkins snowman/snowmen sandcastle/sandcastles swing/swings ' +
  'slide/slides window/windows door/doors table/tables chair/chairs'
).split(' ');

/** The form the page uses, of whichever entry it names first. */
function firstOnPage(lower: string, entries: string[]): { entry: number; word: string } | undefined {
  let found: { entry: number; word: string; at: number } | undefined;
  entries.forEach((forms, entry) => {
    const match = new RegExp(`\\b(?:${forms.split('/').join('|')})\\b`).exec(lower);
    if (match && (!found || match.index < found.at)) found = { entry, word: match[0], at: match.index };
  });
  return found;
}

/**
 * Our own scene for a page the writer could not describe: the child with what the page names.
 * It says nothing about how anyone feels, so a sad or sick page is never drawn as a happy one.
 */
export function fixedScene(pageText: string): string {
  const lower = pageText.toLowerCase();
  const action = firstOnPage(lower, Object.values(ACTIONS));
  const nouns = [ANIMALS, THINGS].flatMap((entries) => {
    const found = firstOnPage(lower, entries);
    if (!found) return [];
    const single = found.word === entries[found.entry].split('/')[0] && !found.word.endsWith('s');
    return [single ? `${/^[aeiou]/.test(found.word) ? 'an' : 'a'} ${found.word}` : found.word];
  });
  const place = SETTING_WORDS.find((w) => new RegExp(`\\b${w}s?\\b`).test(lower));
  return (
    'the child' +
    (action ? ` ${Object.keys(ACTIONS)[action.entry]}` : '') +
    (nouns.length ? ` with ${nouns.join(' and ')}` : '') +
    (place ? `, setting: ${place}` : '')
  );
}

/**
 * One-call convenience wrapper used by the edge function. Throws SceneWriterFailure when Workers AI
 * gives no usable answer; a page too short to describe, or words refused twice, get our own scene.
 */
export async function buildImagePrompt(opts: {
  pageText: string;
  previousScene?: string;
  user: ImageUserInfo;
  sessionId: string;
  env?: EnvLike;
}): Promise<BuiltPrompt> {
  // R-KID-01: the reader's name is swapped for a stand-in before the scene writer sees the page.
  // Only what is sent out changes; the story the child reads keeps their name.
  const { texts: [pageText, previousScene], pairs } = deidentify(
    [opts.pageText, opts.previousScene ?? ''],
    [{ name: opts.user.name ?? '', gender: genderOf(opts.user.avatar?.type) }],
  );

  let scene = '';
  let fault: SceneFault | undefined;
  let again: string | undefined;
  const deadline = Date.now() + SCENE_BUDGET_MS;
  for (let ask = 0; ask < 2 && !scene; ask++) {
    const written = await distillScene(
      pageText,
      opts.previousScene === undefined ? undefined : previousScene,
      { standIn: pairs[0]?.[0], again, deadline, env: opts.env },
    );
    if ('fault' in written) {
      if (written.fault !== 'page-too-short') throw new SceneWriterFailure(written.fault);
      fault = written.fault;
      break;
    }
    // The stand-in is the child. Only words on our list leave (./sceneWords.ts), so no name can.
    const said = pairs
      .reduce((text, [standIn]) => text.replace(wordRe(standIn), 'the child'), written.scene)
      .normalize('NFC')
      .toLowerCase();
    const refused = refusedPositions(said);
    if (!refused.length && /\bthe child\b/.test(said)) {
      scene = said;
      fault = undefined;
    } else {
      fault = 'scene-words-refused';
      again = refused.length
        ? ` Your last sentence was not used: words number ${refused.join(', ')} were not plain everyday words.`
        : ' Your last sentence was not used: it did not say what "the child" is doing.';
    }
  }

  const sceneSource = scene ? 'ai' : 'code';
  if (!scene) scene = fixedScene(opts.pageText);
  const assembled = assemblePrompt({ scene, user: opts.user, sessionId: opts.sessionId });
  return { ...assembled, scene, sceneSource, sceneFault: fault };
}
