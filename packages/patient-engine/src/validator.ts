import { containsTerm, normalize } from './text';

/**
 * Checks a reply before it is spoken. Template replies should always pass; the checks exist so
 * that a model-written reply (live mode) is held to the same rules, and so that a mistake in a
 * case file is caught instead of spoken.
 */

export interface ValidationContext {
  /** Clinical terms the patient must never use. */
  forbiddenTerms: readonly string[];
  /** Facts that must not be given away in this reply, with the words that would do so. */
  protectedFacts: readonly { factId: string; leakTerms: readonly string[] }[];
  /** Every wording the patient is allowed to use this turn. Numbers must come from here. */
  authorizedTexts: readonly string[];
  maxWords: number;
}

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'fifteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'dozen'];

/** Digits and number words in a text. "sixty-one" yields "sixty" and "one". */
export function numbersIn(text: string): string[] {
  const tokens = normalize(text).split(/[ -]+/);
  return tokens.filter((token) => /^\d+([.,]\d+)?$/.test(token) || NUMBER_WORDS.includes(token));
}

/** Returns a list of flags; empty means the reply may be spoken. */
export function validateReply(text: string, context: ValidationContext): string[] {
  const flags: string[] = [];

  for (const term of context.forbiddenTerms) {
    if (containsTerm(text, term)) flags.push(`forbidden_term:${term}`);
  }

  for (const fact of context.protectedFacts) {
    if (fact.leakTerms.some((term) => containsTerm(text, term))) flags.push(`leak:${fact.factId}`);
  }

  const allowed = new Set(context.authorizedTexts.flatMap(numbersIn));
  // "one" is ordinary speech ("the one who made me come"), not a medical quantity.
  allowed.add('one');
  const invented = numbersIn(text).filter((number) => !allowed.has(number));
  if (invented.length > 0) flags.push(`unauthorized_number:${[...new Set(invented)].join(',')}`);

  if (normalize(text).split(' ').length > context.maxWords) flags.push('too_long');

  return flags;
}
