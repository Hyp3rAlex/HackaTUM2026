import {
  ApiError,
  CaseSummaryView,
  EndSessionResponse,
  ExamList,
  HealthView,
  InstructorRunDetail,
  InstructorRunList,
  InstructorView,
  PlaybackAck,
  RunList,
  SessionView,
  SummaryView,
  TurnView,
} from '@vip/shared';
import type { CreateSessionBody, DocumentedSymptom, PlaybackReport, StickyNote, SubmitTurnRequest } from '@vip/shared';
import { z } from 'zod';
import { learnerId } from '../features/progress/learner';

export type ApiErrorKind = 'network' | 'http' | 'invalid_response' | 'aborted';

/** Every failure of the API client is thrown as this type, with a message fit for display. */
export class ApiClientError extends Error {
  override readonly name = 'ApiClientError';
  constructor(
    readonly kind: ApiErrorKind,
    /** HTTP status, or 0 when no response was received. */
    readonly status: number,
    /** Server error code, or a client code (`network`, `invalid_response`, `aborted`). */
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Readable text for anything caught around an API call. */
export function describeError(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong.';
}

export type SubmitTurnBody = z.input<typeof SubmitTurnRequest>;

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  instructorKey?: string;
  /** Anonymous browser id; when given, finished runs are kept in the server-side history. */
  learnerId?: () => string;
}

const CasesResponse = z.object({ cases: z.array(CaseSummaryView) });

export interface ApiClient {
  health(signal?: AbortSignal): Promise<HealthView>;
  listCases(signal?: AbortSignal): Promise<CaseSummaryView[]>;
  createSession(body: CreateSessionBody): Promise<SessionView>;
  getSession(sessionId: string): Promise<SessionView>;
  submitTurn(sessionId: string, body: SubmitTurnBody): Promise<TurnView>;
  reportPlayback(sessionId: string, turnId: string, body: PlaybackReport): Promise<PlaybackAck>;
  fetchSegmentAudio(
    sessionId: string,
    turnId: string,
    segmentIndex: number,
    signal?: AbortSignal,
  ): Promise<ArrayBuffer>;
  /** A persona's short "thinking" sound (WAV). */
  fetchFillerAudio(sessionId: string, index: number, signal?: AbortSignal): Promise<ArrayBuffer>;
  /**
   * The same audio as raw PCM while it is still being synthesised, so playback can start on the
   * first piece. Optional: only used when the server says its voice can stream.
   */
  streamSegmentAudio?(sessionId: string, turnId: string, segmentIndex: number, signal?: AbortSignal): Promise<{ sampleRate: number; stream: ReadableStream<Uint8Array> }>;
  resetSession(sessionId: string): Promise<SessionView>;
  /** Ends the consultation and hands in the student's notes and documented symptoms with it. */
  endSession(sessionId: string, notes?: readonly StickyNote[], symptoms?: readonly DocumentedSymptom[]): Promise<EndSessionResponse>;
  /** This learner's finished runs, newest first. */
  listRuns(signal?: AbortSignal): Promise<RunList>;
  /** Removes this learner's practice runs on the server. */
  clearRuns(): Promise<void>;
  listInstructorRuns(signal?: AbortSignal): Promise<InstructorRunList>;
  getInstructorRun(runId: string, signal?: AbortSignal): Promise<InstructorRunDetail>;
  getSummary(sessionId: string): Promise<SummaryView>;
  getInstructorView(sessionId: string, signal?: AbortSignal): Promise<InstructorView>;
  listExams(signal?: AbortSignal): Promise<ExamList>;
}

const enc = encodeURIComponent;

export function createApiClient(options: ApiClientOptions = {}): ApiClient {
  const baseUrl = (options.baseUrl ?? '/api').replace(/\/$/, '');
  const doFetch: typeof fetch = options.fetch ?? ((input, init) => fetch(input, init));

  async function send(path: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await doFetch(`${baseUrl}${path}`, init);
    } catch (error) {
      if (init.signal?.aborted) throw new ApiClientError('aborted', 0, 'aborted', 'The request was cancelled.');
      const detail = error instanceof Error ? ` (${error.message})` : '';
      throw new ApiClientError('network', 0, 'network', `Cannot reach the simulation server${detail}.`);
    }
    if (!response.ok) throw await toHttpError(response);
    return response;
  }

  async function toHttpError(response: Response): Promise<ApiClientError> {
    let code = `http_${response.status}`;
    let message = `The server answered with status ${response.status}.`;
    try {
      const parsed = ApiError.safeParse(await response.json());
      if (parsed.success) {
        code = parsed.data.error.code;
        message = parsed.data.error.message;
      }
    } catch {
      /* not JSON (e.g. the dev proxy's 502 page) */
      if (response.status === 502 || response.status === 504) message = 'The simulation server is not running.';
    }
    return new ApiClientError('http', response.status, code, message);
  }

