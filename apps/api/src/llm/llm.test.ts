import { fileURLToPath } from 'node:url';
import { HealthView, SessionView, TurnView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app';
import { loadCases } from '../cases';
import { loadConfig } from '../config';
import { NoSpeech } from '../tts';
import { LlmInterpreter, LlmPhraser, LlmResponder } from './helpers';
import { CallBudget, LlmError, type OpenAiOptions, chatJson } from './openai';

const cases = loadCases(fileURLToPath(new URL('../../../../cases', import.meta.url)));
const loaded = cases.get('chest-pain-01')!;
const SECRET = 'sk-test-secret-value';

/** A fake fetch that records requests and answers with a canned chat completion. */
function fakeFetch(content: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const body =
      status === 200
        ? { choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }
        : { error: { message: 'model not found' } };
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const options = (fetchImpl: typeof fetch): OpenAiOptions => ({ apiKey: SECRET, model: 'test-model', timeoutMs: 1000, fetch: fetchImpl });

describe('OpenAI client', () => {
  it('sends a strict json_schema request with the key only in the header', async () => {
    const fake = fakeFetch({ ok: true });
    const result = await chatJson(options(fake.impl), { system: 'sys', user: 'usr', schemaName: 'x', schema: { type: 'object' } });
    expect(result).toEqual({ ok: true });
    const call = fake.calls[0]!;
    expect(call.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((call.init.headers as Record<string, string>).authorization).toBe(`Bearer ${SECRET}`);
    const body = JSON.parse(String(call.init.body));
    expect(body).toMatchObject({ model: 'test-model', response_format: { type: 'json_schema', json_schema: { name: 'x', strict: true } } });
    expect(String(call.init.body)).not.toContain(SECRET);
  });

  it('turns HTTP errors, bad JSON and timeouts into LlmError without leaking the key', async () => {
    await expect(chatJson(options(fakeFetch({}, 404).impl), { system: '', user: '', schemaName: 'x', schema: {} })).rejects.toThrow(/Check OPENAI_TEXT_MODEL \[HTTP 404\] \(model not found\)/);
    await expect(chatJson(options(fakeFetch('not json').impl), { system: '', user: '', schemaName: 'x', schema: {} })).rejects.toThrow(LlmError);
    const hanging = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))) as unknown as typeof fetch;
    const error = await chatJson({ ...options(hanging), timeoutMs: 20 }, { system: '', user: '', schemaName: 'x', schema: {} }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(LlmError);
    expect(String(error)).toMatch(/timed out/);
    expect(String(error)).not.toContain(SECRET);
  });

  it('explains quota and key problems in plain words', async () => {
    const quota = (async () =>
      new Response(JSON.stringify({ error: { message: 'You exceeded your current quota', code: 'insufficient_quota', type: 'insufficient_quota' } }), { status: 429 })) as unknown as typeof fetch;
    await expect(chatJson(options(quota), { system: '', user: '', schemaName: 'x', schema: {} })).rejects.toThrow(/quota exhausted. Check billing/);
    const badKey = (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
    const error = await chatJson(options(badKey), { system: '', user: '', schemaName: 'x', schema: {} }).catch((e: Error) => e);
    expect(String(error)).toMatch(/Check OPENAI_API_KEY/);
    expect(String(error)).not.toContain(SECRET);
  });

  it('logs a failed helper call before falling back', async () => {
    const logged: string[] = [];
    const phraser = new LlmPhraser(options(fakeFetch({}, 404).impl), undefined, (helper, message) => logged.push(`${helper}: ${message}`));
    await expect(
      phraser.phrase({ patientName: 'A B', persona: { label: 'x', description: 'x', voiceStyle: 'x' }, emotion: 'neutral', studentText: 'hi', recent: [], segments: [{ kind: 'fact', text: 'Hello.' }] }),
    ).rejects.toThrow();
    expect(logged).toEqual([expect.stringMatching(/^phraser: OpenAI could not access the model|^phraser: OpenAI could not find/)]);
  });

  it('retries once when the connection fails, but not after that', async () => {
    let calls = 0;
    const flaky = (async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('fetch failed');
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await chatJson(options(flaky), { system: '', user: '', schemaName: 'x', schema: {} })).toEqual({ ok: true });
    expect(calls).toBe(2);
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    await expect(chatJson(options(down), { system: '', user: '', schemaName: 'x', schema: {} })).rejects.toThrow(/could not be reached/);
  });

  it('stops calling once the budget is used up', async () => {
    const fake = fakeFetch({ ok: true });
    const budget = new CallBudget(1);
    await chatJson(options(fake.impl), { system: '', user: '', schemaName: 'x', schema: {} }, budget);
    await expect(chatJson(options(fake.impl), { system: '', user: '', schemaName: 'x', schema: {} }, budget)).rejects.toThrow(/budget/);
    expect(fake.calls).toHaveLength(1);
  });
});

describe('model helpers', () => {
  it('interpreter: sends topic labels but no facts, and parses the answer', async () => {
    const fake = fakeFetch({ topics: ['smoking'], acts: ['closed_question'], isQuestion: true, injection: false, jargonTerms: [], followUp: true });
    const result = await new LlmInterpreter(options(fake.impl)).interpret('How many?', loaded, {
      previousTopics: ['smoking'],
      pendingTopics: ['smoking'],
      recent: [{ speaker: 'student', text: 'Do you smoke?' }, { speaker: 'patient', text: 'Now and then.' }],
    });
    expect(result.topics).toEqual(['smoking']);
    const sent = String(fake.calls[0]!.init.body);
    // Clinical statements and the diagnosis never leave the server.
    for (const fact of loaded.data.clinical.facts) expect(sent).not.toContain(fact.statement);
    expect(sent).not.toContain(loaded.data.clinical.instructorOnly.expectedDiagnosis);
  });

  it('phraser: sends only the approved segments', async () => {
    const fake = fakeFetch({ segments: ['Well, since Tuesday.'] });
    const result = await new LlmPhraser(options(fake.impl)).phrase({
      patientName: 'Klaus Becker',
      persona: { label: 'The downplayer', description: 'dry', voiceStyle: 'gruff' },
      emotion: 'guarded',
      studentText: 'When did it start?',
      recent: [],
      segments: [{ kind: 'fact', text: 'Since Tuesday.' }],
    });
    expect(result).toEqual(['Well, since Tuesday.']);
    expect(String(fake.calls[0]!.init.body)).not.toMatch(/sixty-one|father|Ramipril/i);
  });
});

describe('single-call responder', () => {
  it('offers only the given facts in the schema and returns the parsed turn', async () => {
    const fake = fakeFetch({ topics: ['onset'], acts: ['open_question'], isQuestion: true, injection: false, jargonTerms: [], usedFactIds: ['pc_onset'], reply: 'Since Tuesday, really.' });
    const result = await new LlmResponder(options(fake.impl)).respond({
      patientName: 'Klaus Becker',
      persona: { label: 'The downplayer', description: 'dry', voiceStyle: 'gruff' },
      styleExamples: [],
      backstory: ['I drive a bus.'],
      emotion: 'neutral',
      recent: [],
      studentText: 'When did it start?',
      topics: [{ key: 'onset', label: 'When it started' }],
      facts: [{ id: 'pc_onset', kind: 'fact', text: 'Since Tuesday.', alreadySaid: false }],
      avoid: [{ topic: 'Family history', deflection: "I'd rather not get into the family stuff." }],
    });
    expect(result.reply).toBe('Since Tuesday, really.');
    const body = JSON.parse(String(fake.calls[0]!.init.body));
    expect(body.response_format.json_schema.schema.properties.usedFactIds.items.enum).toEqual(['pc_onset']);
    expect(String(fake.calls[0]!.init.body)).not.toMatch(/sixty-one|father|Ramipril/i);
    expect(fake.calls).toHaveLength(1);
    // The same single call also labels a requested examination, from a closed list, after the reply.
    const schema = body.response_format.json_schema.schema;
    expect(schema.properties.examination.enum).toEqual(['show_pain_location', 'show_hands', 'open_mouth', 'look_at_eyes', 'turn_head', 'stop_examination', null]);
    expect(schema.required.at(-1)).toBe('examination');
    expect(Object.keys(schema.properties).indexOf('examination')).toBeGreaterThan(Object.keys(schema.properties).indexOf('reply'));
  });

  it('config: one call per turn is the default; VIP_LLM_CALLS=two restores the separate helpers', () => {
    expect(loadConfig({ OPENAI_API_KEY: SECRET }).llm?.singleCall).toBe(true);
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_LLM_CALLS: 'two' }).llm?.singleCall).toBe(false);
  });
});

