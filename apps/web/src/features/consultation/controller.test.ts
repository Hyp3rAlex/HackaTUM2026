import type { CameraTarget, CaseSummaryView, ClinicalGesture, ClinicalVisualEvent, HealthView, PlaybackReport, SessionView, TurnView } from '@vip/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

function turn(seq: number, segments: string[], student: string | null, audioAvailable = true, visuals: ClinicalVisualEvent[] = []): TurnView {
  return {
    turnId: `t${seq}`,
    seq,
    student: student === null ? null : { text: student },
    patient: { text: segments.join(' '), segments: segments.map((text, index) => ({ index, text })) },
    emotion: 'guarded',
    status: 'pending_playback',
    audioAvailable,
    visuals,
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
    cameraTargets: ['patient', 'face', 'eyes', 'hands'],
    clinicalGestures: ['rest', 'touch-head-left'],
  };
  /** Camera and gesture calls, in order. */
  lens: string[] = [];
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
    const done = this.pending.shift();
    if (!done) return;
    const result = { completed: true, heardMs: 100, durationMs: 100 };
    for (const listener of this.listeners) listener({ type: 'speaking_ended', segmentIndex: done.clip.segmentIndex, result });
    done.resolve(result);
  }
  setCameraTarget(target: CameraTarget): boolean {
    if (!this.capabilities.cameraTargets.includes(target)) return false;
    this.lens.push(`camera:${target}`);
    return true;
  }
  playClinicalGesture(gesture: ClinicalGesture): boolean {
    if (!this.capabilities.clinicalGestures.includes(gesture)) return false;
    this.lens.push(`gesture:${gesture}`);
    return true;
  }
  stopClinicalGesture(): void {
    this.lens.push('gesture:stop');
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
  fallback.capabilities = { ...fallback.capabilities, visual: false, emotions: [], cameraTargets: [], clinicalGestures: [] };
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

// ---- Clinical Lens: camera views and the visual-event scheduler -------------------------------

describe('clinical visuals', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const show = (turnId: string, segmentIndex: number, extra: Partial<ClinicalVisualEvent> = {}): ClinicalVisualEvent => ({
    turnId,
    segmentIndex,
    trigger: 'segment-start',
    returnToPreviousView: true,
    ...extra,
  });

  /** Every API method counts its calls, to prove that a camera change sends nothing. */
  function countCalls(h: Harness): { count: () => number } {
    let calls = 0;
    for (const key of Object.keys(h.api) as (keyof ApiClient)[]) {
      const original = h.api[key] as (...args: unknown[]) => unknown;
      (h.api as unknown as Record<string, unknown>)[key] = (...args: unknown[]) => {
        calls += 1;
        return original(...args);
      };
    }
    return { count: () => calls };
  }

  it('fires a gesture and a view when the avatar really starts that segment, and gives the view back', async () => {
    vi.useFakeTimers();
    const opening = turn(0, ['Hello doctor.', 'Here, on this side.'], null, true, [
      show('t0', 1, { gesture: 'touch-head-left', camera: 'face', offsetMs: 150, durationMs: 4000 }),
    ]);
    const h = harness(opening);
    await start(h);
    // Segment 0 is being spoken: nothing is shown yet.
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.avatar.lens).toEqual([]);

    h.avatar.finish();
    await flush();
    expect(h.avatar.spoken).toHaveLength(2);
    // Segment 1 has started; the event still waits for its offset.
    expect(h.avatar.lens).toEqual([]);
    await vi.advanceTimersByTimeAsync(150);
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'camera:face']);
    expect(h.controller.getState().camera).toBe('face');

    // Held for its duration, even after the segment has been spoken.
    h.avatar.finish();
    await flush();
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'camera:face']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'camera:face', 'gesture:stop', 'camera:patient']);
    expect(h.controller.getState().camera).toBe('patient');
  });

  it('keeps showing while the segment is still being spoken, however short the duration', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['It is on one side, the left side only, I cannot describe it.'], null, true, [show('t0', 0, { gesture: 'touch-head-left', durationMs: 1000 })]));
    await start(h);
    await vi.advanceTimersByTimeAsync(6000);
    // The duration is long over, but she is still talking about it.
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left']);
    h.avatar.finish();
    await flush();
    await vi.advanceTimersByTimeAsync(500);
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'gesture:stop']);
  });

  it('cancels a pending event when the student interrupts', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['Here, on this side.'], null, true, [show('t0', 0, { gesture: 'touch-head-left', offsetMs: 300, durationMs: 4000 })]));
    await start(h);
    await vi.advanceTimersByTimeAsync(100);
    await h.controller.interrupt();
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.avatar.lens).not.toContain('gesture:touch-head-left');
  });

  it('ends the gesture and returns the view when the student interrupts during the hold', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['Um, okay.', 'Is that close enough?'], null, true, [show('t0', 0, { gesture: 'touch-head-left', camera: 'eyes', durationMs: 8000 })]));
    await start(h);
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'camera:eyes']);
    await h.controller.interrupt();
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'camera:eyes', 'gesture:stop', 'camera:patient']);
    expect(h.controller.getState().camera).toBe('patient');
    // The hold's own timer is gone: nothing more happens later.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(h.avatar.lens).toHaveLength(4);
  });

  it('ignores events of another turn and playback that is not a reply segment', async () => {
    vi.useFakeTimers();
    // The event names a different turn (a stale or forged one): it must never fire.
    const h = harness(turn(0, ['Hello doctor.'], null, true, [show('some-older-turn', 0, { gesture: 'touch-head-left', camera: 'eyes' })]));
    await start(h);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.avatar.lens).toEqual([]);

    // A new reply replaces what the previous turn still had pending.
    h.replies.push(turn(1, ['Since yesterday.'], 'How long?', true, []));
    const h2 = harness(turn(0, ['One.', 'Two.'], null, true, [show('t0', 1, { gesture: 'touch-head-left', durationMs: 3000 })]));
    await start(h2);
    h2.replies.push(turn(1, ['Since yesterday.'], 'How long?'));
    await h2.controller.submit('How long?');
    await flush();
    // Segment index 1 of the OLD turn never played; the new turn's segment 0 must not trigger it.
    h2.avatar.finish();
    await flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect(h2.avatar.lens).not.toContain('gesture:touch-head-left');
  });

  it('changes the view by hand without any request, and a hand-picked view beats automatic focus', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['Hello doctor.'], null));
    await start(h);
    h.avatar.finish();
    await flush();
    const api = countCalls(h);

    h.controller.setCamera('face');
    expect(h.avatar.lens).toEqual(['camera:face']);
    expect(h.controller.getState().camera).toBe('face');
    // A view the avatar does not offer is refused.
    h.controller.setCamera('abdomen');
    expect(h.controller.getState().camera).toBe('face');
    await flush();
    expect(api.count()).toBe(0);

    // The patient now shows something: the gesture plays, the camera stays where the student put it.
    h.replies.push(turn(1, ['Is that close enough?'], 'Closer look at your eyes', true, [show('t1', 0, { gesture: 'touch-head-left', camera: 'eyes', durationMs: 2000 })]));
    await h.controller.submit('Closer look at your eyes');
    await flush();
    expect(h.avatar.lens).toEqual(['camera:face', 'gesture:touch-head-left']);
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.controller.getState().camera).toBe('face');

    // Back to "patient" hands the camera to automatic focus again.
    h.controller.setCamera('patient');
    h.avatar.finish();
    await flush();
    h.replies.push(turn(2, ['Like this?'], 'Again please', true, [show('t2', 0, { camera: 'eyes', durationMs: 2000 })]));
    await h.controller.submit('Again please');
    await flush();
    expect(h.controller.getState().camera).toBe('eyes');
    await vi.advanceTimersByTimeAsync(2000);
    h.avatar.finish();
    await flush();
    await vi.advanceTimersByTimeAsync(500);
    expect(h.controller.getState().camera).toBe('patient');
  });

  it('a manual choice during an automatic hold is not undone when the hold ends', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['Is that close enough?'], null, true, [show('t0', 0, { camera: 'eyes', durationMs: 3000 })]));
    await start(h);
    expect(h.controller.getState().camera).toBe('eyes');
    h.controller.setCamera('hands');
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.controller.getState().camera).toBe('hands');
    expect(h.avatar.lens).toEqual(['camera:eyes', 'camera:hands']);
  });

  it('never moves the camera by itself in an exam or with automatic focus switched off', async () => {
    vi.useFakeTimers();
    const opening = turn(0, ['Is that close enough?'], null, true, [show('t0', 0, { gesture: 'touch-head-left', camera: 'eyes', durationMs: 3000 })]);
    const exam = harness(opening);
    const create = exam.api.createSession;
    exam.api.createSession = async (body) => ({ ...(await create(body)), exam: { candidate: 'C1', durationSec: 600, endsAt: new Date(Date.now() + 600_000).toISOString() } });
    await start(exam);
    expect(exam.controller.getState().autoFocus).toBe(false);
    expect(exam.avatar.lens).toEqual(['gesture:touch-head-left']);
    // The preference cannot switch it on in an exam.
    exam.controller.setAutoFocus(true);
    expect(exam.controller.getState().autoFocus).toBe(false);

    const practice = harness(opening);
    practice.controller.setAutoFocus(false);
    await start(practice);
    expect(practice.controller.getState().autoFocus).toBe(false);
    expect(practice.avatar.lens).toEqual(['gesture:touch-head-left']);
  });

  it('shows the visuals at once when the reply is text only', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['Um, here.'], null, false, [show('t0', 0, { gesture: 'touch-head-left', camera: 'face' })]));
    await start(h);
    expect(h.avatar.spoken).toHaveLength(0);
    expect(h.avatar.lens).toEqual(['gesture:touch-head-left', 'camera:face']);
    await vi.advanceTimersByTimeAsync(4000);
    expect(h.controller.getState().camera).toBe('patient');
  });

  it('drops everything on reset and goes back to the patient view', async () => {
    vi.useFakeTimers();
    const h = harness(turn(0, ['Is that close enough?'], null, true, [show('t0', 0, { camera: 'eyes', gesture: 'touch-head-left', offsetMs: 200, durationMs: 3000 })]));
    await start(h);
    h.controller.setCamera('face');
    const before = h.avatar.lens.length;
    await h.controller.reset();
    await flush();
    expect(h.controller.getState().camera).toBe('patient');
    // The opening line plays again with its own events; the old timers never fire on top of it.
    await vi.advanceTimersByTimeAsync(200);
    expect(h.avatar.lens.slice(before)).toEqual(['gesture:touch-head-left', 'camera:eyes']);
  });

  it('offers no camera when the avatar cannot move one', async () => {
    const h = harness();
    h.avatar.initError = new Error('no webgl');
    await start(h);
    expect(h.controller.getState().cameraTargets).toEqual([]);
    h.controller.setCamera('face');
    expect(h.fallback.lens).toEqual([]);
    expect(h.controller.getState().camera).toBe('patient');
  });
});
