/**
 * storyCast.ts — everyone in the story besides the main child, and how each one looks.
 *
 * The scene writer says who is there and what the story itself states about them. Whatever the
 * story does not state is chosen here, by code, from who they are and the reading session: so the
 * same friend has the same hair, skin and clothes on every page, in any order the pages are drawn,
 * and two characters in one picture never look alike.
 *
 * `who` (often a name) is only ever used to pick the look. It is never written into a picture.
 */

export const KINDS = ['girl', 'boy', 'woman', 'man', 'old woman', 'old man', 'baby', 'children', 'animal'] as const;
export type Kind = (typeof KINDS)[number];

export interface CastMember {
  who: string;
  kind: Kind;
  species: string;
  family: boolean;
  skin: string;
  hair: string;
  clothes: string;
  colour: string;
  /** Anything else the story says about how they look: "glasses", "one round blue eye". */
  look: string;
  count: number;
  /** The words of the current page that name or mean them, as the writer quoted them. */
  onPage: string;
  /** In this page's picture. */
  here: boolean;
  /** The writer listed the main child; they are drawn from their own settings instead. */
  isChild?: boolean;
}

/** The words of a member that came from the writer and may reach the drawing model. */
export const STATED = ['species', 'skin', 'hair', 'clothes', 'colour', 'look'] as const;

const MAX_CAST = 8;

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 80) : '');

export function parseCast(raw: unknown): CastMember[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_CAST).map((entry) => {
    const m = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const kind = text(m.kind).toLowerCase() as Kind;
    const species = text(m.species).toLowerCase();
    const count = Math.round(Number(m.count));
    return {
      who: text(m.who),
      kind: KINDS.includes(kind) ? kind : species ? 'animal' : 'children',
      species,
      family: m.family === true,
      skin: text(m.skin),
      hair: text(m.hair),
      clothes: text(m.clothes),
      colour: text(m.colour),
      look: text(m.look).replace(/^with /i, ''),
      count: count >= 1 && count <= 4 ? count : kind === 'children' ? 2 : 1,
      onPage: text(m.on_page),
      here: false,
    };
  });
}

const FRIEND_SKIN = [
  'light peach skin',
  'warm brown skin',
  'deep dark-brown skin',
  'golden olive skin',
];

const HAIR: Record<Kind, readonly string[]> = {
  girl: ['short curly black hair', 'red hair in two braids', 'a high blonde ponytail', 'black hair in two puff buns', 'a short straight brown bob'],
  boy: ['short curly black hair', 'messy red hair', 'straight blond hair', 'a short brown crop cut', 'spiky black hair'],
  woman: ['black hair in a low bun', 'shoulder-length curly brown hair', 'long auburn hair', 'short straight blonde hair'],
  man: ['short black hair and a neat beard', 'short brown hair and round glasses', 'a shaved head and a short beard', 'wavy blond hair'],
  'old woman': ['silver hair in a bun and round glasses', 'short curly white hair'],
  'old man': ['white hair and a white moustache', 'a bald head, a grey beard and glasses'],
  baby: ['a few soft curls'],
  children: ['different hair styles'],
  animal: [''],
};

const FAMILY_HAIR: Record<Kind, (colour: string) => string> = {
  girl: (c) => `${c} hair in two short pigtails`,
  boy: (c) => `short ${c} hair`,
  woman: (c) => `shoulder-length ${c} hair`,
  man: (c) => `short ${c} hair and a neat beard`,
  'old woman': () => 'silver hair in a bun',
  'old man': () => 'short white hair and glasses',
  baby: (c) => `a few soft ${c} curls`,
  children: (c) => `${c} hair`,
  animal: () => '',
};

const CLOTHES_COLOURS = ['yellow', 'green', 'red', 'orange', 'pink', 'turquoise', 'purple', 'white', 'blue'];

const GARMENT: Record<Kind, string> = {
  girl: 'dress',
  boy: 'striped shirt and navy shorts',
  // Every second garment has its own colour, or it changes from page to page.
  woman: 'cardigan and long navy skirt',
  man: 'sweater and brown trousers',
  'old woman': 'shawl and long grey skirt',
  'old man': 'knitted vest and grey trousers',
  baby: 'romper',
  children: 'play clothes',
  animal: '',
};

const NOUN: Record<Kind, string> = {
  girl: 'girl', boy: 'boy', woman: 'woman', man: 'man',
  'old woman': 'old woman', 'old man': 'old man', baby: 'baby', children: 'other children', animal: 'animal',
};

