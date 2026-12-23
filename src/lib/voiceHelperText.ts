// What the voice helper (ElevenLabs) is told. On a family account, as the server reads it, the
// helper gets the child's first name (at the start of the session, and in the story title and the
// word asked about) and no other part of the saved name. On every other account, and whenever
// there is no clean first name, no reply carries the story title or a word that is the name: a
// stand-in would be said aloud as the wrong name (the voice is made on their side), so the reply
// says "that word" instead. Guard: src/test/guards/voice-sends-less.test.tsx.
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

// One word of letters (any script), with apostrophes or hyphens inside it. A sentence, a tag, a
// number or a line break is not a name, so nothing typed into the name field reaches the
// helper's prompt as more than a single word.
const FIRST_NAME = /^\p{L}[\p{L}\p{M}]*(?:['’-]\p{L}[\p{L}\p{M}]*){0,2}$/u;
const LONGEST_FIRST_NAME = 24;

const tokens = (text: string) => unaccented(text).toLowerCase().split(/[^\p{L}\p{M}]+/u).filter(Boolean);

/** The first name the helper may be given: the first word of the saved name, or null. */
export function helperFirstName(saved: string | null | undefined): string | null {
  const first = (saved ?? '').normalize('NFC').trim().split(/\s+/)[0].replace(/[.,]+$/, '');
  return first.length <= LONGEST_FIRST_NAME && FIRST_NAME.test(first) ? first : null;
}

/** The child a family session is about. `saved` is the whole name in the app and is never sent. */
export interface HelperChild {
  saved: string;
  first: string;
}

/** Null unless the server said this account may send the first name, and there is a clean one. */
export function helperChild(serverAllows: unknown, saved: string | null | undefined): HelperChild | null {
  const first = serverAllows === true ? helperFirstName(saved) : null;
  return first ? { saved: saved as string, first } : null;
}

/**
 * Sent with every session, because the helper's opening line uses {{child_first_name}}.
 * "there" (as in "Hi there!") stands for "no name".
 */
export const helperVariables = (child: HelperChild | null) => ({ child_first_name: child?.first ?? 'there' });

// A surname or middle name: any word of the saved name after the first that is not the first name.
const holdsOtherName = (text: string, { saved, first }: HelperChild) => {
  const own = tokens(first);
  const others = tokens(saved.trim().split(/\s+/).slice(1).join(' ')).filter((t) => t.length > 1 && !own.includes(t));
  return tokens(text).some((t) => others.includes(t));
};

/** The word as a reply may say it for this session. */
export function replyWord(word: string, child: HelperChild | null, readerName: string | null | undefined): string {
  if (!child || child.saved !== readerName) return wordForHelper(word, readerName);
  return holdsOtherName(word, child) ? WITHHELD : `"${word}"`;
}

/**
 * The story title as a reply may say it, or null to leave it out: only for the child the session
 * started with, with the whole saved name cut down to the first name.
 */
export function replyTitle(
  title: string | null | undefined,
  child: HelperChild | null,
  readerName: string | null | undefined,
): string | null {
  if (!child || child.saved !== readerName) return null;
  const whole = child.saved.trim();
  const said = (title ?? '').normalize('NFC').split(whole.normalize('NFC')).join(child.first).replace(/\s+/g, ' ').trim();
  return said && !holdsOtherName(said, child) ? said.slice(0, 120) : null;
}