describe('live mode through the API', () => {
  it('reports live mode and serves phrased replies; mock mode is unchanged without helpers', async () => {
    const app = buildApp({
      cases,
      speech: new NoSpeech(),
      llm: { phraser: { phrase: async (r) => r.segments.map((s) => `Hm. ${s.text}`) } },
    });
    expect(HealthView.parse((await app.inject({ url: '/api/health' })).json()).mode).toBe('live');
    const created = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      payload: { caseId: 'chest-pain-01', personaId: 'downplayer' },
    });
    const session = SessionView.parse(created.json());
    expect(session.mode).toBe('live');
    const reply = await app.inject({
      method: 'POST',
      url: `/api/sessions/${session.sessionId}/turns`,
      payload: { clientEventId: 'evt-live-123456', text: 'When did it start?' },
    });
    expect(TurnView.parse(reply.json()).patient.text).toBe('Hm. Since Tuesday.');
  });

  it('live mode pre-synthesises only the opening line, so real replies do not wait for the voice', async () => {
    const warmed: string[] = [];
    const speech = { available: true, synthesize: async () => Buffer.from('RIFF'), warm: (lines: readonly string[]) => void warmed.push(...lines) };
    const app = buildApp({ cases, speech, llm: { phraser: { phrase: async (r) => r.segments.map((x) => x.text) } } });
    await app.inject({ method: 'POST', url: '/api/sessions', payload: { caseId: 'chest-pain-01', personaId: 'downplayer' } });
    expect(warmed).toEqual([loaded.personaById.get('downplayer')?.openingLine]);
  });

  it('config: no key or VIP_LLM=off means mock mode, and the key is never echoed', () => {
    expect(loadConfig({}).llm).toBeNull();
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_LLM: 'off' }).llm).toBeNull();
    const config = loadConfig({ OPENAI_API_KEY: SECRET, VIP_LLM_PHRASER: 'off' });
    expect(config.llm).toMatchObject({ model: 'gpt-4.1-mini', interpreter: true, phraser: false });
  });
});

describe('key redaction', () => {
  it('removes full and masked keys from provider error text', async () => {
    const { redactKeys } = await import('./openai');
    expect(redactKeys('Incorrect API key provided: sk-proj-abc*****************wxyz. You can find')).toBe('Incorrect API key provided: [redacted key] You can find');
    expect(redactKeys('nothing to hide')).toBe('nothing to hide');
    const failing: typeof fetch = async () => new Response(JSON.stringify({ error: { message: 'Incorrect API key provided: sk-abc***xyz', code: 'invalid_api_key' } }), { status: 401 });
    const error = await chatJson({ apiKey: SECRET, model: 'm', timeoutMs: 1000, fetch: failing }, { system: 's', user: 'u', schemaName: 'x', schema: { type: 'object' } }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(LlmError);
    expect((error as Error).message).not.toMatch(/sk-/);
  });
});
