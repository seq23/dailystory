import { clampAge } from "./grades.ts";
import { deidentify, genderOf, wordRe } from "./deidentify.ts";
import { refusedPositions } from "./sceneWords.ts";
import { type CastMember, countWord, drawCast, parseCast, STATED } from "./storyCast.ts";
import { chatCompletionWithFallback } from "./storyTextProvider.ts";
// Her words, 22 Dec 2026. Every change here, a safety fix included, keeps both halves true:
// "the whole point of t2r is the child sees themselves in thep ic and their first name is in the story!!!"
// So: the character sheet, seed and family background come from our own settings and are never
// filtered; only the scene the writer wrote is checked. When the scene writer gives no usable
// answer there is no picture (the client shows its own drawing). The child is in every picture
// except a page the writer marks as showing no person at all (child_shown false, 24 Dec 2026).
/**
 * imagePrompt.ts — THE single source of truth for story-image prompts.
 *
 * Replaces: CharacterConsistencyService.ts, CharacterConsistencyServiceInline.js,
 * ai-visual-scene-creator, runware-template-ab, runware-template-cd and the
 * TIER_1/DIRECT/T25A-D cascade.
 *
 * Three deterministic parts + one tiny AI part:
 *   1. SCENE     — AI-directed fields: what the child does, where, with what and whom.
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
}

const CULTURES: Record<string, Culture> = {
  en: {
    appearance: 'North American features',
    backdrop: 'a friendly North American neighbourhood',
  },
  'en-african-american': {
    appearance:
      'African American features with richly melanated skin and natural textured hair',
    backdrop: 'a warm American neighbourhood',
  },
  es: {
    appearance: 'Latin American / Hispanic features',
    backdrop: 'a sunlit plaza with colourful tiled buildings',
  },
  fr: {
    appearance: 'French European features',
    backdrop: 'a Parisian street with wrought-iron balconies and a distant Eiffel Tower',
  },
  'fr-francophone-african': {
    appearance:
      'West African features with deep melanated skin and natural textured hair',
    backdrop: 'a vibrant Francophone West African street market',
  },
  pt: {
    appearance: 'Brazilian / Portuguese features',
    backdrop: 'a lush coastal Brazilian street with mosaic pavements',
  },
  ar: {
    appearance: 'Middle Eastern / North African features',
    backdrop: 'a sunlit courtyard with arched doorways and geometric tilework',
  },
  ur: {
    appearance: 'South Asian Pakistani features',
    backdrop: 'a lively South Asian street with colourful awnings and Mughal-style arches',
  },
  hi: {
    appearance: 'South Asian Indian features',
    backdrop: 'a bright Indian courtyard with marigold garlands and carved stonework',
  },
  zh: {
    appearance: 'East Asian Chinese features',
    backdrop: 'a peaceful garden with curved rooftops and red lanterns',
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
  pale: 'very pale porcelain skin with rosy cheeks',
  light: 'light peach skin',
  medium: 'warm medium-brown tan skin',
  olive: 'golden olive-tan skin, clearly darker than peach',
  dark: 'deep rich dark-brown skin with warm golden undertones',
};

const AVATAR_TYPES: Record<string, string> = {
  boy: 'boy',
  girl: 'girl',
  'prefer-not-to-answer': 'child',
};

// ---------------------------------------------------------------------------
// 2a. ANCESTRY LOCKS (non-Afro)
//
// "Middle Eastern features" and "South Asian Indian features" are too vague:
// the model drifts to a generic tanned face. Naming the nationality and the hair
// texture keeps Arabic readers looking Emirati/Gulf Arab and Hindi readers
// looking Indian.
// ---------------------------------------------------------------------------

interface AncestryLock {
  appearance: string;
  hair: { boy: string; girl: string; neutral: string };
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
const DEEP_LIGHTING =
  'soft warm wrap-around key light with generous fill, gentle rim light for ' +
  'separation, warm colour temperature that flatters deep skin';

function afroProfile(
  user: ImageUserInfo,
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
    // Fixed for this child across stories, but different children get different styles.
    hair = AFRO_HAIR_GIRL[seedFrom('look', sanitizeName(user.name)) % AFRO_HAIR_GIRL.length];
  }

  return { appearance, skin: AFRO_SKIN, hair };
}

function sanitizeName(name?: string): string {
  const raw = (name ?? '').trim();
  // Never let an email local-part or an id leak into the prompt.
  if (!raw || raw.includes('@') || /\d{3}/.test(raw)) return 'the child';
  return raw.split(/\s+/)[0].slice(0, 24);
}

const HAIR_COLOURS: Record<string, string> = {
  pale: 'coppery red',
  light: 'golden blonde',
  medium: 'chestnut brown',
  olive: 'dark brown',
  dark: 'black textured',
};

const HAIR_CUT = { boy: 'short', girl: 'long wavy', neutral: 'shoulder-length' } as const;

/**
 * How this child looks: from their saved settings alone, never from the page or the session, so
 * the story writer (generate-adaptive-story) and every picture say the same thing.
 */
