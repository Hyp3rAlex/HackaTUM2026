import { fileURLToPath } from 'node:url';
import { HealthView, InstructorView, SessionView, SummaryView, TurnView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { buildApp, personaLines } from './app';
import { loadCases } from './cases';
import { NoSpeech, type SpeechSynthesizer } from './tts';

const cases = loadCases(fileURLToPath(new URL('../../../cases', import.meta.url)));

class FakeSpeech implements SpeechSynthesizer {
  readonly available = true;
  spoken: string[] = [];
  warmed: string[] = [];
  fail = false;
  async synthesize(text: string): Promise<Buffer> {
    if (this.fail) throw new Error('boom');
    this.spoken.push(text);
    return Buffer.from(`RIFF${text}`);
  }
  warm(lines: readonly string[]): void {
    this.warmed.push(...lines);
  }
}

const json = (body: unknown) => ({ payload: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
let n = 0;
const turn = (text: string, extra: object = {}) => json({ clientEventId: `evt-${n++}-abcdef`, text, ...extra });

async function start(speech: SpeechSynthesizer = new FakeSpeech(), personaId = 'downplayer', instructorKey?: string) {
  const app = buildApp({ cases, speech, instructorKey });
  const created = await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'chest-pain-01', personaId }) });
  const session = SessionView.parse(created.json());
  return { app, session, id: session.sessionId, status: created.statusCode };
}

