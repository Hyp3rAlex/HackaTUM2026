import { type ReplyStream, settledSentences, splitSentences } from '@vip/patient-engine';

/**
 * Reads a patient turn while the model is still writing it. The output is one JSON object whose
 * fields arrive in schema order: the labels first, then `reply`. As soon as the labels are complete
 * they are reported, and each sentence of the reply is reported once it can no longer change.
 *
 * Nothing here is trusted: it only gives the voice a head start. The session validates the finished
 * reply as before.
 */
export class ReplyStreamReader {
  private labelsSent = false;
  private sentencesSent = 0;

  constructor(private readonly stream: ReplyStream) {}

  /** Call with the whole JSON text received so far. */
  update(json: string): void {
    const marker = /"reply"\s*:\s*"/.exec(json);
    if (!marker) return;
    if (!this.labelsSent) {
      this.labelsSent = true;
      const labels = parseLabels(json.slice(0, marker.index));
      if (labels) this.stream.onLabels?.(labels);
    }
    const { text, closed } = readJsonString(json, marker.index + marker[0].length);
    // While the string is open only the settled sentences are final; once it closes, all are.
    const ready = closed ? splitSentences(text) : settledSentences(text);
    for (let index = this.sentencesSent; index < ready.length; index += 1) {
      const sentence = ready[index];
      if (sentence) this.stream.onSentence?.(sentence, index);
    }
    this.sentencesSent = Math.max(this.sentencesSent, ready.length);
  }
}

/** The fields before `reply`, closed off so they parse as an object. */
function parseLabels(prefix: string): { topics: string[]; acts: string[] } | null {
  try {
    const parsed = JSON.parse(`${prefix.replace(/,\s*$/, '')}}`) as { topics?: unknown; acts?: unknown };
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);
    return { topics: strings(parsed.topics), acts: strings(parsed.acts) };
  } catch {
    return null;
  }
}

/** Decode a JSON string that starts at `from` and may not be finished yet. */
export function readJsonString(json: string, from: number): { text: string; closed: boolean } {
  let text = '';
  for (let index = from; index < json.length; index += 1) {
    const char = json[index];
    if (char === '"') return { text, closed: true };
    if (char !== '\\') {
      text += char;
      continue;
    }
    const next = json[index + 1];
    if (next === undefined) break; // escape cut in half: wait for more
    if (next === 'u') {
      const hex = json.slice(index + 2, index + 6);
      if (hex.length < 4) break;
      text += String.fromCharCode(Number.parseInt(hex, 16));
      index += 5;
      continue;
    }
    text += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next === 'b' ? '\b' : next === 'f' ? '\f' : next;
    index += 1;
  }
  return { text, closed: false };
}
