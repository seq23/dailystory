// R-KID-01: a name never leaves for the picture maker. The scene writer is told to use none;
// this checks what it wrote and masks the reader's name in what it is shown. It never rewrites
// the scene: a sentence with a name in it is asked for again, then dropped.
// Guard: src/test/edge/runware-pictures-watched.test.ts.

const WORD = /\p{L}[\p{L}\p{M}]*/gu;
const words = (text: string): string[] => text.match(WORD) ?? [];
/** Accents and case set aside: "Zoë", "Zoe" and "ZOE" are one word. */
const fold = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isLower = (word: string) => word[0] === word[0].toLowerCase();

// Grammar words, which open sentences and are never somebody's name.
const NOT_NAMES = new Set(
  ('an the in on at to of and but or so as by for from with he she it they we you his her its their our my your ' +
    'this that these those then there here when while after before one some each every now soon ' +
    'under over beside inside outside near behind above below across along among around beneath between ' +
    'during through toward towards next together both two three high deep far').split(' '),
);

/** The words of a typed name, and whether the typist wrote them in lower case. */
function typed(names: string[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  for (const name of names) {
    const parts = words(name);
    for (const part of parts) {
      if (part.length >= (parts.length === 1 ? 2 : 3)) out.set(fold(part), isLower(part));
    }
  }
  return out;
}

/**
 * The texts with the reader's name swapped for a stand-in. A name is matched where it is written
 * with a capital ("Rose", not "a red rose"), or anywhere if it was typed in lower case.
 */
export function maskReader(texts: string[], reader: string, standIn: string): string[] {
  const mine = typed([reader]);
  const run = new RegExp(`${standIn}(?:\\s+${standIn})+`, 'g');
  return texts.map((text) =>
    text
      .replace(WORD, (word) => {
        const anyCase = mine.get(fold(word));
        return anyCase !== undefined && (anyCase || !isLower(word)) ? standIn : word;
      })
      .replace(run, standIn),
  );
}

/**
 * True when the scene holds a name: one somebody typed, or a word the story only ever writes
 * with a capital. A word written in lower case is an ordinary word ("a small brown bear"),
 * unless it is a typed name the story never uses as an ordinary word.
 */
export function namesInScene(scene: string, story: string, typedNames: string[]): boolean {
  const storyWords = words(story);
  const ordinary = new Set(storyWords.filter(isLower).map(fold));
  const known = typed(typedNames);
  const fromStory = new Set(
    storyWords
      .filter((w) => w.length > 1 && !isLower(w))
      .map(fold)
      .filter((w) => !ordinary.has(w) && !NOT_NAMES.has(w)),
  );
  return words(scene).some((word) => {
    const key = fold(word);
    const anyCase = known.get(key);
    if (anyCase !== undefined) return !isLower(word) || anyCase || !ordinary.has(key);
    return !isLower(word) && fromStory.has(key);
  });
}

/** Every word of the texts, folded: what a stand-in must not collide with. */
export const takenWords = (texts: string[]): Set<string> => new Set(words(texts.join('\n')).map(fold));
