// What the voice helper (ElevenLabs) is told. A voice tool's reply text is sent to it, so no
// reply carries the story title (it can hold the reader's first name) or a word that is the
// name. A stand-in name would be said aloud as the wrong name (the voice is made on their
// side), so the reply says "that word" instead. Guard: src/test/guards/voice-sends-less.test.tsx.
import { deidentify, expandNames } from '../../supabase/functions/_shared/deidentify';

export const WITHHELD = 'that word';

// Names written in scripts that attach endings to a word (or use no spaces) are looked for inside it.
const SPACED_SCRIPT = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}]+$/u;

// Zoë and Zoe, Søren and Soren are the same name; so is a Russian word with a stress mark
// or with е written for ё. Cyrillic й is a letter of its own and is kept.
const unaccented = (text: string) =>
  text
    .normalize('NFD')
    .replace(/([\p{Script=Latin}\p{Script=Greek}])[\u0300-\u036f]+/gu, '$1')
    .replace(/(\p{Script=Cyrillic})[\u0300\u0301]+/gu, '$1')
    .normalize('NFC')
    .replace(/[ёЁ]/g, 'е')
    .replace(/[øØ]/g, 'o')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd');

// Russian changes a name's ending with its case (Маша, Маши, Машу). Only the whole stem plus
// a case ending counts, so диван is not Иван and машина is not Маша.
const RUSSIAN_NAME = /^[\p{Script=Cyrillic}\p{M}]+$/u;
const CASE_ENDINGS = ['', 'а', 'я', 'у', 'ю', 'ы', 'и', 'е', 'ой', 'ей', 'ом', 'ем', 'ою', 'ею', 'ь', 'ью', 'й'];

function isRussianCaseOf(spoken: string, part: string): boolean {
  const stem = part.toLowerCase().replace(/[аяьйо]$/, '');
  if (stem.length < 2) return false;
  return spoken
    .toLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .some((token) => token.startsWith(stem) && CASE_ENDINGS.includes(token.slice(stem.length)));
}

/** The word as a reply may say it: quoted, or "that word" when it matches the reader's name (or a part of it) or the name is unknown. */
export function wordForHelper(word: string, readerName: string | null | undefined): string {
  const name = unaccented(readerName ?? '').trim();
  const parts = name.split(/[\s\-'’.]+/).filter(Boolean);
  // "Mary Jane" is also heard as MaryJane.
  const joined = parts.flatMap((_, i) => parts.slice(i + 1).map((__, j) => parts.slice(i, i + j + 2).join('')));
  const names = [name, ...parts, ...joined];
  if (!expandNames(names).length) return WITHHELD;
  const spoken = unaccented(word);
  const insideAnother = parts.some((p) => !SPACED_SCRIPT.test(p) && spoken.toLowerCase().includes(p.toLowerCase()));
  const otherCase = parts.some((p) => RUSSIAN_NAME.test(p) && isRussianCaseOf(spoken, p));
  return insideAnother || otherCase || deidentify([spoken], names).pairs.length ? WITHHELD : `"${word}"`;
}
