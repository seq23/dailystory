import { normalizeGrade } from "./grades.ts";

/**
 * How the child wants the story to end (docs/story-choices.md). The pick is one of
 * these three fixed words, travels with the ending request and is never saved or logged.
 * Anything else a caller sends is ignored.
 */
export const ENDING_KINDS = ["home", "cheer", "find"] as const;
export type EndingKind = typeof ENDING_KINDS[number];

export function isEndingKind(value: unknown): value is EndingKind {
  return (ENDING_KINDS as readonly unknown[]).includes(value);
}

export const EVERY_ENDING_RULE =
  "Every ending is gentle. Nobody is lost, hurt, left alone, scolded or laughed at. " +
  "Settle any open worry kindly, using what already happened. No new danger, no cliff-hanger. " +
  "No holiday, religion or prize. The last sentence sounds final.";

export const ENDING_KIND_RULES: Readonly<Record<EndingKind, string>> = Object.freeze({
  home: "End with everyone getting home safe and settling down, calm and happy.",
  cheer: "End with the characters glad together about what they did, each one noticed.",
  find: "End with them finding one small, wonderful, harmless thing.",
});

/** The lines added to the ending instruction; nothing for an unknown kind. */
export function endingKindInstruction(kind: unknown): string {
  return isEndingKind(kind) ? ` ${EVERY_ENDING_RULE} ${ENDING_KIND_RULES[kind]}` : "";
}

// Hand-written endings, shown when no written ending arrives in time. No pronouns.
const READY_ENDINGS: Record<EndingKind, { early: string; older: string }> = {
  home: {
    early: "Then it was time to go home. {name} waved goodbye. Soon {name} was warm and snug. It had been a good day. {name} closed two sleepy eyes and smiled. The end.",
    older: "When the day grew quiet, {name} headed home. There was time to rest and think about everything that had happened. Warm, safe and pleasantly tired, {name} smiled. It had been a good adventure. The end.",
  },
  cheer: {
    early: "\"We did it!\" said {name}. Friends came close. They clapped and they cheered. Each one had helped. Each one felt glad. {name} gave a big, happy smile. The end.",
    older: "\"We did it!\" said {name}, and the others joined in. Each of them had helped in some way, and they took turns saying how. The cheering went on until everyone was laughing. It was a good day to share. The end.",
  },
  find: {
    early: "Then {name} saw something new. It was small and it was bright. {name} looked and looked. \"I am glad I found you,\" said {name}. What a good day! The end.",
    older: "Just before turning back, {name} noticed something that had been there all along: a small, bright detail nobody else had seen. {name} looked closely, remembered it carefully, and left it for the next visitor. The end.",
  },
};

/** The ready-made ending of this kind: the short one for Pre-K to grade 1 (and when the grade is unknown). */
export function readyEnding(kind: EndingKind, grade: unknown, name?: string): string {
  const g = normalizeGrade(grade);
  const words = !g || g === "PreK" || g === "K" || g === "1" ? READY_ENDINGS[kind].early : READY_ENDINGS[kind].older;
  const who = name?.trim();
  if (who) return words.split("{name}").join(who);
  return words.replace(/(^|[.!?] )\{name\}/g, "$1Our friend").split("{name}").join("our friend");
}