export interface ChildLook {
  /** 'boy', 'girl' or 'child'. */
  kind: string;
  age: number;
  ancestry: string;
  skin: string;
  hair: string;
  outfit: string;
}

export function childLook(user: ImageUserInfo): ChildLook {
  const type = user.avatar?.type;
  const sex = type === 'boy' ? 'boy' : type === 'girl' ? 'girl' : 'neutral';
  const tone = user.avatar?.skinTone ?? '';
  const afro = afroProfile(user);
  const lock = afro ? null : ancestryLock(user);
  const colour = String(user.favoriteColor ?? '').trim().toLowerCase();

  return {
    kind: AVATAR_TYPES[type ?? ''] ?? 'child',
    age: user.age ? clampAge(user.age, 7) : 7, // 3–15, from ./grades.ts
    ancestry: afro ? afro.appearance : lock ? lock.appearance : getCulture(user.nativeLanguage).appearance,
    skin: afro ? afro.skin : SKIN_TONES[tone] ?? SKIN_TONES.medium,
    hair: afro
      ? afro.hair
      : lock
        ? lock.hair[sex]
        : `${HAIR_CUT[sex]} ${HAIR_COLOURS[tone] ?? HAIR_COLOURS.medium} hair`,
    // Only a colour from our picker: a typed one could be any word, a name included.
    outfit: `a ${SHIRT_COLOURS.includes(colour) ? colour : 'blue'} t-shirt, blue jeans and white sneakers`,
  };
}

export function buildCharacterSheet(user: ImageUserInfo): string {
  const look = childLook(user);
  const small = look.age <= 8 ? 'small ' : '';
  const article = !small && look.age === 11 ? 'an' : 'a';
  return `${article} ${small}${look.age}-year-old ${look.kind} with ${look.hair} and ${look.skin}, ${look.ancestry}`;
}

// ---------------------------------------------------------------------------
// 3. SCENE — Workers AI directs each page as a few short fields, each checked word by word; a
// fixed scene when its words are refused. No usable answer from Workers AI = no picture. No other
// company is ever asked.
// ---------------------------------------------------------------------------

const FIELDS = ['action', 'place', 'objects', 'time', 'outfit'] as const;
/** What one page's picture shows. An empty string means the page says nothing about it. */
export type Scene = Record<(typeof FIELDS)[number], string> & {
  /** False only for a page with no person on it at all. */
  childShown: boolean;
  /** Everyone else the story has shown, in the order they first appear; see storyCast.ts. */
  cast: CastMember[];
};

const NO_SCENE: Scene = {
  action: '', place: '', objects: '', time: '', outfit: '', childShown: true, cast: [],
};

/** How much of the story before this page the scene writer is given: its opening and its latest. */
const STORY_OPENING = 1500;
const STORY_LATEST = 2500;

/**
 * All asks together get this long, and each try a slice of it. A page with several characters is a
 * longer answer and took 6 to 9 seconds when measured (24 Dec 2026), so a 7 second try dropped it.
 * The words are already on screen while this runs.
 */
const SCENE_BUDGET_MS = 32_000;
const SCENE_TRY_MS = 14_000;
const SCENE_TRIES = 3;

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

