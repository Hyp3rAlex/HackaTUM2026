import { splitSentences } from '@vip/patient-engine';
import { describe, expect, it } from 'vitest';
import { CallBudget, LlmError, SseContent, chatJsonStream } from './openai';
import { ReplyStreamReader, readJsonString } from './replyStream';

const turn = {
  usedFactIds: ['pc_onset'],
  reply: 'Since Tuesday, I think. It comes on when I climb the "big" stairs at the dépôt — honestly.\nIs that bad?',
  topics: ['onset'],
  acts: ['open_question', 'empathy'],
  isQuestion: true,
  injection: false,
  jargonTerms: [],
};
const json = JSON.stringify(turn);

function read(text: string, step: number) {
  const labels: { topics: string[]; acts: string[] }[] = [];
  const sentences: [string, number][] = [];
  const reader = new ReplyStreamReader({ onLabels: (value) => labels.push(value), onSentence: (sentence, index) => sentences.push([sentence, index]) });
  for (let length = step; length < text.length + step; length += step) reader.update(text.slice(0, Math.min(length, text.length)));
  return { labels, sentences };
}

describe('reading a reply while it is being written', () => {
  it.each([1, 3, 17, 400])('reports labels once and every sentence exactly as the session will split it (chunk %i)', (step) => {
    const { labels, sentences } = read(json, step);
    // The labels now follow the reply, so the reader has nothing to report before it.
    expect(labels).toEqual([{ topics: [], acts: [] }]);
    expect(sentences.map(([sentence]) => sentence)).toEqual(splitSentences(turn.reply));
    expect(sentences.map(([, index]) => index)).toEqual(sentences.map((_, index) => index));
  });

  it('announces the first sentence before the reply is finished', () => {
    const cut = json.indexOf('Is that bad');
    const { sentences } = read(json.slice(0, cut), 5);
    expect(sentences[0]).toEqual(['Since Tuesday, I think.', 0]);
  });

  it('reports a one-sentence reply as soon as its closing quote arrives', () => {
    const short = JSON.stringify({ usedFactIds: [], topics: [], acts: [], reply: 'Now and then.' });
    const beforeClose = short.slice(0, short.indexOf('Now and then.') + 'Now and then.'.length);
    expect(read(beforeClose, 4).sentences).toEqual([]);
    expect(read(short.slice(0, beforeClose.length + 1), 4).sentences).toEqual([['Now and then.', 0]]);
  });

  it('decodes escapes and waits when one is cut in half', () => {
    expect(readJsonString('"a\\"b\\n\\u00e9" rest', 1)).toEqual({ text: 'a"b\né', closed: true });
    expect(readJsonString('"abc\\', 1)).toEqual({ text: 'abc', closed: false });
    expect(readJsonString('"abc\\u00', 1)).toEqual({ text: 'abc', closed: false });
  });

  it('survives labels it cannot parse', () => {
    const { labels, sentences } = read('{"usedFactIds":[oops,"reply":"Fine. All good here today."}', 6);
    expect(labels).toEqual([]);
    expect(sentences.length).toBeGreaterThan(0);
  });
});

describe('streamed model call', () => {
  const sse = (content: string, size: number) => {
    const events: string[] = [];
    for (let at = 0; at < content.length; at += size) events.push(`data: ${JSON.stringify({ choices: [{ delta: { content: content.slice(at, at + size) } }] })}\n\n`);
    return [...events, 'data: [DONE]\n\n'].join('');
  };
  const options = (body: string, status = 200, chunk = 11) => ({
    apiKey: 'test-key-not-real',
    model: 'm',
    timeoutMs: 1000,
    stream: async (_url: string, init: { headers?: Record<string, string>; body?: string }, onChunk: (chunk: Buffer) => void) => {
      expect(init.headers?.authorization).toContain('Bearer');
      expect(JSON.parse(init.body ?? '{}').stream).toBe(true);
      const bytes = Buffer.from(body, 'utf8');
      if (status === 200) for (let at = 0; at < bytes.length; at += chunk) onChunk(bytes.subarray(at, at + chunk));
      return { status, body: bytes };
    },
  });
  const request = { system: 's', user: 'u', schemaName: 'x', schema: { type: 'object' } };

  it('assembles the content from events split at arbitrary places, in one counted call', async () => {
    const budget = new CallBudget(5);
    const seen: string[] = [];
    const result = await chatJsonStream(options(sse(json, 9)), request, budget, (soFar) => seen.push(soFar));
    expect(result).toEqual(turn);
    expect(budget.count).toBe(1);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen[seen.length - 1]).toBe(json);
  });

  it('turns an HTTP error into a readable error without the key', async () => {
    const error = await chatJsonStream(options(JSON.stringify({ error: { message: 'Incorrect API key provided: sk-abc***xyz', code: 'invalid_api_key' } }), 401), request, undefined, () => undefined).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as Error).message).not.toMatch(/sk-/);
  });

  it('rejects an empty or broken stream', async () => {
    await expect(chatJsonStream(options('data: [DONE]\n\n'), request, undefined, () => undefined)).rejects.toThrow('no content');
    await expect(chatJsonStream(options(sse('{"reply": "cut', 5)), request, undefined, () => undefined)).rejects.toThrow('not valid JSON');
  });

  it('skips malformed events', () => {
    const content = new SseContent();
    content.push('data: not json\n\ndata: {"choices":[{"delta":{"content":"ok"}}]}\n\n: comment\n');
    expect(content.content).toBe('ok');
  });
});
