// What the voice helper (ElevenLabs) is told. A voice tool's reply text is sent to it, so no
// reply carries the story title (it can hold the reader's first name) or a word that is the
// name. A stand-in name would be said aloud as the wrong name (the voice is made on their
// side), so the reply says "that word" instead. Guard: src/test/guards/voice-sends-less.test.tsx.
import { deidentify, expandNames } from '../../supabase/functions/_shared/deidentify';

export const WITHHELD = 'that word';

// Names written in scripts that attach endings to a word (or use no spaces) are looked for inside it.
const SPACED_SCRIPT = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{M}]+$/u;

/** The word as a reply may say it: quoted, or "that word" when it is (part of) the reader's name or the name is unknown. */
export function wordForHelper(word: string, readerName: string | null | undefined): string {
  const name = (readerName ?? '').normalize('NFC').trim();
  const parts = name.split(/[\s\-'’.]+/).filter(Boolean);
  const names = [name, ...parts];
  if (!expandNames(names).length) return WITHHELD;
  const spoken = word.normalize('NFC');
  const insideAnother = parts.some((p) => !SPACED_SCRIPT.test(p) && spoken.toLowerCase().includes(p.toLowerCase()));
  return insideAnother || deidentify([spoken], names).pairs.length ? WITHHELD : `"${word}"`;
}