const tidyScene = (content: string) =>
  content.replace(/\s+/g, ' ').replace(/^["'* ]+|["'* .]+$/g, '');

/** The writer's JSON; a reply that is one plain sentence is the action. Null when neither. */
function parseScene(content: string): Scene | null {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start < 0) {
    const line = content.trim();
    return line.includes('\n') ? null : { ...NO_SCENE, action: tidyScene(line).slice(0, 300) };
  }
  try {
    const raw = JSON.parse(content.slice(start, end + 1)) as Record<string, unknown>;
    const said = Object.fromEntries(
      FIELDS.map((f) => {
        const value = raw[f];
        return [f, typeof value === 'string' ? tidyScene(value).slice(0, 220) : ''];
      }),
    ) as Record<(typeof FIELDS)[number], string>;
    return { ...said, childShown: raw.child_shown !== false, cast: parseCast(raw.cast) };
  } catch {
    return null;
  }
}

/** Why an answer cannot be used, or null. Never quotes the answer: it can hold a name. */
function sceneProblem(content: string, finishReason: string | null): string | null {
  // Cut off by the token budget: debris, not a scene ("ually happening for an").
  if (finishReason === 'length') return 'cut off';
  const scene = parseScene(content);
  return scene && isUsableScene(scene.action) ? null : 'not a scene';
}

/**
 * Turns one story page into what its picture shows. Cloudflare Workers AI is the only route
 * (`only`): it does not train on or keep the text, and when it fails nobody else is asked.
 */
export async function directScene(
  pageText: string,
  previousScene: string | undefined,
  opts: { standIn?: string; storySoFar?: string; again?: string; deadline?: number; env?: EnvLike } = {},
): Promise<{ scene: Scene } | { fault: SceneFault }> {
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
            'You are the art director of a children\'s picture book. You get the story so far, the previous picture and the current page. ' +
            'Draw the current page. Reply with ONLY a JSON object with these keys, in English:\n' +
            '"cast": every person and animal besides the main character that the story has shown up to this page, in the order they first appear. ' +
            'Each is {"who": the name the story gives them, else a role such as "mother" or "friend", ' +
            '"kind": "girl", "boy", "woman", "man", "old woman", "old man", "baby", "children" (a group) or "animal", ' +
            '"species": for an animal one word such as "rabbit", else "", "count": how many, ' +
            '"family": true only for the child\'s own family, ' +
            '"skin", "hair", "clothes": only what the story itself says about them, else "", ' +
            '"colour": for an animal the colour the story says, else "", ' +
            '"look": anything else the story says about how they look, as words that fit after "with", such as "glasses" or "one round blue eye", else "", ' +
            '"on_page": the exact words copied from the current page that name them or mean them, such as their name or "they"; ' +
            '"" when the current page does not, or only talks or thinks about someone who is not there}\n' +
            'Grandma, grandpa and anyone elderly are "old woman" or "old man". A robot, toy or creature that acts like a character is "animal", with its "species" such as "green robot".\n' +
            '"child_shown": false only when the current page is about animals, things, a place or the sky and no person is on it, not even as "he", "she", "they", "I" or "you"; otherwise true\n' +
            '"action": one sentence saying exactly what is happening on the current page, that can be seen. Write "the child" for the main character ' +
            'and call each of the others by exactly their "who". When child_shown is true it starts with "the child". ' +
            'If something is under, over, inside or behind something else, say which one is inside or underneath. ' +
            'Name each person once. If two do one thing with one object, say they hold one of it together. ' +
            'If someone travels in a vehicle or craft, say they sit inside it and are seen through its window\n' +
            '"place": where it happens, with two or three concrete things that are there\n' +
            '"objects": the important things on this page (never a person or an animal), including everything someone holds, carries or brings, ' +
            'with colours and how many, and where they are. Describe an unusual thing by its shape, such as "a squat brown clay pot with a lid"\n' +
            '"time": day, evening or night, and the weather\n' +
            '"outfit": "" unless the story says the child is wearing something else by this page, such as pajamas or a raincoat\n' +
            'Rules: the main character' + (opts.standIn ? ` (called ${opts.standIn} there)` : '') +
            ' is "the child" and is never listed in "cast". "He", "she" or "I" is usually the child. ' +
            'Only what can be seen: no speech, thoughts or feelings. ' +
            'If the previous picture had the same place, copy its words. ' +
            'Never write a name or nickname anywhere except in "who" and "action". ' +
            'Never describe the child\'s face, age, skin or hair. ' +
            'Use only plain everyday words and write numbers as words. ' +
            'Everything is gentle, safe and friendly: if the page has something scary, draw the calm part of it. ' +
            'Everyone wears ordinary modest clothes. Each value under 25 words.' +
            (opts.again ?? ''),
        },
        {
          role: 'user',
          content:
            (opts.storySoFar ? `Story so far:\n${storyContext(opts.storySoFar)}\n\n` : '') +
            (previousScene ? `Previous picture: ${previousScene.slice(0, 900)}\n\n` : '') +
            `Current page:\n${pageText.slice(0, 1200)}`,
        },
      ],
      max_tokens: 1200,
    },
    {
      only: 'workers-ai',
      env,
      deadline: opts.deadline ?? Date.now() + SCENE_BUDGET_MS,
      tries: SCENE_TRIES,
      tryTimeoutMs: SCENE_TRY_MS,
      accept: sceneProblem,
    },
  );
  if (!response.ok) {
    const answered = attempts.some((a) => a.error?.startsWith('rejected:'));
    return { fault: answered ? 'scene-writer-bad-reply' : 'scene-writer-down' };
  }
  const data = await response.json();
  const scene = parseScene(String(data?.choices?.[0]?.message?.content ?? ''));
  return scene ? { scene } : { fault: 'scene-writer-bad-reply' };
}

