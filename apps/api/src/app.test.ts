import { fileURLToPath } from 'node:url';
import { ExamList, HealthView, InstructorView, SessionView, SummaryView, TurnView } from '@vip/shared';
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
    const app = buildApp({ cases, speech: new NoSpeech(), listHiddenCases: true });
    const response = await app.inject({ url: '/api/cases' });
    expect(response.json().cases.find((c: { caseId: string }) => c.caseId === 'chest-pain-01').personas).toHaveLength(2);
    expect(response.body).not.toMatch(/statement|angina|migraine|minTrust|leakTerms|attribution/i);
  });

  it('hides unlisted cases from students but can still start them by id', async () => {
    const app = buildApp({ cases, speech: new NoSpeech() });
    const listed = (await app.inject({ url: '/api/cases' })).json().cases.map((c: { caseId: string }) => c.caseId);
    expect(listed).toEqual(['headache-primock-06']);
    const created = await app.inject({ method: 'POST', url: '/api/sessions', payload: { caseId: 'chest-pain-01', personaId: 'downplayer' } });
    expect(created.statusCode).toBe(201);
  });

  it('serves only the persona\'s own thinking sounds', async () => {
    const speech = new FakeSpeech();
    const app = buildApp({ cases, speech });
    const created = (await app.inject({ method: 'POST', url: '/api/sessions', payload: { caseId: 'headache-primock-06', personaId: 'elena' } })).json();
    expect(created.fillers).toBeGreaterThan(0);
    const first = await app.inject({ url: `/api/sessions/${created.sessionId}/fillers/0` });
    expect(first.statusCode).toBe(200);
    expect(first.headers['content-type']).toBe('audio/wav');
    expect(speech.spoken).toEqual(['Ummm...']);
    expect((await app.inject({ url: `/api/sessions/${created.sessionId}/fillers/99` })).statusCode).toBe(404);
    expect(speech.warmed).toContain('Hmmm...');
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

describe('exam mode api', () => {
  it('requires a candidate, returns a receipt instead of the summary, and lists results for the instructor', async () => {
    const app = buildApp({ cases, speech: new NoSpeech(), instructorKey: 'k' });
    const missing = await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'chest-pain-01', personaId: 'anxious', purpose: 'exam' }) });
    expect(missing.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/sessions',
      ...json({ caseId: 'chest-pain-01', personaId: 'anxious', purpose: 'exam', candidate: ' A-1042 ' }),
    });
    const session = SessionView.parse(created.json());
    expect(session.exam?.candidate).toBe('A-1042');
    const id = session.sessionId;

    await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('When did it start?') });
    expect((await app.inject({ method: 'POST', url: `/api/sessions/${id}/reset`, ...json({}) })).statusCode).toBe(403);

    const ended = await app.inject({ method: 'POST', url: `/api/sessions/${id}/end`, ...json({}) });
    expect(ended.json()).toMatchObject({ kind: 'exam_submitted', candidate: 'A-1042', timedOut: false, turns: 1 });
    expect(JSON.stringify(ended.json())).not.toMatch(/found|coverage|Since Tuesday/);
    expect((await app.inject({ url: `/api/sessions/${id}/summary` })).statusCode).toBe(403);

    expect((await app.inject({ url: '/api/instructor/exams' })).statusCode).toBe(401);
    const list = ExamList.parse((await app.inject({ url: '/api/instructor/exams', headers: { 'x-instructor-key': 'k' } })).json());
    expect(list.exams).toHaveLength(1);
    expect(list.exams[0]).toMatchObject({ candidate: 'A-1042', ended: true, coverage: { found: 1, total: 18 } });
  });

  it('keeps practice sessions out of the exam list and practice summaries unchanged', async () => {
    const { app, id } = await start();
    const ended = await app.inject({ method: 'POST', url: `/api/sessions/${id}/end`, ...json({}) });
    expect(SummaryView.parse(ended.json()).sessionId).toBe(id);
    expect(ExamList.parse((await app.inject({ url: '/api/instructor/exams' })).json()).exams).toEqual([]);
  });
});

describe('exam archive', () => {
  it('keeps finished exams across a restart and serves their instructor view', async () => {
    const { mkdtempSync, readdirSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { ExamArchive } = await import('./examArchive');
    const dir = mkdtempSync(join(tmpdir(), 'vip-exams-'));

    const first = buildApp({ cases, speech: new NoSpeech(), examArchive: new ExamArchive(dir) });
    const created = await first.inject({
      method: 'POST',
      url: '/api/sessions',
      ...json({ caseId: 'chest-pain-01', personaId: 'downplayer', purpose: 'exam', candidate: 'B-7' }),
    });
    const id = SessionView.parse(created.json()).sessionId;
    await first.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('When did it start?') });
    await first.inject({ method: 'POST', url: `/api/sessions/${id}/end`, ...json({}) });
    expect(readdirSync(dir)).toEqual([`${id}.json`]);

    // A broken file is skipped, not fatal.
    writeFileSync(join(dir, 'garbage.json'), '{ nope');
    const warnings: string[] = [];
    const restarted = buildApp({ cases, speech: new NoSpeech(), examArchive: new ExamArchive(dir, (m) => warnings.push(m)) });
    const list = ExamList.parse((await restarted.inject({ url: '/api/instructor/exams' })).json());
    expect(list.exams.map((item) => item.candidate)).toEqual(['B-7']);
    expect(warnings).toHaveLength(1);
    const view = InstructorView.parse((await restarted.inject({ url: `/api/instructor/sessions/${id}` })).json());
    expect(view.exam?.candidate).toBe('B-7');
    expect((await restarted.inject({ url: '/api/instructor/sessions/..%2F..%2Fetc' })).statusCode).toBe(404);
  });
});
