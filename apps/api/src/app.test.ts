import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CaseSummaryView, ExamList, HealthView, InstructorRunList, InstructorView, RunList, SessionView, SummaryView, TurnView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { buildApp, personaLines } from './app';
import { loadCases } from './cases';
import { RunArchive } from './runArchive';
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
    expect(health.exam).toEqual({ durationSec: 600 });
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
    expect(listed).toEqual(['breathless-primock-01', 'fatigue-primock-09', 'headache-primock-06', 'headache-primock-06b-daniela', 'headache-primock-06c-lucia', 'tummy-primock-05']);
    const created = await app.inject({ method: 'POST', url: '/api/sessions', payload: { caseId: 'chest-pain-01', personaId: 'downplayer' } });
    expect(created.statusCode).toBe(201);
  });

  it('lists one personality per patient with its difficulty, and links patients with the same history', async () => {
    const app = buildApp({ cases, speech: new NoSpeech() });
    const listed: CaseSummaryView[] = (await app.inject({ url: '/api/cases' })).json().cases;
    const choices = listed.flatMap((item) => item.personas.map((persona) => [item.patient.name, persona.id, persona.difficulty]));
    expect(choices).toEqual([
      ['Viktor Hartmann', 'stoic', 'hard'],
      ['Ben Hartmann', 'fixer', 'easy'],
      ['Elena Ruiz', 'elena', 'easy'],
      ['Daniela Weber', 'challenger', 'hard'],
      ['Lucia Ferri', 'rambler', 'medium'],
      ['Paulo Mendes', 'embarrassed', 'medium'],
    ]);
    expect(new Set(listed.map((item) => item.historyId))).toEqual(new Set(['breathless-primock-01', 'fatigue-primock-09', 'headache-primock-06', 'tummy-primock-05']));
    // The setup screen tells its cards apart by personality id.
    const ids = [...cases.values()].flatMap((item) => item.data.interview.personas.map((persona) => persona.id));
    expect(new Set(ids).size).toBe(ids.length);
    // The hidden minimizer can still be started.
    const created = await app.inject({ method: 'POST', url: '/api/sessions', payload: { caseId: 'headache-primock-06', personaId: 'minimizer' } });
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

  describe('run history', () => {
    const LEARNER = 'learner-aaaa-1111';
    const OTHER = 'learner-bbbb-2222';
    const note = { id: 'n1', title: 'Smoking', text: 'says now and then', color: 'yellow', x: 10, y: 12 };

    async function setup() {
      const dir = mkdtempSync(join(tmpdir(), 'vip-runs-'));
      const runArchive = new RunArchive(dir);
      const app = buildApp({ cases, speech: new NoSpeech(), runArchive, examDurationMs: 60_000 });
      const create = async (learnerId: string | undefined, extra: object = {}) =>
        (await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'chest-pain-01', personaId: 'anxious', learnerId, ...extra }) })).json().sessionId as string;
      const history = async (learnerId: string) => RunList.parse((await app.inject({ url: '/api/history', headers: { 'x-learner-id': learnerId } })).json()).runs;
      return { app, dir, runArchive, create, history };
    }

    const symptom = { id: 's1', label: 'Middle of the chest: feeling of pressure', detail: 'Patient told me' };

    it('keeps a finished practice run with notes, documented symptoms and the heard transcript, per learner', async () => {
      const { app, dir, create, history } = await setup();
      const id = await create(LEARNER);
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Do you smoke?') });
      expect(await history(LEARNER)).toEqual([]);
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/end`, ...json({ notes: [note], symptoms: [symptom] }) });

      const [run] = await history(LEARNER);
      expect(run).toMatchObject({ kind: 'practice', id, caseId: 'chest-pain-01', personaId: 'anxious', patientName: 'Klaus Becker', notes: [note], symptoms: [symptom] });
      if (run?.kind !== 'practice') throw new Error('expected a practice run');
      expect(run.summary.coverage.found).toBe(1);
      expect(run.transcript.map((line) => line.role)).toEqual(['patient', 'student', 'patient']);
      expect(run.transcript[1]?.text).toBe('Do you smoke?');
      // Another learner sees nothing, and the learner view carries no instructor data.
      expect(await history(OTHER)).toEqual([]);
      expect(JSON.stringify(run)).not.toMatch(/expectedDiagnosis|minTrust|"statement"|factId/);

      // A new server instance on the same directory still has it.
      const restarted = buildApp({ cases, speech: new NoSpeech(), runArchive: new RunArchive(dir) });
      const again = RunList.parse((await restarted.inject({ url: '/api/history', headers: { 'x-learner-id': LEARNER } })).json()).runs;
      expect(again.map((item) => item.id)).toEqual([id]);
    });

    it('stores an exam as a receipt only, and never its results', async () => {
      const { app, create, history } = await setup();
      const id = await create(LEARNER, { purpose: 'exam', candidate: 'A-1042' });
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Do you smoke?') });
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/end`, ...json({}) });
      const [run] = await history(LEARNER);
      expect(run).toMatchObject({ kind: 'exam', id, receipt: { candidate: 'A-1042', turns: 1 } });
      expect(JSON.stringify(run)).not.toMatch(/coverage|summary|transcript|Twenty a day/);

      const list = InstructorRunList.parse((await app.inject({ url: '/api/instructor/runs' })).json()).runs;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ kind: 'exam', candidate: 'A-1042', learner: LEARNER.slice(0, 8), turns: 1, coverage: { found: 1 } });
      expect(list[0]).toMatchObject({ caseId: 'chest-pain-01', personaId: 'anxious' });
      // The full record is for the instructor only, and an unknown id is a plain 404.
      const detail = await app.inject({ url: `/api/instructor/runs/${id}` });
      expect(detail.json().run).toMatchObject({ kind: 'exam', id });
      expect((await app.inject({ url: '/api/instructor/runs/nope' })).statusCode).toBe(404);
    });

    it('does not store runs without a learner id, and rejects bad ids and oversized notes', async () => {
      const { app, runArchive, create } = await setup();
      const id = await create(undefined);
      await app.inject({ method: 'POST', url: `/api/sessions/${id}/end` });
      expect(runArchive.listAll()).toEqual([]);

      expect((await app.inject({ url: '/api/history' })).statusCode).toBe(400);
      expect((await app.inject({ url: '/api/history', headers: { 'x-learner-id': '../../etc' } })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: '/api/sessions', ...json({ caseId: 'chest-pain-01', personaId: 'anxious', learnerId: '../x' }) })).statusCode).toBe(400);
      const second = await create(LEARNER);
      const tooMany = Array.from({ length: 51 }, (_, index) => ({ ...note, id: `n${index}` }));
      expect((await app.inject({ method: 'POST', url: `/api/sessions/${second}/end`, ...json({ notes: tooMany }) })).statusCode).toBe(400);
    });

    it('clears practice runs for one learner but keeps exam records', async () => {
      const { app, create, history } = await setup();
      const practice = await create(LEARNER);
      await app.inject({ method: 'POST', url: `/api/sessions/${practice}/end`, ...json({}) });
      const exam = await create(LEARNER, { purpose: 'exam', candidate: 'A-1' });
      await app.inject({ method: 'POST', url: `/api/sessions/${exam}/end`, ...json({}) });
      const others = await create(OTHER);
      await app.inject({ method: 'POST', url: `/api/sessions/${others}/end`, ...json({}) });

      const cleared = await app.inject({ method: 'DELETE', url: '/api/history', headers: { 'x-learner-id': LEARNER } });
      expect(cleared.json()).toEqual({ removed: 1 });
      expect((await history(LEARNER)).map((run) => run.kind)).toEqual(['exam']);
      expect(await history(OTHER)).toHaveLength(1);
    });

    it('requires the instructor key for the list of all runs', async () => {
      const app = buildApp({ cases, speech: new NoSpeech(), instructorKey: 'secret-key', runArchive: new RunArchive(mkdtempSync(join(tmpdir(), 'vip-runs-'))) });
      expect((await app.inject({ url: '/api/instructor/runs' })).statusCode).toBe(401);
      expect((await app.inject({ url: '/api/instructor/runs', headers: { 'x-instructor-key': 'secret-key' } })).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/instructor/runs/anything' })).statusCode).toBe(401);
    });
  });

  it('streams a reply segment as raw PCM when the voice can stream', async () => {
    class StreamingSpeech extends FakeSpeech {
      streamed: string[] = [];
      stream(text: string) {
        this.streamed.push(text);
        const fail = this.fail;
        async function* chunks() {
          if (fail) throw new Error('boom');
          yield Buffer.from([1, 0, 2, 0]);
          yield Buffer.from([3, 0]);
        }
        return { sampleRate: 24000, chunks: chunks() };
      }
    }
    const speech = new StreamingSpeech();
    const { app, id } = await start(speech, 'anxious');
    const health = HealthView.parse((await app.inject({ url: '/api/health' })).json());
    expect(health.capabilities.streamingVoice).toBe(true);

    const reply = TurnView.parse((await app.inject({ method: 'POST', url: `/api/sessions/${id}/turns`, ...turn('Do you smoke?', { delivery: 'audio' }) })).json());
    const audio = await app.inject({ url: `/api/sessions/${id}/turns/${reply.turnId}/audio/0?format=pcm` });
    expect(audio.statusCode).toBe(200);
    expect(audio.headers['content-type']).toBe('audio/pcm');
    expect(audio.headers['x-sample-rate']).toBe('24000');
    expect([...audio.rawPayload]).toEqual([1, 0, 2, 0, 3, 0]);
    expect(speech.streamed).toEqual([reply.patient.segments[0]?.text]);
    // Without the query the same endpoint still serves a complete WAV file.
    expect((await app.inject({ url: `/api/sessions/${id}/turns/${reply.turnId}/audio/0` })).headers['content-type']).toBe('audio/wav');

    // A voice that fails before any sound is an error the client can fall back from.
    speech.fail = true;
    const failed = await app.inject({ url: `/api/sessions/${id}/turns/${reply.turnId}/audio/0?format=pcm` });
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error.code).toBe('speech_failed');
  });

  it('does not advertise streaming for a voice that cannot stream', async () => {
    const app = buildApp({ cases, speech: new FakeSpeech() });
    expect(HealthView.parse((await app.inject({ url: '/api/health' })).json()).capabilities.streamingVoice).toBe(false);
  });
});