/**
 * Puts "the child" back for the stand-in, turns every cast member's `who` into their tag (so a
 * name that is also a plain word, like Rose, never leaves), and empties every field holding a word
 * that is not on our list (./sceneWords.ts). Someone is on this page only when the words the writer
 * quoted for them are really in it. `notes` tells the writer what was dropped.
 */
function checkScene(written: Scene, standIns: string[], pageText: string): { scene: Scene; notes: string[] } {
  const scene: Scene = { ...NO_SCENE, childShown: written.childShown };
  const notes: string[] = [];
  const clean = (value: string, where: string) => {
    const said = standIns
      .reduce((text, standIn) => text.replace(wordRe(standIn), 'the child'), value)
      .normalize('NFC')
      .toLowerCase();
    // A tag such as [1] stands for a cast member, whose own words are checked below.
    const refused = refusedPositions(said.replace(/\[\d+\]/g, 'one'));
    if (!refused.length) return said;
    notes.push(`in "${where}", words number ${refused.join(', ')} were not plain everyday words`);
    return '';
  };
  // The child is drawn once, from their settings: never a second time as a member of the cast.
  const self = ['the child', 'child', ...standIns].map((s) => s.toLowerCase());
  const others = written.cast
    .map((member, i) => ({ who: member.who, tag: `[${i + 1}]` }))
    .filter(({ who }) => who.length > 1 && !self.includes(who.toLowerCase()))
    .sort((a, b) => b.who.length - a.who.length);
  const tagged = (value: string, field: (typeof FIELDS)[number]) =>
    others.reduce((text, { who, tag }) => {
      // In the action any spelling is them. Elsewhere only as written: "rose" there is a flower.
      if (field === 'action') return text.replace(wordRe(who), tag);
      if (field === 'objects') return text.replace(new RegExp(wordRe(who).source, 'gu'), tag);
      // A place or a time needs no person, so their name simply goes, "'s" and all.
      return text.replace(new RegExp(`${wordRe(who).source}(?:['’]s)?`, 'gu'), '').replace(/\s+/g, ' ').trim();
    }, value);
  for (const field of FIELDS) scene[field] = clean(tagged(written[field], field), field);
  const page = pageText.normalize('NFC').toLowerCase();
  scene.cast = written.cast.map((member) => {
    const isChild = self.includes(member.who.toLowerCase());
    const quoted = member.onPage.normalize('NFC').toLowerCase();
    const checked = { ...member, isChild, here: !isChild && quoted !== '' && page.includes(quoted) };
    for (const word of STATED) checked[word] = clean(member[word], `cast ${word}`);
    return checked;
  });
  for (const field of ['action', 'objects'] as const) {
    scene[field] = scene[field].replace(/\[(\d+)\]/g, (tag, n) => {
      const member = scene.cast[Number(n) - 1];
      if (!member) return tag;
      if (member.isChild) return 'the child';
      member.here = true;
      return tag;
    });
    const stray = [...scene[field].matchAll(/\[(\d+)\]/g)].some((t) => !scene.cast[Number(t[1]) - 1]);
    if (stray) {
      scene[field] = '';
      notes.push(`a number in "${field}" had no entry in "cast"`);
    }
  }
  if (scene.childShown && scene.action && !/\bthe child\b/.test(scene.action)) {
    scene.action = '';
    notes.push('"action" did not say what "the child" is doing');
  }
  return { scene, notes };
}