  async function json<S extends z.ZodType>(
    schema: S,
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<z.output<S>> {
    const headers: Record<string, string> = { accept: 'application/json', ...init.headers };
    const request: RequestInit = { method: init.method ?? 'GET', headers, signal: init.signal };
    if (init.body !== undefined) {
      headers['content-type'] = 'application/json';
      request.body = JSON.stringify(init.body);
    }
    const response = await send(path, request);
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ApiClientError('invalid_response', response.status, 'invalid_response', 'The server sent a reply that is not JSON.');
    }
    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const where = issue ? ` (${issue.path.join('.') || 'root'}: ${issue.message})` : '';
      throw new ApiClientError(
        'invalid_response',
        response.status,
        'invalid_response',
        `The server sent an unexpected reply for ${path}${where}.`,
      );
    }
    return parsed.data;
  }

  const session = (id: string) => `/sessions/${enc(id)}`;
  const learner = options.learnerId;
  const learnerHeaders = (): Record<string, string> => (learner ? { 'x-learner-id': learner() } : {});

  return {
    health: (signal) => json(HealthView, '/health', { signal }),
    listCases: async (signal) => (await json(CasesResponse, '/cases', { signal })).cases,
    createSession: (body) => json(SessionView, '/sessions', { method: 'POST', body: learner ? { ...body, learnerId: learner() } : body }),
    getSession: (id) => json(SessionView, session(id)),
    submitTurn: (id, body) => json(TurnView, `${session(id)}/turns`, { method: 'POST', body }),
    reportPlayback: (id, turnId, body) =>
      json(PlaybackAck, `${session(id)}/turns/${enc(turnId)}/playback`, { method: 'POST', body }),
    async fetchFillerAudio(id, index, signal) {
      const response = await send(`${session(id)}/fillers/${index}`, { method: 'GET', headers: { accept: 'audio/wav' }, signal });
      const data = await response.arrayBuffer();
      if (data.byteLength === 0) throw new ApiClientError('invalid_response', response.status, 'invalid_response', 'Empty filler audio.');
      return data;
    },
    async fetchSegmentAudio(id, turnId, segmentIndex, signal) {
      const response = await send(`${session(id)}/turns/${enc(turnId)}/audio/${segmentIndex}`, {
        method: 'GET',
        headers: { accept: 'audio/wav' },
        signal,
      });
      try {
        const data = await response.arrayBuffer();
        if (data.byteLength === 0) throw new Error('empty');
        return data;
      } catch {
        if (signal?.aborted) throw new ApiClientError('aborted', 0, 'aborted', 'The request was cancelled.');
        throw new ApiClientError('invalid_response', response.status, 'invalid_response', 'The patient audio could not be read.');
      }
    },
    async streamSegmentAudio(id, turnId, segmentIndex, signal) {
      const response = await send(`${session(id)}/turns/${enc(turnId)}/audio/${segmentIndex}?format=pcm`, {
        method: 'GET',
        headers: { accept: 'audio/pcm' },
        signal,
      });
      const sampleRate = Number(response.headers.get('x-sample-rate'));
      if (!response.body || !Number.isFinite(sampleRate) || sampleRate <= 0) {
        throw new ApiClientError('invalid_response', response.status, 'invalid_response', 'The patient audio could not be read.');
      }
      return { sampleRate, stream: response.body };
    },
    resetSession: (id) => json(SessionView, `${session(id)}/reset`, { method: 'POST', body: {} }),
    endSession: (id, notes = [], symptoms = []) => json(EndSessionResponse, `${session(id)}/end`, { method: 'POST', body: { notes, symptoms } }),
    listRuns: (signal) => json(RunList, '/history', { signal, headers: learnerHeaders() }),
    clearRuns: async () => {
      await json(z.object({ removed: z.number() }), '/history', { method: 'DELETE', headers: learnerHeaders() });
    },
    getInstructorRun: (runId, signal) =>
      json(InstructorRunDetail, `/instructor/runs/${enc(runId)}`, {
        signal,
        headers: options.instructorKey ? { 'x-instructor-key': options.instructorKey } : {},
      }),
    listInstructorRuns: (signal) =>
      json(InstructorRunList, '/instructor/runs', {
        signal,
        headers: options.instructorKey ? { 'x-instructor-key': options.instructorKey } : {},
      }),
    getSummary: (id) => json(SummaryView, `${session(id)}/summary`),
    getInstructorView: (id, signal) =>
      json(InstructorView, `/instructor/sessions/${enc(id)}`, {
        signal,
        headers: options.instructorKey ? { 'x-instructor-key': options.instructorKey } : {},
      }),
    listExams: (signal) =>
      json(ExamList, '/instructor/exams', {
        signal,
        headers: options.instructorKey ? { 'x-instructor-key': options.instructorKey } : {},
      }),
  };
}

/** Shared client for the app. Tests build their own with a fake `fetch`. */
export const api: ApiClient = createApiClient({
  learnerId,
  instructorKey: (import.meta.env?.VITE_INSTRUCTOR_KEY as string | undefined) || undefined,
});
