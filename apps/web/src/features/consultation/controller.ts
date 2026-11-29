import { modelForCase } from '../../providers/avatar/tuning';
import type {
  CameraTarget,
  CaseSummaryView,
  EmotionLabel,
  EndSessionResponse,
  ExamReceipt,
  HealthView,
  PlaybackReport,
  Purpose,
  SessionView,
  SummaryView,
  TurnView,
} from '@vip/shared';
import type { ApiClient } from '../../api/client';
import { ApiClientError, describeError } from '../../api/client';
import type {
  PcmStream,
  AvatarActivity,
  AvatarEvent,
  AvatarProvider,
  PlaybackResult,
  VoiceEvent,
  VoiceProvider,
  VoiceState,
} from '../../providers/types';
import { chooseDelivery, countHeardSegments, createTokenGuard, normaliseUtterance } from './logic';
import { documentedSymptoms } from '../symptoms/observations';
import { VisualScheduler } from './visuals';

/**
 * Framework-free consultation flow. React only subscribes to its state (see `useConsultation`).
 * Providers and the API client are injected, so the whole flow runs in plain Node tests.
 */

export interface ConsultationDeps {
  api: ApiClient;
  createAvatar: () => AvatarProvider;
  createFallbackAvatar: () => AvatarProvider;
  createVoice: () => VoiceProvider;
  now?: () => number;
  newId?: () => string;
  /** A hanging avatar load must not block the consultation. */
  avatarInitTimeoutMs?: number;
}

export type Phase = 'idle' | 'starting' | 'active' | 'ended';
export type NoticeTone = 'info' | 'warning' | 'error';

export interface Notice {
  id: number;
  tone: NoticeTone;
  text: string;
}

export interface TranscriptEntry {
  key: string;
  role: 'student' | 'patient';
  /** What is visible so far. Spoken replies are revealed segment by segment. */
  text: string;
  turnId?: string;
  /** Student: not yet confirmed by the server. Patient: nothing revealed yet. */
  pending: boolean;
  /** Patient was cut off before finishing this reply. */
  interrupted: boolean;
  /** Patient replies to a live student turn: ms from the student's message being sent. */
  latency?: { replyMs: number; audioMs?: number };
}

export type AvatarStatus = 'loading' | 'ready' | 'fallback' | 'none';

export interface MicState {
  /** False when speech input cannot be used; `reason` says why. */
  available: boolean;
  on: boolean;
  starting: boolean;
  reason: string | null;
  voiceState: VoiceState;
}

export interface ConsultationState {
  phase: Phase;
  caseSummary: CaseSummaryView | null;
  session: SessionView | null;
  transcript: TranscriptEntry[];
  activity: AvatarActivity;
  emotion: EmotionLabel;
  /** True when the avatar's face is showing the emotion itself. */
  emotionOnAvatar: boolean;
  avatarStatus: AvatarStatus;
  avatarVisual: boolean;
  connection: 'online' | 'offline';
  turnInFlight: boolean;
  /** A patient reply is being fetched or spoken and can be interrupted. */
  patientSpeaking: boolean;
  busy: 'reset' | 'end' | null;
  voiceReplies: boolean;
  mic: MicState;
  /** Interim speech recognition text. */
  partial: string;
  notices: Notice[];
  /** Why the last attempt to start failed (shown on the selection screen). */
  startError: string | null;
  summary: SummaryView | null;
  /** Set instead of `summary` when an exam ends: results go to the instructor. */
  receipt: ExamReceipt | null;
  /** The student's sticky notes. Client-only for now; kept until the student leaves the summary. */
  notes: StickyNote[];
  /** Camera view on the patient. Purely local: choosing one sends nothing to the server. */
  camera: CameraTarget;
  /** Views the active avatar can show. Empty: no camera controls. */
  cameraTargets: readonly CameraTarget[];
  /** The camera may follow what the patient shows. Always false in an exam. */
  autoFocus: boolean;
}

export type NoteColor = 'yellow' | 'pink' | 'blue' | 'green' | 'orange';

export interface StickyNote {
  id: string;
  /** Optional bold heading. */
  title?: string;
  text: string;
  color: NoteColor;
  /** Size in CSS pixels once the student resized the note; default size otherwise. */
  w?: number;
  h?: number;
  /** Position of the top-left corner as a percentage of the board, so it survives resizing. */
  x: number;
  y: number;
}

export interface StartOptions {
  purpose: Purpose;
  /** Name or candidate number; required for exams. */
  candidate?: string;
}

export const VOICE_UNAVAILABLE_NOTICE = 'Voice unavailable — showing text';
export const AVATAR_UNAVAILABLE_NOTICE = 'Avatar unavailable — voice only';
const MIC_UNAVAILABLE = 'Speech input is not available in this browser. Please type your questions.';
const SERVER_MAX_UTTERANCE = 600;

const initialMic: MicState = { available: true, on: false, starting: false, reason: null, voiceState: 'idle' };

