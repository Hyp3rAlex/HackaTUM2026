/**
 * Splitting a reply into spoken sentences. One place, because two parts of the system must agree
 * exactly: the session (which stores the sentences as segments) and the live voice path (which
 * starts synthesising a sentence while the model is still writing the rest).
 */

/** Sentences as they will be spoken. Fragments of one or two words ride along with a neighbour. */
export function splitSentences(text: string): string[] {
  const raw = text.split(/(?<=[.!?…])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  const sentences: string[] = [];
  let carry = '';
  for (const sentence of raw) {
    const joined = carry ? `${carry} ${sentence}` : sentence;
    if (joined.split(/\s+/).length <= 2) carry = joined;
    else {
      sentences.push(joined);
      carry = '';
    }
  }
  if (carry) {
    if (sentences.length > 0) sentences[sentences.length - 1] += ` ${carry}`;
    else sentences.push(carry);
  }
  return sentences;
}

/**
 * The leading sentences of an unfinished text that can no longer change, whatever is written next.
 * A sentence is settled once at least three more words follow it: fewer could still be a fragment
 * that gets attached to it.
 */
export function settledSentences(partial: string): string[] {
  const sentences = splitSentences(partial);
  if (sentences.length < 2) return [];
  const last = sentences[sentences.length - 1] ?? '';
  const settled = sentences.slice(0, -1);
  // The final piece may still be a short fragment that would be glued onto the one before it.
  if (last.split(/\s+/).length <= 2) settled.pop();
  return settled;
}
