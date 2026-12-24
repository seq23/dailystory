/** A picture that arrives late belongs only beside the words it was drawn for. */
export const isStillThePage = (story: readonly string[], index: number, words?: string): boolean =>
  words !== undefined && story[index] === words;