function initialState(voiceReplies = true, autoFocus = true): ConsultationState {
  return {
    phase: 'idle',
    caseSummary: null,
    session: null,
    transcript: [],
    activity: 'idle',
    emotion: 'neutral',
    emotionOnAvatar: false,
    avatarStatus: 'loading',
    avatarVisual: false,
    connection: 'online',
    turnInFlight: false,
    patientSpeaking: false,
    busy: null,
    voiceReplies,
    mic: initialMic,
    partial: '',
    notices: [],
    startError: null,
    summary: null,
    receipt: null,
    notes: [],
    camera: 'patient',
    cameraTargets: [],
    autoFocus,
  };
}

/** One reply segment's audio: a whole clip, or speech that is still arriving. */
type ClipAudio = { data: ArrayBuffer; pcm?: undefined } | { pcm: PcmStream; data?: undefined };

interface Playback {
  token: number;
  turnId: string;
  entryKey: string;
  segmentTexts: string[];
  fullText: string;
  /** Segments heard to the end so far. */
  completed: boolean[];
  /** Audio became audible (or was handed to the avatar). */
  started: boolean;
  interrupted: boolean;
  submittedAt: number | null;
  firstAudioMs: number | undefined;
  abort: AbortController;
}

const noop = () => undefined;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class ConsultationController {
  private state: ConsultationState = initialState();
  private readonly listeners = new Set<() => void>();
  private readonly tokens = createTokenGuard();
  private readonly now: () => number;
  private readonly newId: () => string;

  private avatar: AvatarProvider | null = null;
  private offAvatar: () => void = noop;
  private voice: VoiceProvider | null = null;
  private offVoice: () => void = noop;
  private detachStream: (() => void) | null = null;

  private health: HealthView | null = null;
  private playback: Playback | null = null;
  /** The student cut the patient off; the next utterance carries `interruptedPatient`. */
  private interruptedFlag = false;
  private lastTurnAudioAvailable: boolean | null = null;
  private audioFailed = false;
  /** Decodable "thinking" sounds for the current live session, loaded once after it starts. */
  private fillers: { data: ArrayBuffer; ms: number }[] = [];
  private fillerTurns = 0;
  private multiSentenceReplies = 0;
  private noticeSeq = 0;
  private entrySeq = 0;
  /** The student's own choice; an exam switches automatic focus off without changing it. */
  private autoFocusPreference = true;
  /** Fires the server's camera and gesture events on the avatar's real playback. */
  private readonly visuals = new VisualScheduler({
    camera: (target) => {
      try {
        return this.avatar?.setCameraTarget(target) ?? false;
      } catch {
        return false;
      }
    },
    gesture: (gesture, durationMs) => {
      try {
        return this.avatar?.playClinicalGesture(gesture, { durationMs }) ?? false;
      } catch {
        return false;
      }
    },
    stopGesture: () => {
      try {
        this.avatar?.stopClinicalGesture();
      } catch {
        /* cosmetic only */
      }
    },
    viewChanged: (view) => {
      if (this.state.camera !== view) this.patch({ camera: view });
    },
  });

  constructor(private readonly deps: ConsultationDeps) {
    this.now = deps.now ?? (() => performance.now());
    this.newId = deps.newId ?? (() => crypto.randomUUID());
  }

  // ---- store ---------------------------------------------------------------------------------

  getState = (): ConsultationState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private patch(partial: Partial<ConsultationState>): void {
    this.state = { ...this.state, ...partial };
    for (const listener of [...this.listeners]) listener();
  }

  // ---- lifecycle -----------------------------------------------------------------------------

  /** Step 1 of starting: switch to the room so the avatar stage exists in the DOM. */
  prepare(caseSummary: CaseSummaryView, health: HealthView | null): void {
    this.teardown();
    this.health = health;
    this.state = initialState(this.state.voiceReplies, this.autoFocusPreference);
    this.patch({ phase: 'starting', caseSummary });
  }

  /**
   * Step 2, still inside the click handler: `avatar.init` is called synchronously here (before the
   * first await) because browsers only allow audio to start from a user gesture.
   */
  async begin(personaId: string, container: HTMLElement | null, options: StartOptions = { purpose: 'practice' }): Promise<void> {
    const caseSummary = this.state.caseSummary;
    if (this.state.phase !== 'starting' || !caseSummary) return;
    const token = this.tokens.next();

    const avatarReady = this.initAvatar(container);
    this.initVoice();

    let session: SessionView;
    try {
      session = await this.call(
        this.deps.api.createSession({ caseId: caseSummary.caseId, personaId, purpose: options.purpose, candidate: options.candidate }),
      );
    } catch (error) {
      if (!this.tokens.isCurrent(token)) return;
      this.teardown();
      this.state = initialState(this.state.voiceReplies, this.autoFocusPreference);
      this.patch({ startError: `Could not start the consultation. ${describeError(error)}` });
      return;
    }
    await avatarReady;
    if (!this.tokens.isCurrent(token)) return;

    this.lastTurnAudioAvailable = null;
    // In an exam the camera never moves by itself: where to look is the candidate's decision.
    this.visuals.setAutoFocus(this.autoFocusPreference && !session.exam);
    this.patch({ phase: 'active', session, emotion: session.emotion, transcript: [], autoFocus: this.autoFocusPreference && !session.exam });
    this.replaySession(session, token);
    void this.loadFillers(session);
  }

  /** Back to the selection screen. */
  leave(): void {
    this.teardown();
    this.state = initialState(this.state.voiceReplies, this.autoFocusPreference);
    this.patch({});
  }

  /** Release providers. Safe to call repeatedly. */
  dispose(): void {
    this.teardown();
  }

  private teardown(): void {
    this.tokens.next();
    this.fillers = [];
    this.stopPlayback();
    this.visuals.forget();
    this.interruptedFlag = false;
    this.audioFailed = false;
    this.lastTurnAudioAvailable = null;
    this.detachStream?.();
    this.detachStream = null;
    this.offVoice();
    this.offVoice = noop;
    const voice = this.voice;
    this.voice = null;
    if (voice) void voice.stop().catch(noop);
    this.dropAvatar();
  }

  // ---- avatar --------------------------------------------------------------------------------

  private adoptAvatar(avatar: AvatarProvider): void {
    this.avatar = avatar;
    this.offAvatar = avatar.on((event) => this.onAvatarEvent(avatar, event));
  }

  private dropAvatar(): void {
    this.offAvatar();
    this.offAvatar = noop;
    const avatar = this.avatar;
    this.avatar = null;
    try {
      avatar?.dispose();
    } catch {
      /* a broken avatar must not break teardown */
    }
  }

  /** Not `async` on purpose: `init` has to run in the caller's synchronous (user gesture) stack. */
  private initAvatar(container: HTMLElement | null): Promise<void> {
    if (!container) return this.initFallbackAvatar(null);
    let primary: AvatarProvider;
    let pending: Promise<void>;
    try {
      primary = this.deps.createAvatar();
      this.adoptAvatar(primary);
      // Each patient has her own model; the provider falls back to the default one if the file is missing.
      pending = primary.init({ container, settings: { preferredModel: modelForCase(this.state.caseSummary?.caseId) } });
    } catch (error) {
      pending = Promise.reject(error);
      primary = this.avatar as AvatarProvider;
    }
    const timeout = this.deps.avatarInitTimeoutMs ?? 25_000;
    return withTimeout(pending, timeout, 'Avatar took too long to load.').then(
      () => {
        if (this.avatar !== primary) return;
        this.patch({ avatarStatus: 'ready', avatarVisual: primary.capabilities.visual, cameraTargets: primary.capabilities.cameraTargets });
      },
      (error: unknown) => {
        console.warn('[consultation] avatar init failed, using fallback', error);
        if (this.avatar !== primary) return undefined;
        this.dropAvatar();
        this.visuals.forget();
        return this.initFallbackAvatar(container);
      },
    );
  }

  private initFallbackAvatar(container: HTMLElement | null): Promise<void> {
    let pending: Promise<void>;
    let fallback: AvatarProvider | null = null;
    try {
      fallback = this.deps.createFallbackAvatar();
      this.adoptAvatar(fallback);
      const target = container ?? document.createElement('div');
      pending = fallback.init({ container: target });
    } catch (error) {
      pending = Promise.reject(error);
    }
    return pending.then(
      () => {
        if (this.avatar !== fallback || !fallback) return;
        this.patch({ avatarStatus: 'fallback', avatarVisual: fallback.capabilities.visual, cameraTargets: fallback.capabilities.cameraTargets, camera: 'patient' });
      },
      (error: unknown) => {
        console.warn('[consultation] fallback avatar init failed, text only', error);
        if (fallback && this.avatar !== fallback) return;
        this.dropAvatar();
        this.audioFailed = true;
        this.patch({ avatarStatus: 'none', avatarVisual: false });
        this.notify('warning', 'Audio output is unavailable — the patient replies in text.');
      },
    );
  }

  private onAvatarEvent(source: AvatarProvider, event: AvatarEvent): void {
    if (source !== this.avatar) return;
    if (event.type === 'speaking_started') {
      const playback = this.playback;
      if (!playback) return;
      this.visuals.segment(playback.turnId, event.segmentIndex, 'segment-start');
      playback.started = true;
      if (playback.firstAudioMs === undefined && playback.submittedAt !== null) {
        const audioMs = Math.max(0, Math.round(this.now() - playback.submittedAt));
        playback.firstAudioMs = audioMs;
        this.patch({
          transcript: this.state.transcript.map((entry) =>
            entry.key === playback.entryKey && entry.latency ? { ...entry, latency: { ...entry.latency, audioMs } } : entry,
          ),
        });
      }
      this.setActivity('speaking');
    } else if (event.type === 'speaking_ended') {
      // Only a segment that was heard to its end; an interrupt clears the playback before this arrives.
      const playback = this.playback;
      if (playback && event.result.completed) this.visuals.segment(playback.turnId, event.segmentIndex, 'segment-end');
    } else if (event.type === 'error' && event.fatal) {
      this.notify('warning', `Avatar problem: ${event.message}`);
    }
  }

  private setActivity(activity: AvatarActivity): void {
    try {
      this.avatar?.setActivity(activity);
    } catch {
      /* cosmetic only */
    }
    if (this.state.activity !== activity) this.patch({ activity });
  }

  /** Activity when nothing is being spoken. */
  private settleActivity(): void {
    if (this.playback) return;
    this.setActivity(this.state.turnInFlight ? 'thinking' : this.state.mic.on ? 'listening' : 'idle');
  }

  private applyEmotion(emotion: EmotionLabel): void {
    let shown = false;
    try {
      const avatar = this.avatar;
      shown = !!avatar && avatar.setEmotion(emotion) && avatar.capabilities.emotions.includes(emotion);
    } catch {
      shown = false;
    }
    this.patch({ emotion, emotionOnAvatar: shown });
  }

  // ---- voice ---------------------------------------------------------------------------------

  private initVoice(): void {
    try {
      const voice = this.deps.createVoice();
      this.voice = voice;
      this.offVoice = voice.on((event) => this.onVoiceEvent(voice, event));
      const available = voice.capabilities.microphone;
      this.patch({
        mic: { ...initialMic, available, reason: available ? null : MIC_UNAVAILABLE, voiceState: voice.state },
      });
    } catch (error) {
      this.voice = null;
      this.patch({ mic: { ...initialMic, available: false, reason: describeError(error), voiceState: 'unavailable' } });
    }
  }

  private onVoiceEvent(source: VoiceProvider, event: VoiceEvent): void {
    if (source !== this.voice) return;
    try {
      switch (event.type) {
        case 'state':
          this.patch({ mic: { ...this.state.mic, voiceState: event.state } });
          break;
        case 'partial':
          if (this.state.mic.on) this.patch({ partial: event.text });
          break;
        case 'speech_started':
          // Barge-in: the student starts talking over the patient.
          if (this.playback?.started) void this.interrupt();
          break;
        case 'utterance':
          this.patch({ partial: '' });
          if (this.state.mic.on) void this.submit(event.text, 'voice');
          break;
        case 'output_stream':
          void this.attachOutputStream(event.stream);
          break;
        case 'error':
          this.notify(event.recoverable ? 'warning' : 'error', `Microphone: ${event.message}`);
          if (!event.recoverable) {
            void source.stop().catch(noop);
            this.patch({ partial: '', mic: { ...this.state.mic, on: false, starting: false } });
            this.settleActivity();
          }
          break;
      }
    } catch (error) {
      console.error('[consultation] voice event failed', error);
    }
  }

  private async attachOutputStream(stream: MediaStream): Promise<void> {
    const avatar = this.avatar;
    if (!avatar || !avatar.capabilities.audioInputs.includes('mediastream')) return;
    try {
      this.detachStream?.();
      this.detachStream = await avatar.attachStream(stream);
    } catch (error) {
      this.notify('warning', `Live voice could not be attached. ${describeError(error)}`);
    }
  }

  /** Must be called from a click: `voice.start()` runs before the first await. */
  async toggleMic(): Promise<void> {
    const voice = this.voice;
    const mic = this.state.mic;
    if (!voice || !mic.available || mic.starting) return;
    if (mic.on) {
      this.patch({ partial: '', mic: { ...mic, on: false } });
      this.settleActivity();
      await voice.stop().catch(noop);
      return;
    }
    const token = this.tokens.current();
    const starting = voice.start();
    this.patch({ mic: { ...mic, starting: true } });
    try {
      await starting;
    } catch (error) {
      if (this.voice !== voice) return;
      this.patch({
        mic: {
          ...this.state.mic,
          available: false,
          on: false,
          starting: false,
          reason: `Microphone unavailable: ${describeError(error)} You can keep typing.`,
        },
      });
      return;
    }
    if (this.voice !== voice) return;
    this.patch({ mic: { ...this.state.mic, on: true, starting: false, reason: null } });
    if (this.tokens.isCurrent(token)) this.settleActivity();
  }

  /**
   * The student picks a camera view. Local only: no request is sent and nothing is recorded, so
   * looking somewhere can never count as a finding. A hand-picked view is not replaced by automatic
   * focus until the student goes back to "patient".
   */
  setCamera(target: CameraTarget): void {
    if (!this.state.cameraTargets.includes(target)) return;
    this.visuals.selectManually(target);
  }

  /** Practice preference: let the camera follow what the patient shows. No effect in an exam. */
  setAutoFocus(on: boolean): void {
    this.autoFocusPreference = on;
    const effective = on && !this.state.session?.exam;
    this.visuals.setAutoFocus(effective);
    if (this.state.autoFocus !== effective) this.patch({ autoFocus: effective });
  }

  setVoiceReplies(on: boolean): void {
    if (on === this.state.voiceReplies) return;
    this.patch({ voiceReplies: on });
    if (on) {
      if (this.avatar) this.audioFailed = false;
      return;
    }
    // Switched off mid-reply: stop the audio and show the rest as text, which counts as heard.
    const playback = this.stopPlayback(false);
    if (playback) {
      this.revealAll(playback);
      this.visuals.showAll(playback.turnId);
      this.settleActivity();
      void this.report(playback, 'ended', playback.segmentTexts.length);
    }
  }

  // ---- turns ---------------------------------------------------------------------------------

  /** Returns true when the utterance was accepted by the server. */
  async submit(text: string, input: 'typed' | 'voice' = 'typed'): Promise<boolean> {
    const session = this.state.session;
    if (this.state.phase !== 'active' || !session) return false;
    if (this.state.turnInFlight || this.state.busy) {
      if (input === 'voice') this.notify('info', 'The patient is still thinking — please repeat that in a moment.');
      return false;
    }
    const clean = normaliseUtterance(text, Math.min(session.limits.maxUtteranceChars, SERVER_MAX_UTTERANCE));
    if (!clean) return false;

    const submittedAt = this.now();
    const token = this.tokens.next();
    const cutOff = this.stopPlayback();
    if (cutOff) this.visuals.cancel();
    const interruptedPatient = this.interruptedFlag || (cutOff?.started ?? false);
    this.interruptedFlag = false;

    const entryKey = this.nextEntryKey('student');
    this.patch({
      turnInFlight: true,
      partial: '',
      transcript: [
        ...this.state.transcript,
        { key: entryKey, role: 'student', text: clean, pending: true, interrupted: false },
      ],
    });
    this.setActivity('thinking');
    this.playFiller();

    // The server must learn how much of the previous reply was heard before it answers.
    if (cutOff) await this.report(cutOff, 'interrupted', countHeardSegments(cutOff.completed));
    if (!this.tokens.isCurrent(token)) return false;

    const delivery = chooseDelivery({
      voiceReplies: this.state.voiceReplies,
      lastTurnAudioAvailable: this.lastTurnAudioAvailable,
      healthLocalTts: this.health?.capabilities.localTts ?? false,
      audioFailed: this.audioFailed || !this.canPlayClips(),
    });
    const body = { clientEventId: this.newId(), text: clean, input, interruptedPatient, delivery };

    let turn: TurnView;
    try {
      turn = await this.submitWithRetry(session.sessionId, body);
    } catch (error) {
      if (!this.tokens.isCurrent(token)) return false;
      if (interruptedPatient) this.interruptedFlag = true;
      this.patch({
        turnInFlight: false,
        transcript: this.state.transcript.filter((entry) => entry.key !== entryKey),
      });
      this.settleActivity();
      this.notify('error', `Your message was not sent. ${describeError(error)}`);
      return false;
    }
    if (!this.tokens.isCurrent(token)) return false;

    this.lastTurnAudioAvailable = turn.audioAvailable;
    this.patch({
      turnInFlight: false,
      transcript: this.state.transcript.map((entry) =>
        entry.key === entryKey ? { ...entry, text: turn.student?.text ?? clean, pending: false, turnId: turn.turnId } : entry,
      ),
    });
    void this.playTurn(turn, token, submittedAt);
    return true;
  }

  /**
   * Live replies take a moment to write and voice, so the patient makes a short thinking sound at
   * once ("Mm.", "Um..."). It is queued in the avatar ahead of the reply, carries no content and is
   * not part of the transcript. Two turns out of three, rotating, so it stays natural.
   */
  private playFiller(): void {
    const avatar = this.avatar;
    if (!avatar || this.fillers.length === 0 || this.state.session?.mode !== 'live') return;
    if (!this.state.voiceReplies || this.audioFailed || !this.canPlayClips()) return;
    const turn = this.fillerTurns++;
    if (turn % 3 === 2) return;
    const filler = this.fillers[turn % this.fillers.length];
    if (filler) void avatar.speak({ data: filler.data, text: '', segmentIndex: -1 }).catch(noop);
  }

  /**
   * Live mode only (mock replies are pre-written and instant): a short pause before each further
   * sentence, and in every third multi-sentence reply the shortest thinking sound instead.
   */
  private async betweenSentences(avatar: AvatarProvider, position: number, total: number): Promise<void> {
    if (this.state.session?.mode !== 'live') return;
    if (position === 1 && total > 1) this.multiSentenceReplies += 1;
    const shortest = [...this.fillers].sort((a, b) => a.ms - b.ms)[0];
    if (position === 1 && shortest && shortest.ms <= MAX_MID_FILLER_MS && this.multiSentenceReplies % 3 === 0) {
      await avatar.speak({ data: shortest.data, text: '', segmentIndex: -1 }).catch(noop);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, SENTENCE_PAUSE_MS));
  }

  private async loadFillers(session: SessionView): Promise<void> {
    this.fillers = [];
    this.fillerTurns = 0;
    this.multiSentenceReplies = 0;
    if (session.mode !== 'live' || !session.fillers || !this.health?.capabilities.localTts) return;
    const loaded: ArrayBuffer[] = [];
    for (let index = 0; index < session.fillers; index += 1) {
      try {
        loaded.push(await this.deps.api.fetchFillerAudio(session.sessionId, index));
      } catch {
        // A missing filler only means a silent pause.
      }
      // Left the session (or started another) while loading: drop the result.
      if (this.state.session?.sessionId !== session.sessionId) return;
    }
    // A filler that runs on too long would hold up the reply queued behind it.
    this.fillers = loaded
      .map((data) => ({ data, ms: wavDurationMs(data) ?? Number.POSITIVE_INFINITY }))
      .filter((filler) => filler.ms <= MAX_FILLER_MS);
  }

  /** One retry on a network failure; the same `clientEventId` makes it idempotent. */
  private async submitWithRetry(sessionId: string, body: Parameters<ApiClient['submitTurn']>[1]): Promise<TurnView> {
    try {
      return await this.call(this.deps.api.submitTurn(sessionId, body));
    } catch (error) {
      if (!(error instanceof ApiClientError) || error.kind !== 'network') throw error;
      await new Promise((resolve) => setTimeout(resolve, 400));
      return this.call(this.deps.api.submitTurn(sessionId, body));
    }
  }

  /** Stop the patient mid-reply (button or barge-in). */
  async interrupt(): Promise<void> {
    const playback = this.stopPlayback();
    if (!playback) return;
    this.visuals.cancel();
    if (playback.started) this.interruptedFlag = true;
    this.settleActivity();
    await this.report(playback, 'interrupted', countHeardSegments(playback.completed));
  }

  async reset(): Promise<void> {
    const session = this.state.session;
    if (this.state.phase !== 'active' || !session || this.state.busy) return;
    const token = this.tokens.next();
    this.stopPlayback();
    this.visuals.forget();
    this.interruptedFlag = false;
    if (this.state.camera !== 'patient') this.patch({ camera: 'patient' });
    try {
      this.avatar?.reset();
    } catch {
      /* cosmetic only */
    }
    this.patch({ busy: 'reset', turnInFlight: false, partial: '' });
    this.setActivity('thinking');

    let fresh: SessionView;
    try {
      fresh = await this.call(this.deps.api.resetSession(session.sessionId));
    } catch (error) {
      if (!this.tokens.isCurrent(token)) return;
      this.patch({ busy: null });
      this.settleActivity();
      this.notify('error', `Reset failed. ${describeError(error)}`);
      return;
    }
    if (!this.tokens.isCurrent(token)) return;
    if (this.avatar) this.audioFailed = false;
    this.lastTurnAudioAvailable = null;
    this.patch({ busy: null, session: fresh, transcript: [], emotion: fresh.emotion });
    this.replaySession(fresh, token);
  }

  async end(): Promise<void> {
    const session = this.state.session;
    if (this.state.phase !== 'active' || !session || this.state.busy) return;
    const token = this.tokens.next();
    const cutOff = this.stopPlayback();
    this.visuals.cancel();
    this.patch({ busy: 'end', turnInFlight: false, partial: '' });
    this.setActivity('idle');
    if (cutOff) await this.report(cutOff, 'interrupted', countHeardSegments(cutOff.completed));
    if (!this.tokens.isCurrent(token)) return;

    let result: EndSessionResponse;
    try {
      result = await this.call(this.deps.api.endSession(session.sessionId, this.state.notes, documentedSymptoms(session.sessionId)));
    } catch (error) {
      if (!this.tokens.isCurrent(token)) return;
      this.patch({ busy: null });
      this.settleActivity();
      this.notify('error', `Could not end the consultation. ${describeError(error)}`);
      return;
    }
    if (!this.tokens.isCurrent(token)) return;
    this.teardown();
    this.patch({
      phase: 'ended',
      busy: null,
      summary: 'kind' in result ? null : result,
      receipt: 'kind' in result ? result : null,
      activity: 'idle',
      patientSpeaking: false,
      mic: { ...this.state.mic, on: false, starting: false },
    });
  }

  setNotes(notes: StickyNote[]): void {
    if (notes !== this.state.notes) this.patch({ notes });
  }

  dismissNotice(id: number): void {
    this.patch({ notices: this.state.notices.filter((notice) => notice.id !== id) });
  }

  // ---- playback ------------------------------------------------------------------------------

  private canPlayClips(): boolean {
    return !!this.avatar && this.avatar.capabilities.audioInputs.includes('clip');
  }

  /** Show earlier turns as text and speak the latest one (the opening line of a fresh session). */
  private replaySession(session: SessionView, token: number): void {
    const turns = session.turns;
    const last = turns[turns.length - 1];
    const history: TranscriptEntry[] = [];
    for (const turn of turns.slice(0, -1)) {
      if (turn.student) {
        history.push({
          key: this.nextEntryKey('student'),
          role: 'student',
          text: turn.student.text,
          turnId: turn.turnId,
          pending: false,
          interrupted: false,
        });
      }
      history.push({
        key: this.nextEntryKey('patient'),
        role: 'patient',
        text: turn.patient.text,
        turnId: turn.turnId,
        pending: false,
        interrupted: turn.status === 'interrupted',
      });
    }
    if (last?.student) {
      history.push({
        key: this.nextEntryKey('student'),
        role: 'student',
        text: last.student.text,
        turnId: last.turnId,
        pending: false,
        interrupted: false,
      });
    }
    this.patch({ transcript: history });
    if (!last) {
      this.settleActivity();
      return;
    }
    this.lastTurnAudioAvailable = last.audioAvailable;
    void this.playTurn(last, token, null);
  }

  private async playTurn(turn: TurnView, token: number, submittedAt: number | null): Promise<void> {
    const session = this.state.session;
    if (!session || !this.tokens.isCurrent(token)) return;
    this.applyEmotion(turn.emotion);
    this.visuals.arm(turn.turnId, turn.visuals ?? []);

    const segments = turn.patient.segments;
    const entryKey = this.nextEntryKey('patient');
    const playback: Playback = {
      token,
      turnId: turn.turnId,
      entryKey,
      segmentTexts: segments.map((segment) => segment.text),
      fullText: turn.patient.text,
      completed: [],
      started: false,
      interrupted: false,
      submittedAt,
      firstAudioMs: undefined,
      abort: new AbortController(),
    };
    const avatar = this.avatar;
    const speakAloud =
      this.state.voiceReplies && turn.audioAvailable && !this.audioFailed && segments.length > 0 && !!avatar && this.canPlayClips();

    this.patch({
      transcript: [
        ...this.state.transcript,
        {
          key: entryKey,
          role: 'patient',
          text: speakAloud ? '' : turn.patient.text,
          turnId: turn.turnId,
          pending: speakAloud,
          interrupted: false,
          ...(submittedAt !== null ? { latency: { replyMs: Math.max(0, Math.round(this.now() - submittedAt)) } } : {}),
        },
      ],
    });

    if (!speakAloud || !avatar) {
      // Text was displayed in full. Only turns still waiting for a playback report need one.
      this.visuals.showAll(turn.turnId);
      this.settleActivity();
      if (turn.status === 'pending_playback') await this.report(playback, 'ended', segments.length);
      return;
    }

    this.playback = playback;
    this.patch({ patientSpeaking: true });
    this.setActivity('thinking');

    // Streamed speech starts playing on its first piece; a whole clip only once it has all arrived.
    const streamAudio = this.deps.api.streamSegmentAudio?.bind(this.deps.api);
    const canStream = Boolean(streamAudio && this.health?.capabilities.streamingVoice && avatar.capabilities.audioInputs.includes('pcm-stream'));
    const fetchSegment = (position: number): Promise<ClipAudio> => {
      const segment = segments[position];
      const whole = (index: number) => this.deps.api.fetchSegmentAudio(session.sessionId, turn.turnId, index, playback.abort.signal).then((data): ClipAudio => ({ data }));
      const pending: Promise<ClipAudio> = !segment
        ? Promise.reject(new Error('missing segment'))
        : canStream && streamAudio
          ? streamAudio(session.sessionId, turn.turnId, segment.index, playback.abort.signal).then(
              (pcm): ClipAudio => ({ pcm }),
              // Streaming is an optimisation: if it cannot start, ask for the clip the ordinary way.
              () => whole(segment.index),
            )
          : whole(segment.index);
      pending.catch(noop); // awaited later; never an unhandled rejection if playback stops first
      return pending;
    };

    let failed = false;
    let next: Promise<ClipAudio> | null = fetchSegment(0);
    for (let position = 0; position < segments.length && next; position += 1) {
      const segment = segments[position];
      if (!segment) break;
      let audio: ClipAudio;
      try {
        audio = await next;
      } catch (error) {
        if (playback.interrupted || !this.tokens.isCurrent(token)) return;
        console.warn('[consultation] patient audio unavailable', error);
        failed = true;
        break;
      }
      if (playback.interrupted || !this.tokens.isCurrent(token)) return;
      // Fetch the following segment while this one is spoken, so there is no gap between them.
      next = position + 1 < segments.length ? fetchSegment(position + 1) : null;
      if (position > 0) {
        // Between sentences a real person pauses, and now and then hesitates ("hmmm...").
        await this.betweenSentences(avatar, position, segments.length);
        if (playback.interrupted || !this.tokens.isCurrent(token)) return;
      }
      this.reveal(playback, position + 1);

      let result: PlaybackResult;
      try {
        const speaking = avatar.speak({ ...audio, text: segment.text, segmentIndex: segment.index });
        playback.started = true;
        result = await speaking;
      } catch {
        result = { completed: false, heardMs: 0 };
      }
      if (playback.interrupted || !this.tokens.isCurrent(token)) return;
      if (!result.completed) {
        failed = true;
        break;
      }
      playback.completed.push(true);
    }

    if (this.playback === playback) this.playback = null;
    this.patch({ patientSpeaking: false });
    if (failed) {
      // Nobody interrupted, the audio just did not work. The whole reply is shown as text instead.
      this.visuals.showAll(turn.turnId);
      playback.abort.abort();
      this.audioFailed = true;
      this.revealAll(playback);
      this.notify('warning', VOICE_UNAVAILABLE_NOTICE);
    }
    this.settleActivity();
    await this.report(playback, 'ended', failed ? segments.length : countHeardSegments(playback.completed));
  }

  /**
   * Stop the current reply at once. Returns it so the caller can report how much was heard.
   * `markInterrupted` is false when the remaining text is shown instead of being lost.
   */
  private stopPlayback(markInterrupted = true): Playback | null {
    const playback = this.playback;
    if (!playback) return null;
    playback.interrupted = true;
    this.playback = null;
    playback.abort.abort();
    try {
      this.avatar?.interrupt();
    } catch {
      /* nothing audible left either way */
    }
    const cutShort = countHeardSegments(playback.completed) < playback.segmentTexts.length;
    this.patch({
      patientSpeaking: false,
      transcript: this.state.transcript.map((entry) =>
        entry.key === playback.entryKey
          ? { ...entry, pending: false, interrupted: markInterrupted && cutShort }
          : entry,
      ),
    });
    return playback;
  }

  private reveal(playback: Playback, count: number): void {
    const all = count >= playback.segmentTexts.length;
    const text = all ? playback.fullText : playback.segmentTexts.slice(0, count).join(' ');
    this.patch({
      transcript: this.state.transcript.map((entry) =>
        entry.key === playback.entryKey ? { ...entry, text, pending: false } : entry,
      ),
    });
  }

  private revealAll(playback: Playback): void {
    this.reveal(playback, playback.segmentTexts.length);
  }

  /** Playback reports never block or break the conversation. */
  private async report(playback: Playback, status: PlaybackReport['status'], heardSegments: number): Promise<void> {
    const session = this.state.session;
    if (!session) return;
    const body: PlaybackReport = { status, heardSegments };
    if (playback.firstAudioMs !== undefined) body.firstAudioMs = playback.firstAudioMs;
    const tokenAtReport = this.tokens.current();
    try {
      const ack = await this.call(this.deps.api.reportPlayback(session.sessionId, playback.turnId, body));
      // Only the newest turn may move the visible emotion.
      if (ack.accepted && this.tokens.isCurrent(tokenAtReport) && tokenAtReport === playback.token) {
        this.applyEmotion(ack.emotion);
      }
    } catch (error) {
      console.warn('[consultation] playback report failed', error);
      if (this.tokens.isCurrent(tokenAtReport)) {
        this.notify('warning', 'Could not confirm with the server what was heard.');
      }
    }
  }

  // ---- helpers -------------------------------------------------------------------------------

  /** Tracks whether the server is reachable, for the connection indicator. */
  private async call<T>(request: Promise<T>): Promise<T> {
    try {
      const value = await request;
      if (this.state.connection !== 'online') this.patch({ connection: 'online' });
      return value;
    } catch (error) {
      const unreachable = error instanceof ApiClientError && (error.kind === 'network' || error.status >= 502);
      if (unreachable && this.state.connection !== 'offline') this.patch({ connection: 'offline' });
      throw error;
    }
  }

  private notify(tone: NoticeTone, text: string): void {
    if (this.state.notices.some((notice) => notice.text === text)) return;
    this.noticeSeq += 1;
    this.patch({ notices: [...this.state.notices, { id: this.noticeSeq, tone, text }].slice(-4) });
  }

  private nextEntryKey(role: string): string {
    this.entrySeq += 1;
    return `${role}-${this.entrySeq}`;
  }
}

/** Thinking sounds are drawn out on purpose; anything longer would hold up the reply. */
const MAX_FILLER_MS = 3000;
const MAX_MID_FILLER_MS = 2200;
/** Pause between two sentences of a live reply. */
const SENTENCE_PAUSE_MS = 350;

/** Duration of a PCM WAV from its header, or null when it is not one. */
export function wavDurationMs(data: ArrayBuffer): number | null {
  if (data.byteLength < 44) return null;
  const view = new DataView(data);
  const tag = (offset: number) => String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  const byteRate = view.getUint32(28, true);
  if (byteRate === 0) return null;
  // Walk the chunks to find "data" (some encoders add extra chunks before it).
  for (let offset = 12; offset + 8 <= data.byteLength; ) {
    const size = view.getUint32(offset + 4, true);
    if (tag(offset) === 'data') return (Math.min(size, data.byteLength - offset - 8) / byteRate) * 1000;
    offset += 8 + size + (size % 2);
  }
  return null;
}

