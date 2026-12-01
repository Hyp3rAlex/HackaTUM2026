import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { type LoadedCase, PatientSession, SessionError, type TurnHelpers, layFor, toCaseSummaryView } from '@vip/patient-engine';
import {
  type ApiError,
  CreateSessionRequest,
  type EmotionLabel,
  EndSessionRequest,
  type EndSessionResponse,
  type ExamList,
  type HealthView,
  type InstructorRunDetail,
  type InstructorRunItem,
  type InstructorRunList,
  LearnerId,
  PlaybackReport,
  type RunList,
  type RunRecord,
  type DocumentedSymptom,
  type StickyNote,
  SubmitTurnRequest,
  type TranscriptLine,
} from '@vip/shared';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import type { ExamArchive } from './examArchive';
import type { RunArchive, StoredRun } from './runArchive';
import { SessionStore } from './sessionStore';
import type { SpeechContext, SpeechSynthesizer } from './tts';

export const VERSION = '0.1.0';

export interface AppDeps {
  cases: Map<string, LoadedCase>;
  /** Also list cases marked `listed: false`. They can always be started by id. */
  listHiddenCases?: boolean;
  speech: SpeechSynthesizer;
  instructorKey?: string;
  /** Model helpers for live mode. Absent = deterministic mock mode. */
  llm?: TurnHelpers & { describe?: () => string };
  maxSessions?: number;
  sessionTtlMs?: number;
  /** Exam length. Default 10 minutes. */
  examDurationMs?: number;
  /** Where finished exams are kept across restarts. Without it, results live in memory only. */
  examArchive?: ExamArchive;
  /** False keeps the voice from starting on a reply's first sentence before the reply is complete. */
  speechHeadStart?: boolean;
  /** Finished practice and exam runs per learner. Without it there is no server-side history. */
  runArchive?: RunArchive;
  logger?: boolean;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Thinking sounds are drawn out ("ummm..."): spoken 20% slower than the persona's normal speed. */
export function fillerSpeed(speed: number): number {
  return Math.round(speed * 0.8 * 100) / 100;
}

/** Voice details for a cloud voice: the persona's voice name and style, and the current mood. */
function speechContext(voice: PatientSession['voice'], mood: SpeechContext['mood']): SpeechContext {
  return { realtimeVoice: voice.realtime, style: voice.style, mood };
}

/** Every line a persona can say, so the mock voice can be synthesized ahead of the question. */
export function personaLines(loaded: LoadedCase, personaId: string): string[] {
  const persona = loaded.personaById.get(personaId);
  if (!persona) return [];
  const { rules, biography } = loaded.data.interview;
  const lines = [
    persona.openingLine,
    ...rules.flatMap((rule) => [
      layFor(rule.vague, personaId),
      layFor(rule.lay, personaId),
      layFor(rule.deflection, personaId),
      layFor(rule.repeat, personaId),
    ]),
    ...biography.map((item) => layFor(item.lay, personaId)),
    ...persona.unknownReplies,
    ...persona.clarifyReplies,
    ...persona.acknowledgements,
    ...persona.greetingReplies,
    ...persona.injectionReplies,
    ...persona.asides.flatMap((aside) => aside.lines),
  ];
  return [...new Set(lines.filter((line): line is string => typeof line === 'string' && line.length > 0))];
}

function sameKey(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 16 * 1024 });
  const live = Boolean(deps.llm?.responder || deps.llm?.interpreter || deps.llm?.phraser);
  const helpers: TurnHelpers = live ? { responder: deps.llm?.responder, interpreter: deps.llm?.interpreter, phraser: deps.llm?.phraser } : {};
  const store = new SessionStore(deps.maxSessions ?? 50, deps.sessionTtlMs ?? 2 * 60 * 60 * 1000);

  /** Store a finished exam. A failing disk must never break the consultation itself. */
  const archive = (session: PatientSession) => {
    if (!session.isEnded) return;
    saveRun(session);
    if (!deps.examArchive || !session.isExam) return;
    try {
      deps.examArchive.save(session.toExamListItem(), session.toInstructorView());
    } catch (error) {
      app.log.error(error);
    }
  };

  /** Which anonymous learner started a session, and the notes and symptoms they handed in when it ended. */
  const learners = new Map<string, string>();
  const notesBySession = new Map<string, StickyNote[]>();
  const symptomsBySession = new Map<string, DocumentedSymptom[]>();
  const endedAtBySession = new Map<string, string>();
  /** The mood a reply's first sentence was sent to the voice in, keyed by session and sentence. */
  const headStartMood = new Map<string, EmotionLabel>();
  /** These maps only ever hold a few strings per session, but a long-running server still bounds them. */
  const remember = <V>(map: Map<string, V>, key: string, value: V) => {
    if (map.size >= 2000) map.delete(map.keys().next().value as string);
    map.set(key, value);
  };

  /** Keep the finished run for the learner's history. Safe to call again: it rewrites the same file. */
  const saveRun = (session: PatientSession) => {
    const learnerId = learners.get(session.sessionId);
    if (!deps.runArchive || !learnerId) return;
    try {
      const view = session.toInstructorView();
      const notes = notesBySession.get(session.sessionId) ?? [];
      // Fixed at the first save, so saving the same run again does not move it in the history.
      const endedAt = endedAtBySession.get(session.sessionId) ?? new Date().toISOString();
      remember(endedAtBySession, session.sessionId, endedAt);
      const disclosable = view.facts.filter((fact) => fact.status !== 'not_disclosable');
      const base = {
        id: session.sessionId,
        endedAt: view.exam?.submittedAt ?? endedAt,
        caseId: view.caseId,
        personaId: view.persona.id,
        patientName: session.toSessionView().case.patient.name,
        notes,
        symptoms: symptomsBySession.get(session.sessionId) ?? [],
      };
      const record: RunRecord = session.isExam
        ? { kind: 'exam', ...base, persona: view.persona.label, receipt: session.toExamReceipt() }
        : { kind: 'practice', ...base, summary: session.toSummaryView(), transcript: transcriptOf(view.turns) };
      deps.runArchive.save({
        learnerId,
        record,
        instructor: {
          persona: view.persona.label,
          turns: view.turns.filter((turn) => turn.student).length,
          coverage: { found: disclosable.filter((fact) => fact.status === 'disclosed').length, total: disclosable.length },
        },
      });
    } catch (error) {
      app.log.error(error);
    }
  };

  const learnerOf = (headers: Record<string, unknown>): string => {
    const parsed = LearnerId.safeParse(headers['x-learner-id']);
    if (!parsed.success) throw new HttpError(400, 'learner_id_required', 'A learner id is required for the history.');
    return parsed.data;
  };

  const sessionOf = (id: string): PatientSession => {
    const session = store.get(id);
    if (!session) throw new HttpError(404, 'session_not_found', 'This consultation no longer exists. Please start a new one.');
    return session;
  };

  const fail = (reply: FastifyReply, status: number, code: string, message: string) =>
    reply.status(status).send({ error: { code, message } } satisfies ApiError);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) return fail(reply, error.status, error.code, error.message);
    if (error instanceof ZodError) {
      const first = error.issues[0];
      return fail(reply, 400, 'invalid_request', first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request.');
    }
    if (error instanceof SessionError) {
      const status = error.code === 'unknown_persona' || error.code === 'utterance_too_long' ? 400 : error.code === 'exam_locked' ? 403 : 409;
      return fail(reply, status, error.code, error.message);
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return fail(reply, status, 'bad_request', 'The request could not be processed.');
    }
    app.log.error(error);
    // Internal details stay in the server log.
    return fail(reply, 500, 'internal_error', 'Something went wrong on the server.');
  });
  app.setNotFoundHandler((_request, reply) => fail(reply, 404, 'not_found', 'No such endpoint.'));

  app.get('/api/health', async (): Promise<HealthView> => ({
    ok: true,
    version: VERSION,
    // Live = a language model reads the questions and words the replies. Facts are still decided by the engine.
    mode: live ? 'live' : 'mock',
    capabilities: { localTts: deps.speech.available, realtimeVoice: false, streamingVoice: deps.speech.available && typeof deps.speech.stream === 'function' },
    exam: { durationSec: Math.round((deps.examDurationMs ?? 10 * 60_000) / 1000) },
  }));

  app.get('/api/cases', async () => ({
    cases: [...deps.cases.values()].filter((loaded) => loaded.data.listed || deps.listHiddenCases).map((loaded) => toCaseSummaryView(loaded, deps.listHiddenCases)),
  }));

  app.post('/api/sessions', async (request, reply) => {
    const body = CreateSessionRequest.parse(request.body);
    const loaded = deps.cases.get(body.caseId);
    if (!loaded) throw new HttpError(404, 'case_not_found', 'Unknown case.');
    const session = new PatientSession(loaded, body.personaId, {
      sessionId: randomUUID(),
      mode: live ? 'live' : 'mock',
      audioAvailable: deps.speech.available,
      exam:
        body.purpose === 'exam' && body.candidate
          ? { candidate: body.candidate, durationMs: deps.examDurationMs ?? 10 * 60_000 }
          : undefined,
    });
    store.add(session);
    if (body.learnerId) remember(learners, session.sessionId, body.learnerId);
    if (deps.speech.available) {
      // Mock mode speaks the case's own lines, so pre-synthesise them. Live mode words every reply
      // fresh; pre-synthesising would only keep the voice busy while real replies wait.
      const persona = loaded.personaById.get(body.personaId);
      const lines = live ? [persona?.openingLine ?? ''] : personaLines(loaded, body.personaId);
      const context = speechContext(session.voice, session.toSessionView().emotion);
      deps.speech.warm(lines.filter(Boolean), session.voice.local, session.voice.speed, context);
      deps.speech.warm(persona?.thinkingFillers ?? [], session.voice.local, fillerSpeed(session.voice.speed), context);
    }
    return reply.status(201).send(session.toSessionView());
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id', async (request) => {
    const session = sessionOf(request.params.id);
    session.enforceDeadline();
    return session.toSessionView();
  });

  app.post<{ Params: { id: string } }>('/api/sessions/:id/turns', async (request) => {
    const session = sessionOf(request.params.id);
    const body = SubmitTurnRequest.parse(request.body);
    try {
      // Head start for the voice: the first sentence goes to synthesis while the model is still
      // writing, so its audio is ready (or nearly) when the browser asks for it.
      const turnHelpers: TurnHelpers =
        helpers.responder && deps.speech.available && body.delivery === 'audio' && deps.speechHeadStart !== false
          ? {
              ...helpers,
              prepareSpeech: (text, mood) => {
                remember(headStartMood, `${session.sessionId}|${text}`, mood);
                deps.speech.warm([text], session.voice.local, session.voice.speed, speechContext(session.voice, mood));
              },
            }
          : helpers;
      return session.toTurnView(await session.submitTurnAsync(body, turnHelpers));
    } finally {
      // The deadline may have ended the exam during this request.
      archive(session);
    }
  });

  app.post<{ Params: { id: string; turnId: string } }>('/api/sessions/:id/turns/:turnId/playback', async (request) => {
    const session = sessionOf(request.params.id);
    return session.reportPlayback(request.params.turnId, PlaybackReport.parse(request.body));
  });

  app.get<{ Params: { id: string; index: string } }>('/api/sessions/:id/fillers/:index', async (request, reply) => {
    const session = sessionOf(request.params.id);
    // Only the persona's own fixed filler lines can be synthesised here.
    const text = session.fillerText(Number(request.params.index));
    if (text === undefined) throw new HttpError(404, 'segment_not_found', 'No such filler.');
    if (!deps.speech.available) throw new HttpError(503, 'speech_unavailable', 'Local speech synthesis is not available.');
    try {
      const wav = await deps.speech.synthesize(text, session.voice.local, fillerSpeed(session.voice.speed), true, speechContext(session.voice, session.toSessionView().emotion));
      return reply.header('content-type', 'audio/wav').header('cache-control', 'private, max-age=3600').send(wav);
    } catch (error) {
      app.log.error(error);
      throw new HttpError(503, 'speech_failed', 'Speech synthesis failed.');
    }
  });

  app.get<{ Params: { id: string; turnId: string; index: string } }>(
    '/api/sessions/:id/turns/:turnId/audio/:index',
    async (request, reply) => {
      const session = sessionOf(request.params.id);
      // Audio is only ever synthesized for text the engine produced for this session.
      const segment = session.findTurn(request.params.turnId)?.patient.segments[Number(request.params.index)];
      if (!segment) throw new HttpError(404, 'segment_not_found', 'No such reply segment.');
      if (!deps.speech.available) throw new HttpError(503, 'speech_unavailable', 'Local speech synthesis is not available.');
      // The whole reply is spoken in one mood: the one its first sentence was prepared in, if it was.
      const turn = session.findTurn(request.params.turnId);
      const mood = headStartMood.get(`${session.sessionId}|${turn?.patient.segments[0]?.text ?? ''}`) ?? turn?.emotion.label;
      // `?format=pcm`: raw 16-bit mono PCM sent as it is produced, so the browser can start playing
      // on the first piece instead of waiting for the whole sentence.
      if ((request.query as { format?: string }).format === 'pcm' && deps.speech.stream) {
        const stream = deps.speech.stream(segment.text, session.voice.local, session.voice.speed, speechContext(session.voice, mood));
        const pieces = stream.chunks[Symbol.asyncIterator]();
        let first: IteratorResult<Buffer>;
        try {
          // Wait for the first piece before committing to a 200: a voice that fails outright must
          // still be reported as an error the client can fall back from.
          first = await pieces.next();
        } catch (error) {
          app.log.error(error);
          throw new HttpError(503, 'speech_failed', 'Speech synthesis failed.');
        }
        async function* rest(): AsyncGenerator<Buffer> {
          if (!first.done) yield first.value;
          for (let next = await pieces.next(); !next.done; next = await pieces.next()) yield next.value;
        }
        return reply
          .header('content-type', 'audio/pcm')
          .header('x-sample-rate', String(stream.sampleRate))
          .header('cache-control', 'no-store')
          .send(Readable.from(rest()));
      }
      try {
        const wav = await deps.speech.synthesize(segment.text, session.voice.local, session.voice.speed, true, speechContext(session.voice, mood));
        return reply.header('content-type', 'audio/wav').header('cache-control', 'private, max-age=3600').send(wav);
      } catch (error) {
        app.log.error(error);
        throw new HttpError(503, 'speech_failed', 'Speech synthesis failed.');
      }
    },
  );

  app.post<{ Params: { id: string } }>('/api/sessions/:id/reset', async (request) => {
    const session = sessionOf(request.params.id);
    session.reset();
    return session.toSessionView();
  });

  app.post<{ Params: { id: string } }>('/api/sessions/:id/end', { bodyLimit: 256 * 1024 }, async (request): Promise<EndSessionResponse> => {
    const session = sessionOf(request.params.id);
    // Notes and documented symptoms arrive with the request that ends the consultation; a missing body means none.
    const { notes, symptoms } = EndSessionRequest.parse(request.body ?? {});
    if (notes.length > 0) remember(notesBySession, session.sessionId, notes);
    if (symptoms.length > 0) remember(symptomsBySession, session.sessionId, symptoms);
    const summary = session.end();
    archive(session);
    // Exam results go to the instructor; the candidate only gets a receipt.
    return session.isExam ? session.toExamReceipt() : summary;
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id/summary', async (request) => {
    const session = sessionOf(request.params.id);
    if (session.isExam) throw new HttpError(403, 'exam_summary_hidden', 'Exam results are available to the instructor only.');
    return session.toSummaryView();
  });

  // Demo mode: exposes the full case. Guarded only by an optional shared key, not real access control.
  const requireInstructor = (headers: Record<string, unknown>) => {
    if (!deps.instructorKey) return;
    const provided = headers['x-instructor-key'];
    if (typeof provided !== 'string' || !sameKey(provided, deps.instructorKey)) {
      throw new HttpError(401, 'unauthorized', 'Instructor key required.');
    }
  };

  app.get<{ Params: { id: string } }>('/api/instructor/sessions/:id', async (request) => {
    requireInstructor(request.headers);
    const session = store.get(request.params.id);
    if (!session) {
      // A finished exam from before a restart.
      const stored = deps.examArchive?.get(request.params.id);
      if (stored) return stored.view;
      return sessionOf(request.params.id);
    }
    if (session.enforceDeadline()) archive(session);
    return session.toInstructorView();
  });

  // Exam results, newest first. Held in memory: they are lost when the server restarts.
  app.get('/api/instructor/exams', async (request): Promise<ExamList> => {
    requireInstructor(request.headers);
    const live = store
      .all()
      .filter((session) => session.isExam)
      .map((session) => {
        if (session.enforceDeadline()) archive(session);
        return session.toExamListItem();
      });
    const seen = new Set(live.map((item) => item.sessionId));
    const stored = (deps.examArchive?.list() ?? []).filter((item) => !seen.has(item.sessionId));
    const exams = [...live, ...stored].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return { exams };
  });

  // ---- run history ---------------------------------------------------------------------------

  // A learner's own finished runs. The id is an anonymous browser id: it separates learners on a
  // shared demo server, it does not authenticate anyone.
  app.get('/api/history', async (request): Promise<RunList> => ({
    runs: (deps.runArchive?.list(learnerOf(request.headers)) ?? []).map((run) => run.record),
  }));

  app.delete('/api/history', async (request) => ({
    removed: deps.runArchive?.clearPractice(learnerOf(request.headers)) ?? 0,
  }));

  const runItem = ({ learnerId, record, instructor }: StoredRun): InstructorRunItem => ({
    id: record.id,
    kind: record.kind,
    endedAt: record.endedAt,
    learner: learnerId.slice(0, 8),
    caseId: record.caseId,
    historyId: deps.cases.get(record.caseId)?.data.historyId ?? record.caseId,
    personaId: record.personaId,
    candidate: record.kind === 'exam' ? record.receipt.candidate : null,
    patientName: record.patientName,
    persona: instructor.persona,
    turns: instructor.turns,
    coverage: instructor.coverage,
    notes: record.notes.length,
    timedOut: record.kind === 'exam' ? record.receipt.timedOut : false,
  });

  app.get('/api/instructor/runs', async (request): Promise<InstructorRunList> => {
    requireInstructor(request.headers);
    return { runs: (deps.runArchive?.listAll() ?? []).map(runItem) };
  });

  // One stored run in full (summary, notes, transcript), for comparing two consultations.
  app.get<{ Params: { id: string } }>('/api/instructor/runs/:id', async (request): Promise<InstructorRunDetail> => {
    requireInstructor(request.headers);
    const stored = (deps.runArchive?.listAll() ?? []).find((run) => run.record.id === request.params.id);
    if (!stored) throw new HttpError(404, 'run_not_found', 'No such stored run.');
    return { item: runItem(stored), run: stored.record };
  });

  // Contract placeholder for live voice (OpenAI Realtime, server-mediated WebRTC). See docs/API-CONTRACTS.md.
  app.post('/api/sessions/:id/realtime/offer', async () => {
    throw new HttpError(501, 'not_implemented', 'Live Realtime voice is not implemented yet.');
  });

  return app;
}

/** What was said, limited to what the student actually heard of each reply. */
export function transcriptOf(turns: { student: { text: string } | null; patient: { text: string; segments: { text: string; heard: string }[] }; status: string }[]): TranscriptLine[] {
  const lines: TranscriptLine[] = [];
  for (const turn of turns) {
    if (turn.student) lines.push({ role: 'student', text: turn.student.text, interrupted: false });
    const heard = turn.patient.segments.filter((segment) => segment.heard === 'full').map((segment) => segment.text).join(' ');
    const interrupted = turn.status === 'interrupted' || turn.status === 'cancelled';
    if (heard || !interrupted) lines.push({ role: 'patient', text: heard || turn.patient.text, interrupted });
    else lines.push({ role: 'patient', text: '', interrupted: true });
  }
  return lines;
}
