import { randomUUID, timingSafeEqual } from 'node:crypto';
import { type LoadedCase, PatientSession, SessionError, type TurnHelpers, layFor, toCaseSummaryView } from '@vip/patient-engine';
import { type ApiError, CreateSessionRequest, type HealthView, PlaybackReport, SubmitTurnRequest } from '@vip/shared';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { SessionStore } from './sessionStore';
import type { SpeechSynthesizer } from './tts';

export const VERSION = '0.1.0';

export interface AppDeps {
  cases: Map<string, LoadedCase>;
  speech: SpeechSynthesizer;
  instructorKey?: string;
  /** Model helpers for live mode. Absent = deterministic mock mode. */
  llm?: TurnHelpers & { describe?: () => string };
  maxSessions?: number;
  sessionTtlMs?: number;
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
    ...persona.acknowledgements,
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
  const live = Boolean(deps.llm?.interpreter || deps.llm?.phraser);
  const helpers: TurnHelpers = live ? { interpreter: deps.llm?.interpreter, phraser: deps.llm?.phraser } : {};
  const store = new SessionStore(deps.maxSessions ?? 50, deps.sessionTtlMs ?? 2 * 60 * 60 * 1000);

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
      return fail(reply, error.code === 'unknown_persona' || error.code === 'utterance_too_long' ? 400 : 409, error.code, error.message);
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

  app.get('/api/cases', async () => ({ cases: [...deps.cases.values()].map(toCaseSummaryView) }));

  app.post('/api/sessions', async (request, reply) => {
    const body = CreateSessionRequest.parse(request.body);
    const loaded = deps.cases.get(body.caseId);
    if (!loaded) throw new HttpError(404, 'case_not_found', 'Unknown case.');
    const session = new PatientSession(loaded, body.personaId, {
      sessionId: randomUUID(),
      mode: live ? 'live' : 'mock',
      audioAvailable: deps.speech.available,
    });
    store.add(session);
    if (deps.speech.available) deps.speech.warm(personaLines(loaded, body.personaId), session.voice.local, session.voice.speed);
    return reply.status(201).send(session.toSessionView());
  });

  app.get<{ Params: { id: string } }>('/api/sessions/:id', async (request) => sessionOf(request.params.id).toSessionView());

  app.post<{ Params: { id: string } }>('/api/sessions/:id/turns', async (request) => {
    const session = sessionOf(request.params.id);
    const body = SubmitTurnRequest.parse(request.body);
    return session.toTurnView(await session.submitTurnAsync(body, helpers));
  });

  app.post<{ Params: { id: string; turnId: string } }>('/api/sessions/:id/turns/:turnId/playback', async (request) => {
    const session = sessionOf(request.params.id);
    return session.reportPlayback(request.params.turnId, PlaybackReport.parse(request.body));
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
        const wav = await deps.speech.synthesize(segment.text, session.voice.local, session.voice.speed, true);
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

  app.post<{ Params: { id: string } }>('/api/sessions/:id/end', async (request) => sessionOf(request.params.id).end());

  app.get<{ Params: { id: string } }>('/api/sessions/:id/summary', async (request) => sessionOf(request.params.id).toSummaryView());

  // Demo mode: exposes the full case. Guarded only by an optional shared key, not real access control.
  app.get<{ Params: { id: string } }>('/api/instructor/sessions/:id', async (request) => {
    if (deps.instructorKey) {
      const provided = request.headers['x-instructor-key'];
      if (typeof provided !== 'string' || !sameKey(provided, deps.instructorKey)) {
        throw new HttpError(401, 'unauthorized', 'Instructor key required.');
      }
    }
    return sessionOf(request.params.id).toInstructorView();
  });

  // Contract placeholder for live voice (OpenAI Realtime, server-mediated WebRTC). See docs/API-CONTRACTS.md.
  app.post('/api/sessions/:id/realtime/offer', async () => {
    throw new HttpError(501, 'not_implemented', 'Live Realtime voice is not implemented yet.');
  });

  return app;
}