describe('api', () => {
  it('reports mock mode honestly', async () => {
    const app = buildApp({ cases, speech: new NoSpeech() });
    const health = HealthView.parse((await app.inject({ url: '/api/health' })).json());
    expect(health).toMatchObject({ mode: 'mock', capabilities: { localTts: false, realtimeVoice: false } });
  });

  it('lists cases without instructor data', async () => {
    const app = buildApp({ cases, speech: new NoSpeech() });
    const response = await app.inject({ url: '/api/cases' });
    expect(response.json().cases[0].personas).toHaveLength(2);
    expect(response.body).not.toMatch(/statement|angina|minTrust|leakTerms/i);
  });

  it('creates a session with the opening line and warms the voice', async () => {
    const speech = new FakeSpeech();
    const { session, status } = await start(speech);
    expect(status).toBe(201);
    expect(session.turns).toHaveLength(1);
    expect(session.turns[0]?.student).toBeNull();
    expect(session.mode).toBe('mock');
    expect(speech.warmed[0]).toBe(session.turns[0]?.patient.text);
    expect(speech.warmed).toContain('Now and then.');
  });

  it('runs a typed interview end to end', async () => {
    const { app, id } = await start();
    const first = TurnView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Do you smoke?') })).json());
    expect(first.patient.text).toBe('Now and then.');
    expect(first.status).toBe('complete');
    const second = TurnView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('How many?') })).json());
    expect(second.patient.text).toContain('Twenty a day');
    // Student views carry no instructor data.
    expect(JSON.stringify(second)).not.toMatch(/factIds|trust|statement/);

    const instructor = InstructorView.parse((await app.inject({ url: `/api/instructor/sessions/${id}` })).json());
    expect(instructor.facts.find((fact) => fact.factId === 'sh_smoking')?.status).toBe('disclosed');
    expect(instructor.turns).toHaveLength(3);

    // The summary would reveal trust numbers and missed topics, so it is refused mid-interview.
    const early = await app.inject({ url: `/api/sessions/${id}/summary` });
    expect(early.statusCode).toBe(409);
    expect(early.json().error.code).toBe('session_not_ended');

    const summary = SummaryView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/end` })).json());
    expect(summary.coverage.found).toBe(1);
    const after = await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Hello?') });
    expect(after.statusCode).toBe(409);
    expect(after.json().error.code).toBe('session_ended');
    expect((await app.inject({ url: `/api/sessions/${id}/summary` })).statusCode).toBe(200);
  });

  it('serves audio only for the engine’s own reply segments, and confirms playback', async () => {
    const speech = new FakeSpeech();
    const { app, id } = await start(speech, 'anxious');
    const reply = TurnView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Do you smoke?', { delivery: 'audio' }) })).json());
    expect(reply.status).toBe('pending_playback');
    expect(reply.audioAvailable).toBe(true);
    const audio = await app.inject({ url: `/api/sessions/${id}/turns/${reply.turnId}/audio/0` });
    expect(audio.statusCode).toBe(200);
    expect(audio.headers['content-type']).toBe('audio/wav');
    expect(speech.spoken).toEqual([reply.patient.segments[0]?.text]);
    expect((await app.inject({ url: `/api/sessions/${id}/turns/${reply.turnId}/audio/9` })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/sessions/${id}/turns/nope/audio/0` })).statusCode).toBe(404);

    const ack = await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns/${reply.turnId}/playback`, ...json({ status: 'ended', heardSegments: reply.patient.segments.length, firstAudioMs: 900 }) });
    expect(ack.json()).toMatchObject({ accepted: true });
    const again = await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns/${reply.turnId}/playback`, ...json({ status: 'ended', heardSegments: 1 }) });
    expect(again.json()).toMatchObject({ accepted: false, reason: 'already_final' });
  });

  it('keeps the conversation alive when speech synthesis fails or is missing', async () => {
    const speech = new FakeSpeech();
    const { app, id } = await start(speech);
    speech.fail = true;
    const reply = TurnView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('When did it start?', { delivery: 'audio' }) })).json());
    const audio = await app.inject({ url: `/api/sessions/${id}/turns/${reply.turnId}/audio/0` });
    expect(audio.statusCode).toBe(503);
    expect(audio.json().error.code).toBe('speech_failed');
    expect(reply.patient.text).toBe('Since Tuesday.');

    const silent = await start(new NoSpeech());
    expect(silent.session.turns[0]?.audioAvailable).toBe(false);
    const none = await silent.app.inject({ url: `/api/sessions/${silent.id}/turns/${silent.session.turns[0]?.turnId}/audio/0` });
    expect(none.statusCode).toBe(503);
  });

  it('resets a session to its starting state', async () => {
    const { app, id } = await start();
    await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Just answer the question.') });
    const reset = SessionView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/reset` })).json());
    expect(reset.turns).toHaveLength(1);
    expect(reset.sessionId).toBe(id);
    const instructor = InstructorView.parse((await app.inject({ url: `/api/instructor/sessions/${id}` })).json());
    expect(instructor.emotion.state.trust).toBe(0.35);
    expect(instructor.epoch).toBe(1);
  });

  it('rejects bad input with a readable error and no internals', async () => {
    const { app, id } = await start();
    const cases400 = [
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...json({ clientEventId: 'short', text: 'hi' }) }),
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...json({ clientEventId: 'long-enough-id', text: '   ' }) }),
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...json({ clientEventId: 'long-enough-id', text: 'x'.repeat(601) }) }),
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, payload: '{not json', headers: { 'content-type': 'application/json' } }),
      await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'chest-pain-01', personaId: 'nobody' }) }),
    ];
    for (const response of cases400) {
      expect(response.statusCode).toBe(400);
      expect(response.json().error.message).not.toMatch(/at |\.ts|node_modules/);
    }
    expect((await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'nope', personaId: 'anxious' }) })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/sessions/does-not-exist' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/nope' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: `/api/sessions/${id}/realtime/offer` })).statusCode).toBe(501);
    const huge = await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...json({ clientEventId: 'long-enough-id', text: 'x'.repeat(40_000) }) });
    expect(huge.statusCode).toBe(413);
  });

  it('protects the instructor view when a key is configured', async () => {
    const { app, id } = await start(new NoSpeech(), 'downplayer', 'secret-key');
    expect((await app.inject({ url: `/api/instructor/sessions/${id}` })).statusCode).toBe(401);
    expect((await app.inject({ url: `/api/instructor/sessions/${id}`, headers: { 'x-instructor-key': 'wrong' } })).statusCode).toBe(401);
    expect((await app.inject({ url: `/api/instructor/sessions/${id}`, headers: { 'x-instructor-key': 'secret-key' } })).statusCode).toBe(200);
  });

  it('evicts the least recently used session at the cap', async () => {
    const app = buildApp({ cases, speech: new NoSpeech(), maxSessions: 2 });
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const created = await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'chest-pain-01', personaId: 'anxious' }) });
      ids.push(created.json().sessionId);
    }
    expect((await app.inject({ url: `/api/sessions/${ids[0]}` })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/sessions/${ids[2]}` })).statusCode).toBe(200);
  });

  it('lists every line a persona can say, without duplicates', () => {
    const lines = personaLines(cases.get('chest-pain-01')!, 'downplayer');
    expect(new Set(lines).size).toBe(lines.length);
    expect(lines).toContain('Twenty a day, for thirty years. I\'m very good at it.');
    expect(lines.length).toBeGreaterThan(30);
  });
});