/** Animals whose colour is not fixed by nature: one is chosen so it does not change by the page. */
const PET_COLOURS: Record<string, readonly string[]> = {
  dog: ['golden', 'brown and white', 'black and white'],
  puppy: ['golden', 'brown and white', 'black and white'],
  cat: ['orange striped', 'grey', 'black and white'],
  kitten: ['orange striped', 'grey', 'black and white'],
  rabbit: ['brown', 'white', 'grey'],
  bunny: ['brown', 'white', 'grey'],
  horse: ['chestnut brown', 'black', 'white'],
  pony: ['chestnut brown', 'black', 'white'],
  mouse: ['grey', 'brown'],
  bird: ['blue', 'red', 'yellow'],
};

const PLURALS: Record<string, string> = {
  mouse: 'mice', fish: 'fish', sheep: 'sheep', deer: 'deer', butterfly: 'butterflies', puppy: 'puppies',
  bunny: 'bunnies', pony: 'ponies', fox: 'foxes', goose: 'geese', calf: 'calves', wolf: 'wolves',
};

export const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const countWord = (n: number) => COUNT_WORDS[n] ?? 'several';

function hash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) h = Math.imul(h ^ input.charCodeAt(i), 16777619);
  return Math.abs(h);
}

/** The first entry from `start` on that is not taken; the one at `start` when all are. */
function free<T>(list: readonly T[], start: number, taken: Set<T>): T {
  for (let i = 0; i < list.length; i++) {
    const item = list[(start + i) % list.length];
    if (!taken.has(item)) {
      taken.add(item);
      return item;
    }
  }
  return list[start % list.length];
}

export interface Drawn {
  member: CastMember;
  /** How the action names them: "the girl in the yellow dress", "the brown rabbit". */
  handle: string;
  /** Who they are, in full. */
  description: string;
}

export function drawCast(
  cast: CastMember[],
  child: { sessionId: string; skin: string; ancestry: string; hairColour: string; shirt: string },
): Drawn[] {
  const colours = new Set([child.shirt]);
  const hair = new Set<string>();
  return cast.map((member) => {
    const { kind } = member;
    if (member.isChild) return { member, handle: 'the child', description: '' };
    const extra = member.look ? ` with ${member.look}` : '';
    // Family by their kind, so "mum" on one page and "mother" on the next look the same.
    const start = hash(`${child.sessionId}::${member.family ? kind : member.who.toLowerCase() || kind}`);

    if (kind === 'animal') {
      const species = member.species || 'animal';
      const pet = PET_COLOURS[species];
      const stated = member.colour || (pet ? pet[start % pet.length] : '');
      // "green robot" already says its colour: never "green green robot".
      const colour = species.split(' ').includes(stated) ? '' : stated;
      const name = [colour, species].filter(Boolean).join(' ');
      const many = member.count > 1;
      const plural = [colour, PLURALS[species] ?? `${species}s`].filter(Boolean).join(' ');
      return {
        member,
        handle: many ? `the ${countWord(member.count)} ${plural}` : `the ${name}`,
        description: `${many ? `${countWord(member.count)} ${plural}` : `one ${name}`}${extra}`,
      };
    }

    const colour = member.clothes ? '' : free(CLOTHES_COLOURS, start, colours);
    const clothes = member.clothes || `${/^[aeiou]/.test(colour) ? 'an' : 'a'} ${colour} ${GARMENT[kind]}`;
    const itsHair = member.hair ||
      (member.family ? FAMILY_HAIR[kind](child.hairColour) : free(HAIR[kind], start, hair));
    const skin = member.skin || (member.family ? child.skin : FRIEND_SKIN[start % FRIEND_SKIN.length]);
    const inClothes = member.clothes.replace(/^an? /, 'the ') || `the ${colour} ${GARMENT[kind]}`;
    const who = kind === 'children' ? `${countWord(member.count)} other children` : `${/^old/.test(kind) ? 'an' : 'a'} ${NOUN[kind]}`;
    const young = kind === 'girl' || kind === 'boy' ? who.replace('a ', 'a young ') : who;
    return {
      member,
      handle: `the ${NOUN[kind]} in ${inClothes}`,
      // The family shares the child's ancestry, but a grown-up described as a "child" is drawn as one more child.
      description: `${young} with ${itsHair} and ${skin}${member.family ? `, ${child.ancestry.replace(/\bchild\b/i, NOUN[kind])}` : ''}, wearing ${clothes}${extra}`,
    };
  });
}
