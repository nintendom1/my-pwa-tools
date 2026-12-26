export interface Category {
  id: string;
  name: string;
  /** One line each, in the order shown, with the covered part in brackets: `You deserve to be [loved]` */
  phrases: string[];
}

export interface Phrase {
  before: string;
  hidden: string;
  after: string;
}

/** Splits a phrase at its brackets. */
export function parsePhrase(line: string): Phrase {
  const [, before, hidden, after] = line.match(/^([^[\]]*)\[([^[\]]*\S[^[\]]*)\]([^[\]]*)$/) ?? [];
  if (before === undefined || hidden === undefined || after === undefined)
    throw new Error(`A phrase needs exactly one [covered part]: "${line}"`);
  return { before, hidden, after };
}

/** The phrase `by` steps away, going around at both ends. */
export const step = (index: number, by: number, count: number): number =>
  (((index + by) % count) + count) % count;
