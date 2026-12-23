// Builds supabase/functions/_shared/sceneWords.ts: the words that may describe a scene to the
// picture maker. Run: node scripts/generate_scene_words.mjs <folder>, where <folder> holds
//   scowl-2020.12.07/     https://downloads.sourceforge.net/wordlist/scowl-2020.12.07.tar.gz
//   dist.female.first     https://www2.census.gov/topics/genealogy/1990surnames/dist.female.first
//   dist.male.first       https://www2.census.gov/topics/genealogy/1990surnames/dist.male.first
//   baby-names.csv        https://raw.githubusercontent.com/hadley/data-baby-names/master/baby-names.csv
//   ldnoobw-en            https://raw.githubusercontent.com/LDNOOBW/List-of-Dirty-Naughty-Obscene-and-Otherwise-Bad-Words/master/en
// Sources and licences: SCOWL, Copyright 2000-2018 Kevin Atkinson (permissive, notice kept in the
// output); US Census 1990 and Social Security first names (US government data, public domain);
// LDNOOBW adult words (CC BY 4.0).
// The list is SCOWL's lower-case words (proper names are not in them), minus every word that is
// also a first name, plus the everyday things below that are names too, minus adult words.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('usage: node scripts/generate_scene_words.mjs <folder of sources>');
const read = (file) => readFileSync(join(source, file), 'latin1').split('\n').map((line) => line.trim()).filter(Boolean);
const list = (text) => text.trim().split(/\s+/);

/** Everyday words that are first names too. A picture needs them; in lower case they are just words. */
const ADD_BACK = list(`
add admiral almond an angelic angle arch archer atlas author autumn baby baker banks barge bee bell berry bird
birdie blaze blossom brad brain branch brook brooks brown buck bud buddy bunk bunny burns bush camellia candy
cannon canyon cap captain carry case chase cherry chin cinnamon clay cliff collie colonel coral crystal daisy
diamond dimple dock doctor doll dot dove drew dusty early elder else emerald ever fairy fawn fed fern fleet flint
forest friend gala garland gauge general genie golden gorge governor graves gray green griffin grove gurney gust
ha hall ham handy hang harden harm heaven hence herb hill honey hue hung hunt in infant iris ivory jarred jewel
job journey judge junior kale king kit kitty lacy lady lane lark lawyer leafy lean leaner lemon less lily link
little lone long love loyal lucky lute ma magnolia major male man manly manual many maple margarine marina marine
marlin marry marsh marshal marvel mat math mayo meadow media merrily merry metro miner minor miss misty moody
moon my newt noble north numbers octave orange pa page pansy park pasty pat pearly peg pepper phoenix ping pink
pinkie pleas pleasant precious press price prince princess queen raven ray reason red redden rice rich ridge
river robin rock rocky rod roll romaine rose rosemary rosette rosy royal rush rusty sandy sang sari savanna
scarlet season see shade shepherd shin silver sing sister skip sky so son song soon sparkle spring squire star
starling stone storm stormy summer sun sung sunny sunshine tab talon tawny tea temple tiara tiny toy trace
treasure true unique unknown unnamed urban valentine van velvet victory villa ward wash wellington wells west
willow windy wing winter wood woody worth young yuk zed
`);

/** Story and playground words SCOWL puts only in its larger sizes. */
const EXTRAS = list('teddy teddies treehouse treehouses waterslide waterslides swingset swingsets popsicle popsicles nightlight nightlights grey');

/** Never in a children's picture, on top of the published adult-word list. */
const ADULT = list(`
ale alcohol beer beers booze bourbon brandy cigar cigarette cigarettes cigars cocktail cocktails drug drugged
drugs drunk drunken gin liquor margarita rum sherry tequila tobacco vodka whiskey whisky wine wines
bloody bomb bombs bombed bullet bullets corpse corpses gore grenade grenades gun guns gunman gunshot kill
killed killer killing kills murder murdered murderer pistol pistols revolver rifle rifles shotgun suicide
crap damn hell lingerie naked nude nudes nudity panties piss sex sexual sexy slut stripper underwear whore
chink chinks gypsies gypsy retard retarded retards
`);

const words = new Set();
for (const size of ['10', '20', '35', '40', '50']) {
  for (const kind of ['english-words', 'american-words']) {
    for (const word of read(`scowl-2020.12.07/final/${kind}.${size}`)) {
      if (/^[a-z]+$/.test(word)) words.add(word);
    }
  }
}
/** Newer first names that the sources below do not carry yet. */
const NEWER_NAMES = list('wren');
const names = [
  ...NEWER_NAMES,
  ...read('dist.female.first').map((line) => line.split(/\s+/)[0]),
  ...read('dist.male.first').map((line) => line.split(/\s+/)[0]),
  ...read('baby-names.csv').slice(1).map((line) => line.split(',')[1].replaceAll('"', '')),
];
for (const name of names) words.delete(name.toLowerCase());
for (const word of [...ADD_BACK, ...EXTRAS]) words.add(word);
for (const word of [...read('ldnoobw-en'), ...ADULT]) words.delete(word);
// The word lists hold every letter and many scraps of two ("t", "j", "li"): initials and short names.
const SHORT = list('a am an as at ax be by do he hi if in is it me my no of oh on or ox so to up us we');
for (const word of words) if (word.length < 3 && !SHORT.includes(word)) words.delete(word);

const lines = [''];
for (const word of [...words].sort()) {
  if (lines.at(-1).length + word.length > 115) lines.push('');
  lines[lines.length - 1] += `${lines.at(-1) ? ' ' : ''}${word}`;
}

const out = `// R-KID-01: the only words that may describe a scene to the picture maker. A name is not a word
// on this list, so nothing here has to recognise one. GENERATED by scripts/generate_scene_words.mjs
// (sources and licences there); do not edit by hand. Guard: src/test/guards/scene-words.test.ts.
//
// Word list from SCOWL:
//   Copyright 2000-2018 by Kevin Atkinson
//   Permission to use, copy, modify, distribute and sell these word lists, the associated scripts,
//   the output created from the scripts, and its documentation for any purpose is hereby granted
//   without fee, provided that the above copyright notice appears in all copies and that both that
//   copyright notice and this permission notice appear in supporting documentation. Kevin Atkinson
//   makes no representations about the suitability of this array for any purpose. It is provided
//   "as is" without express or implied warranty.

const WORDS = \`
${lines.join('\n')}
\`;

export const SCENE_WORDS: ReadonlySet<string> = new Set(WORDS.trim().split(/\\s+/));
`;
const current = readFileSync(new URL('../supabase/functions/_shared/sceneWords.ts', import.meta.url), 'utf8');
const tail = current.slice(current.indexOf('\n/**', current.indexOf('export const SCENE_WORDS')));
writeFileSync(new URL('../supabase/functions/_shared/sceneWords.ts', import.meta.url), out + tail);
console.log(`${words.size} words, ${Buffer.byteLength(out + tail)} bytes`);
