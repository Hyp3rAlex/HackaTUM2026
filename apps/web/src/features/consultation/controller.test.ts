import type { CaseSummaryView, HealthView, PlaybackReport, SessionView, TurnView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { ApiClientError } from '../../api/client';
import type { ApiClient, SubmitTurnBody } from '../../api/client';
import type {
  AudioClip,
  AvatarCapabilities,
  AvatarEvent,
  AvatarProvider,
  PlaybackResult,
  VoiceEvent,
  VoiceProvider,
} from '../../providers/types';
import { ConsultationController, VOICE_UNAVAILABLE_NOTICE, wavDurationMs } from './controller';

const caseSummary: CaseSummaryView = {
  caseId: 'case-1',
  title: 'Chest pain',
  setting: 'GP practice',
  patient: { name: 'Anna Example', age: 54, sex: 'female' },
  personas: [{ id: 'anxious', label: 'Anxious', description: 'Worried' }],
  reviewStatus: 'draft',
};
const health: HealthView = { ok: true, version: 't', mode: 'mock', capabilities: { localTts: true, realtimeVoice: false, streamingVoice: false } };

function turn(seq: number, segments: string[], student: string | null, audioAvailable = true): TurnView {
  return {
    turnId: `t${seq}`,
    seq,
    student: student === null ? null : { text: student },
    patient: { text: segments.join(' '), segments: segments.map((text, index) => ({ index, text })) },
    emotion: 'guarded',
    status: 'pending_playback',
    audioAvailable,
  };
}

function session(turns: TurnView[]): SessionView {
  return {
    sessionId: 's1',
    mode: 'mock',
    case: caseSummary,
    persona: { id: 'anxious', label: 'Anxious' },
    emotion: 'neutral',
    ended: false,
    turns,
    limits: { maxTurns: 40, maxUtteranceChars: 300 },
    fillers: 0,
  };
}

class FakeAvatar implements AvatarProvider {
  readonly id = 'fake';
  capabilities: AvatarCapabilities = {
    audioInputs: ['clip'],
    ownsPlayback: true,
    lipSync: 'none',
    emotions: ['neutral'],
    playbackProgress: true,
    visual: true,
  };
  spoken: AudioClip[] = [];
  interrupts = 0;
  disposed = false;
  initError: Error | null = null;
  private listeners = new Set<(event: AvatarEvent) => void>();
  private pending: { clip: AudioClip; resolve: (result: PlaybackResult) => void }[] = [];

  async init(): Promise<void> {
    if (this.initError) throw this.initError;
  }
  speak(clip: AudioClip): Promise<PlaybackResult> {
    this.spoken.push(clip);
    for (const listener of this.listeners) listener({ type: 'speaking_started', segmentIndex: clip.segmentIndex });
    return new Promise((resolve) => this.pending.push({ clip, resolve }));
  }
  /** Finish the clip that is currently playing. */
  finish(): void {
    this.pending.shift()?.resolve({ completed: true, heardMs: 100, durationMs: 100 });
  }
  async attachStream(): Promise<() => void> {
    return () => undefined;
  }
  interrupt(): PlaybackResult | null {
    this.interrupts += 1;
    const pending = this.pending.splice(0);
    for (const item of pending) item.resolve({ completed: false, heardMs: 10 });
    return pending.length ? { completed: false, heardMs: 10 } : null;
  }
  setActivity(): void {}
  setEmotion(): boolean {
    return false;
  }
  reset(): void {}
  dispose(): void {
    this.disposed = true;
  }
  on(listener: (event: AvatarEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

class FakeVoice implements VoiceProvider {
  readonly id = 'fake-voice';
  readonly capabilities = { microphone: true, output: 'clips' as const, turnDetection: false };
  state = 'idle' as const;
  startError: Error | null = null;
  private listeners = new Set<(event: VoiceEvent) => void>();
  async start(): Promise<void> {
    if (this.startError) throw this.startError;
  }
  async stop(): Promise<void> {}
  setMuted(): void {}
  on(listener: (event: VoiceEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(event: VoiceEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}

interface Harness {
  controller: ConsultationController;
  avatar: FakeAvatar;
  fallback: FakeAvatar;
  voice: FakeVoice;
  reports: { turnId: string; body: PlaybackReport }[];
  submitted: SubmitTurnBody[];
  api: ApiClient;
  replies: TurnView[];
  audioError: { value: Error | null };
}

function harness(opening = turn(0, ['Hello doctor.', 'I have this pain.'], null)): Harness {
  const reports: Harness['reports'] = [];
  const submitted: SubmitTurnBody[] = [];
  const replies: TurnView[] = [];
  const audioError: Harness['audioError'] = { value: null };
  const unused = () => Promise.reject(new Error('not used in this test'));
  const api: ApiClient = {
    health: async () => health,
    listCases: async () => [caseSummary],
    createSession: async () => session([opening]),
    getSession: unused,
    submitTurn: async (_id, body) => {
      submitted.push(body);
      const reply = replies.shift();
      if (!reply) throw new ApiClientError('http', 500, 'no_reply', 'No reply scripted.');
      return reply;
    },
    reportPlayback: async (_id, turnId, body) => {
      reports.push({ turnId, body });
      return { accepted: true, emotion: 'worried' };
    },
    fetchFillerAudio: async () => wav(500),
    fetchSegmentAudio: async () => {
      if (audioError.value) throw audioError.value;
      return new ArrayBuffer(8);
    },
    resetSession: async () => session([opening]),
    endSession: unused,
    listRuns: unused,
    clearRuns: unused,
    listInstructorRuns: unused,
    getInstructorRun: unused,
    getSummary: unused,
    getInstructorView: unused,
    listExams: unused,
  };
  const avatar = new FakeAvatar();
  const fallback = new FakeAvatar();
  fallback.capabilities = { ...fallback.capabilities, visual: false, emotions: [] };
  const voice = new FakeVoice();
  let clock = 1000;
  const controller = new ConsultationController({
    api,
    createAvatar: () => avatar,
    createFallbackAvatar: () => fallback,
    createVoice: () => voice,
    now: () => (clock += 50),
    newId: () => 'client-event-0001',
  });
  return { controller, avatar, fallback, voice, reports, submitted, api, replies, audioError };
}

/** A silent 16-bit mono WAV of the given length. */
function wav(ms: number): ArrayBuffer {
  const rate = 24_000;
  const bytes = Math.round((rate * 2 * ms) / 1000);
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const put = (offset: number, text: string) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  put(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, 'data');
  view.setUint32(40, bytes, true);
  return view.buffer;
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

async function start(h: Harness): Promise<void> {
  h.controller.prepare(caseSummary, health);
  await h.controller.begin('anxious', {} as HTMLElement);
  await flush();
}

describe('ConsultationController', () => {
  it('speaks the opening line segment by segment and reports it as ended', async () => {
    const h = harness();
    await start(h);
    expect(h.controller.getState().phase).toBe('active');
    expect(h.avatar.spoken.map((clip) => clip.text)).toEqual(['Hello doctor.']);
    expect(h.controller.getState().activity).toBe('speaking');
    expect(h.controller.getState().transcript.at(-1)?.text).toBe('Hello doctor.');

    h.avatar.finish();
    await flush();
    expect(h.avatar.spoken).toHaveLength(2);
    h.avatar.finish();
    await flush();

    expect(h.reports).toEqual([{ turnId: 't0', body: { status: 'ended', heardSegments: 2 } }]);
    const state = h.controller.getState();
    expect(state.patientSpeaking).toBe(false);
    expect(state.activity).toBe('idle');
    expect(state.transcript.at(-1)?.text).toBe('Hello doctor. I have this pain.');
    expect(state.emotion).toBe('worried');
    expect(state.emotionOnAvatar).toBe(false);
  });

  it('interrupts the patient when the student submits, reporting the segments heard so far', async () => {
    const h = harness();
    await start(h);
    h.avatar.finish(); // segment 0 heard in full
    await flush();
    h.replies.push(turn(1, ['Since yesterday.'], 'How long?'));

    const accepted = await h.controller.submit('  How long?  ');
    await flush();

    expect(accepted).toBe(true);
    expect(h.avatar.interrupts).toBeGreaterThanOrEqual(1);
    expect(h.reports[0]).toEqual({ turnId: 't0', body: { status: 'interrupted', heardSegments: 1 } });
    expect(h.submitted[0]).toMatchObject({ text: 'How long?', interruptedPatient: true, delivery: 'audio', input: 'typed' });
    const opening = h.controller.getState().transcript.find((entry) => entry.turnId === 't0');
    expect(opening?.interrupted).toBe(true);

    h.avatar.finish();
    await flush();
    const last = h.reports.at(-1);
    expect(last?.turnId).toBe('t1');
    expect(last?.body.status).toBe('ended');
    expect(last?.body.heardSegments).toBe(1);
    expect(last?.body.firstAudioMs).toBeGreaterThan(0);
    // The interrupted opening line is reported exactly once.
    expect(h.reports.filter((report) => report.turnId === 't0')).toHaveLength(1);
  });

  it('in live mode, makes a short thinking sound at once, before the reply', async () => {
    const h = harness();
    const create = h.api.createSession;
    h.api.createSession = async (body) => ({ ...(await create(body)), mode: 'live', fillers: 2 });
    await start(h);
    h.avatar.finish();
    await flush();
    // Live mode pauses between the two sentences of the opening line.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await flush();
    h.avatar.finish();
    await flush();
    h.replies.push(turn(1, ['Since yesterday.'], 'How long?'));

    await h.controller.submit('How long?');
    await flush();
    const indexes = h.avatar.spoken.map((clip) => clip.segmentIndex);
    // Opening (0, 1), then the filler (-1) queued ahead of the reply (0).
    expect(indexes).toEqual([0, 1, -1, 0]);
    expect(h.controller.getState().transcript.some((entry) => entry.text === '')).toBe(false);
  });

  it('skips a thinking sound that is too long to stay out of the way', async () => {
    const h = harness();
    h.api.fetchFillerAudio = async () => wav(3500);
    const create = h.api.createSession;
    h.api.createSession = async (body) => ({ ...(await create(body)), mode: 'live', fillers: 1 });
    await start(h);
    h.avatar.finish();
    await flush();
    // Live mode pauses between the two sentences of the opening line.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await flush();
    h.avatar.finish();
    await flush();
    h.replies.push(turn(1, ['Since yesterday.'], 'How long?'));
    await h.controller.submit('How long?');
    await flush();
    expect(h.avatar.spoken.map((clip) => clip.segmentIndex)).toEqual([0, 1, 0]);
    expect(wavDurationMs(wav(1200))).toBeCloseTo(1200, 0);
  });

  it('in live mode, pauses between sentences and every third reply hesitates in between', async () => {
    const h = harness();
    const create = h.api.createSession;
    h.api.createSession = async (body) => ({ ...(await create(body)), mode: 'live', fillers: 1 });
    await start(h);
    h.avatar.finish();
    await flush();
    h.avatar.finish();
    await flush();
    const pause = () => new Promise((resolve) => setTimeout(resolve, 400));
    for (let n = 1; n <= 3; n += 1) {
      h.replies.push(turn(n, ['It started this morning.', 'Quite suddenly.'], `Question ${n}?`));
      await h.controller.submit(`Question ${n}?`);
      await flush();
      while (h.avatar.spoken.length > 0 && h.controller.getState().patientSpeaking) {
        h.avatar.finish();
        await flush();
        await pause();
        await flush();
      }
      h.avatar.finish();
      await flush();
    }
    const after = h.avatar.spoken.slice(2).map((clip) => clip.segmentIndex);
    // Each reply: start filler (2 of 3 turns), sentence 0, then sentence 1; the third reply also
    // hesitates (-1) between its sentences.
    expect(after.filter((index) => index === 1)).toHaveLength(3);
    expect(after.join(',')).toContain('0,-1,1');
  });

  it('makes no thinking sound in mock mode, where replies are instant', async () => {
    const h = harness();
    await start(h);
    h.avatar.finish();
    await flush();
    h.avatar.finish();
    await flush();
    h.replies.push(turn(1, ['Since yesterday.'], 'How long?'));
    await h.controller.submit('How long?');
    await flush();
    expect(h.avatar.spoken.map((clip) => clip.segmentIndex)).toEqual([0, 1, 0]);
  });

  it('falls back to text when audio cannot be fetched and reports every segment', async () => {
    const h = harness();
    h.audioError.value = new ApiClientError('http', 503, 'tts_unavailable', 'TTS down');
    await start(h);

    const state = h.controller.getState();
    expect(h.avatar.spoken).toHaveLength(0);
    expect(state.transcript.at(-1)?.text).toBe('Hello doctor. I have this pain.');
    expect(state.notices.map((notice) => notice.text)).toContain(VOICE_UNAVAILABLE_NOTICE);
    expect(h.reports).toEqual([{ turnId: 't0', body: { status: 'ended', heardSegments: 2 } }]);

    h.replies.push(turn(1, ['Yes.'], 'Any fever?', false));
    await h.controller.submit('Any fever?');
    expect(h.submitted[0]?.delivery).toBe('text');
  });

  it('uses the fallback avatar when the avatar cannot initialise', async () => {
    const h = harness();
    h.avatar.initError = new Error('no WebGL');
    await start(h);
    expect(h.avatar.disposed).toBe(true);
    expect(h.controller.getState().avatarStatus).toBe('fallback');
    expect(h.fallback.spoken).toHaveLength(1);
  });

  it('ignores a reply that arrives after the session was reset', async () => {
    const h = harness(turn(0, ['Hello.'], null));
    await start(h);
    h.avatar.finish();
    await flush();

    let release: (value: TurnView) => void = () => undefined;
    h.api.submitTurn = () => new Promise<TurnView>((resolve) => (release = resolve));
    const pending = h.controller.submit('Tell me more');
    await flush();
    expect(h.controller.getState().turnInFlight).toBe(true);

    await h.controller.reset();
    await flush();
    release(turn(1, ['Stale reply.'], 'Tell me more'));
    expect(await pending).toBe(false);
    await flush();

    const texts = h.controller.getState().transcript.map((entry) => entry.text);
    expect(texts).toEqual(['Hello.']);
    expect(h.controller.getState().turnInFlight).toBe(false);
  });

  it('barge-in from the microphone interrupts and flags the next utterance', async () => {
    const h = harness();
    await start(h);
    await h.controller.toggleMic();
    expect(h.controller.getState().mic.on).toBe(true);

    h.voice.emit({ type: 'speech_started' });
    await flush();
    expect(h.controller.getState().patientSpeaking).toBe(false);
    expect(h.controller.getState().activity).toBe('listening');
    expect(h.reports[0]).toEqual({ turnId: 't0', body: { status: 'interrupted', heardSegments: 0 } });

    h.voice.emit({ type: 'partial', text: 'how lo' });
    expect(h.controller.getState().partial).toBe('how lo');
    h.replies.push(turn(1, ['A day.'], 'How long?'));
    h.voice.emit({ type: 'utterance', text: 'How long?' });
    await flush();
    expect(h.submitted[0]).toMatchObject({ input: 'voice', interruptedPatient: true });
    expect(h.controller.getState().partial).toBe('');
  });

  it('disables the microphone with an explanation when it cannot start', async () => {
    const h = harness();
    await start(h);
    h.voice.startError = new Error('Permission denied.');
    await h.controller.toggleMic();
    const mic = h.controller.getState().mic;
    expect(mic.available).toBe(false);
    expect(mic.on).toBe(false);
    expect(mic.reason).toContain('Permission denied.');
  });

  it('returns to the selection screen with a message when the session cannot be created', async () => {
    const h = harness();
    h.api.createSession = () => Promise.reject(new ApiClientError('network', 0, 'network', 'Cannot reach the simulation server.'));
    await start(h);
    const state = h.controller.getState();
    expect(state.phase).toBe('idle');
    expect(state.startError).toContain('Cannot reach the simulation server.');
    expect(h.avatar.disposed).toBe(true);
  });
});
