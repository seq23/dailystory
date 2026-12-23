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
abbey ace add admiral ah aide ally almond alpha alto amber an angel angelic angle arch archer art aspen atlas
august aura author autumn babe baby baker banks barb barge basil beau bee bell belle berry bill billy bird
birdie bishop blaze bliss blossom bob boss bowman brad brain branch brook brooks brown buck bud buddy bunk
bunny burns burr bush butler cadence camellia candy cannon canyon cap caprice captain carol carry case cash
champ chance chandler charity chase cherish cherry chin china chip chuck cinnamon clay cliff collie colon
colonel commodore cooper coral council creed crystal curt daisy dale dawn deacon dean dell delta desire destiny
diamond dimple dock doctor doll dolly don dot dove drake drew duff duke dusty earl early earnest ebb ebony
echo elder ell else emerald emery essence ether eve ever fairy faith fate fawn fed felicity fern fielding
fisher fleet flint flora ford forest foster fount frank freeman friend fuller gala gale garland garner garnet
garrison gauge gene general genesis genie ginger glen glory golden gorge governor grace grant graves gray
green griffin grove gunner gurney gust guy ha hale hall ham handy hang hank harden hardy harm harmony hart
haven hazel heath heather heaven hence herb hill holly homer honey hope hue hung hunt hunter in infant iris
ivory ivy jack jarred jasmine jay jewel job journey joy judge julienne junior justice kale ken king kit kitty
lacy lady lance lane lark laurel lawyer leafy lean leaner lee lemon less levy liberty lien lily linden link
little loan lone long lore love loyal lucky luster lute lyric ma mace madden magnolia major male man manly
manning manual many maple margarine marina marine mark marlin marry marsh marshal mart martin marvel mason mat
math maxim may mayo meadow media melody mercy merrily merry metro mi mica miles miller mills miner minor
miracle miss misty moody moon my newt noble north nova novella nu numbers octave olive omega opal oral
orange ova pa page pansy park parley pasty pat patience patty pearl pearly peg penny pepper phoenix pierce
ping pink pinkie piper pleas pleasant porter precious press price prince princess prosper prudence purl queen
ransom raven ray reason red redden reed rice rich ridge river rob robin rock rocky rod roll romaine roman rose
rosemary rosette rosy royal ruby rush rusty sable sage saint sanders sandy sang sari savanna sawyer scarlet
season see serenity shad shade shepherd shin sierra silver sim sincere sing sister skip sky smith so son song
soon sparkle spring squire star starling sterling steward stone storm stormy summer sun sung sunny sunshine
tab tad talon tanner tawny tea temple terry theta tiara tiny toy trace treasure trinity true tucker turner
unique unknown unnamed urban valentine van velvet victor victory villa viola violet viva wade walker wan ward
warren wash watt weaver wellington wells wen west wheeler whit will willow windy wing winter wood woody worth
wright yen yon young yuk zed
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
`);

const words = new Set();
for (const size of ['10', '20', '35', '40', '50']) {
  for (const kind of ['english-words', 'american-words']) {
    for (const word of read(`scowl-2020.12.07/final/${kind}.${size}`)) {
      if (/^[a-z]+$/.test(word)) words.add(word);
    }
  }
}
const names = [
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