/** The checked scene as one line, without names: what the next page is shown as the previous picture. */
function sceneLine(scene: Scene): string {
  const plain = (text: string) =>
    text.replace(/\[(\d+)\]/g, (_tag, n) => `the ${scene.cast[Number(n) - 1]?.kind ?? 'other'}`);
  return FIELDS.filter((f) => scene[f])
    .map((f) => (f === 'action' ? plain(scene[f]) : `${f}: ${plain(scene[f])}`))
    .join('; ');
}

/** The story before this page, kept short: how it began, and what has just happened. */
function storyContext(story: string): string {
  return story.length <= STORY_OPENING + STORY_LATEST
    ? story
    : `${story.slice(0, STORY_OPENING)}\n...\n${story.slice(-STORY_LATEST)}`;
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
  'Soft gouache and coloured-pencil picture-book art, warm friendly light, clear shapes, ' +
  'rich true-to-life colours, one full-page illustration filling the whole frame.';

const sentence = (text: string) => {
  const t = text.replace(/[.\s]+$/, '');
  return t ? `${t[0].toUpperCase()}${t.slice(1)}.` : '';
};

const capital = (text: string) => (text ? `${text[0].toUpperCase()}${text.slice(1)}` : '');
const shirtColour = (user: ImageUserInfo) => {
  const colour = String(user.favoriteColor ?? '').trim().toLowerCase();
  // Only a colour from our picker: a typed one could be any word, a name included.
  return SHIRT_COLOURS.includes(colour) ? colour : 'blue';
};
/** The hair colour the child's own family shares. */
const hairColour = (user: ImageUserInfo) =>
  afroProfile(user) || ancestryLock(user)
    ? 'black'
    : HAIR_COLOURS[user.avatar?.skinTone ?? ''] ?? HAIR_COLOURS.medium;

/** Words a scene writer puts before a name that the drawn handle already says or does not need. */
const LEADING_WORDS = ['the', 'a', 'an', 'her', 'his', 'their', 'my', 'our', 'its', 'little', 'small', 'big', 'tiny'];

/** The most people and animals besides the child that one picture is asked to hold. */
const MOST_OTHERS = 4;

/**
 * The drawing model (FLUX.2 klein) takes plain sentences: everything here says what to draw, how
 * many people there are, and what each one looks like, once.
 */
export function assemblePrompt(opts: {
  scene: Scene;
  user: ImageUserInfo;
  sessionId: string;
}): { positivePrompt: string; seed: number } {
  const { scene, user, sessionId } = opts;
  const look = childLook(user);
  const drawn = drawCast(scene.cast, {
    sessionId,
    skin: look.skin,
    ancestry: look.ancestry,
    hairColour: hairColour(user),
    shirt: shirtColour(user),
  });
  const here = drawn.filter((d) => d.member.here).slice(0, MOST_OTHERS);
  const others = here.filter((d) => d.member.kind !== 'animal');
  const animals = here.filter((d) => d.member.kind === 'animal');
  const count = (list: typeof here) => list.reduce((n, d) => n + d.member.count, 0);
  const people = (scene.childShown ? 1 : 0) + count(others);
  // With anyone else in the picture each is named by what they wear, so nobody is drawn twice.
  const child = others.length ? `the ${look.kind} in ${scene.outfit || `the ${shirtColour(user)} t-shirt`}` : 'the child';
  // "a brown [1]" must not become "a brown the brown rabbit": the handle brings its own words.
  const named = (text: string) =>
    text
      .replace(/(?:\b[\w-]+ ){0,3}\[(\d+)\]/g, (found, n) => {
        const handle = drawn[Number(n) - 1]?.handle ?? '';
        const own = new Set([...handle.toLowerCase().split(' in ')[0].split(' '), ...LEADING_WORDS]);
        const words = found.split(' ').slice(0, -1);
        while (words.length && own.has(words[words.length - 1].toLowerCase())) words.pop();
        return [...words, handle].join(' ');
      })
      .replace(/\bthe child\b/g, child);
  // The page's own setting always wins; culture only fills an unstated one.
  const place = scene.place || (sceneHasSetting(scene.action) ? '' : getCulture(user.nativeLanguage).backdrop);

  // A lone child is described once, doing the action: a second mention gets a second child drawn.
  const sheet = scene.childShown ? `${buildCharacterSheet(user)}, wearing ${scene.outfit || look.outfit}` : '';
  const doing = people === 1 && !others.length ? /^the child (?!and\b)(.+)$/i.exec(scene.action)?.[1] : undefined;

  const positivePrompt = [
    'A wordless children\'s picture-book illustration.',
    people === 0
      ? 'There are no people in this picture.'
      : people === 1
        ? `There is exactly one person in this picture${others.length ? '.' : ', shown only once, alone.'}`
        : `There are exactly ${countWord(people)} people in this picture, each different and each drawn once.`,
    // Counted by what they are, so a robot or a toy is never called an animal.
    ...animals.map((d) => `There ${d.member.count > 1 ? 'are' : 'is'} exactly ${d.description}.`),
    doing ? sentence(`${sheet}, ${named(doing)}`) : sheet ? `${capital(child)} is ${sheet}.` : '',
    ...others.map((d) => `${capital(d.handle)} is ${d.description}.`),
    doing ? '' : sentence(named(scene.action)),
    sentence(named(scene.objects)),
    place ? `Place: ${sentence(place)}` : '',
    sentence(scene.time),
    scene.childShown ? 'Framed from the knees up or whole.' : '',
    STYLE,
    people ? 'Everyone is dressed modestly.' : '',
    scene.childShown && user.avatar?.skinTone === 'dark' ? `Lit with ${DEEP_LIGHTING}.` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return { positivePrompt, seed: seedFrom(sessionId, sanitizeName(user.name)) };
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
  /** The pages before this one: who is who, what they look like, where we are. */
  storySoFar?: string;
  user: ImageUserInfo;
  sessionId: string;
  env?: EnvLike;
}): Promise<BuiltPrompt> {
  // R-KID-01: the reader's name is swapped for a stand-in before the scene writer sees the page.
  // Only what is sent out changes; the story the child reads keeps their name.
  const { texts: [pageText, previousScene, storySoFar], pairs } = deidentify(
    [opts.pageText, opts.previousScene ?? '', opts.storySoFar ?? ''],
    [{ name: opts.user.name ?? '', gender: genderOf(opts.user.avatar?.type) }],
  );

  let checked: Scene | undefined;
  let fault: SceneFault | undefined;
  let again: string | undefined;
  const deadline = Date.now() + SCENE_BUDGET_MS;
  for (let ask = 0; ask < 2; ask++) {
    const written = await directScene(
      pageText,
      opts.previousScene === undefined ? undefined : previousScene,
      { standIn: pairs[0]?.[0], storySoFar, again, deadline, env: opts.env },
    );
    if ('fault' in written) {
      if (checked) break; // the first answer was usable in part
      if (written.fault !== 'page-too-short') throw new SceneWriterFailure(written.fault);
      fault = written.fault;
      break;
    }
    // The stand-in is the child. Only words on our list leave, so no name can.
    const { scene, notes } = checkScene(written.scene, pairs.map(([standIn]) => standIn), pageText);
    if (scene.action) checked = scene;
    else fault = 'scene-words-refused';
    if (!notes.length) break;
    again = ` Part of your last answer was not used: ${notes.join('; ')}.`;
  }

  const sceneSource = checked ? 'ai' : 'code';
  if (checked) fault = undefined;
  const scene = checked ?? { ...NO_SCENE, action: fixedScene(opts.pageText) };
  const assembled = assemblePrompt({ scene, user: opts.user, sessionId: opts.sessionId });
  return { ...assembled, scene: sceneLine(scene), sceneSource, sceneFault: fault };
}
