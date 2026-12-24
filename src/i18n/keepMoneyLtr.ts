/**
 * Arabic and Urdu read right to left, and there the bidi rules draw "$99" as "99$".
 * A left-to-right isolate (U+2066 ... U+2069) keeps a price as it is written,
 * whether it sits in a phrase file or arrives in a slot.
 */
export const keepMoneyLtr = {
  type: 'postProcessor' as const,
  name: 'keepMoneyLtr',
  process(value: string, _key: unknown, options: { lng?: string }, translator: { language?: string }): string {
    const language = options?.lng ?? translator?.language ?? '';
    return /^(ar|ur)\b/.test(language) ? value.replace(/\$\d+(?:[.,]\d+)*/g, '\u2066$&\u2069') : value;
  },
};
