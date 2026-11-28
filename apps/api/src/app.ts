import { randomUUID, timingSafeEqual } from 'node:crypto';
import { type LoadedCase, PatientSession, SessionError, type TurnHelpers, layFor, toCaseSummaryView } from '@vip/patient-engine';
import {
  type ApiError,
  CreateSessionRequest,
  type EndSessionResponse,
  type ExamList,
  type HealthView,
  PlaybackReport,
  SubmitTurnRequest,
} from '@vip/shared';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import type { ExamArchive } from './examArchive';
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
    if (!deps.examArchive || !session.isExam || !session.isEnded) return;
    try {
      deps.examArchive.save(session.toExamListItem(), session.toInstructorView());
    } catch (error) {
      app.log.error(error);
    }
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
    capabilities: { localTts: deps.speech.available, realtimeVoice: false },
  }));

  app.get('/api/cases', async () => ({
    cases: [...deps.cases.values()].filter((loaded) => loaded.data.listed || deps.listHiddenCases).map(toCaseSummaryView),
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
      return session.toTurnView(await session.submitTurnAsync(body, helpers));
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
      try {
        const mood = session.findTurn(request.params.turnId)?.emotion.label;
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

  app.post<{ Params: { id: string } }>('/api/sessions/:id/end', async (request): Promise<EndSessionResponse> => {
    const session = sessionOf(request.params.id);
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

  // Contract placeholder for live voice (OpenAI Realtime, server-mediated WebRTC). See docs/API-CONTRACTS.md.
  app.post('/api/sessions/:id/realtime/offer', async () => {
    throw new HttpError(501, 'not_implemented', 'Live Realtime voice is not implemented yet.');
  });

  return app;
}
