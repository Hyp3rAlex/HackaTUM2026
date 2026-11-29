import type { VoiceCapabilities, VoiceEvent, VoiceProvider, VoiceState } from '../types';

/**
 * Speech INPUT via the browser Web Speech API (SpeechRecognition / webkitSpeechRecognition).
 *
 * PRIVACY / SCOPE: in Chrome this API streams the microphone audio to Google's servers for
 * recognition. It is a convenience for mock mode (speak instead of type), NOT the live voice path;
 * live voice is the Realtime provider. Firefox has no implementation: `capabilities.microphone` is
 * then false and `start()` rejects, and the app keeps working with typed input.
 *
 * There is no speech output here (`output: 'clips'`): patient audio arrives as clips from the API
 * and is played by the avatar provider.
 */

// Minimal structural typings; lib.dom does not reliably ship the SpeechRecognition constructors.
interface RecognitionAlternative {
  readonly transcript: string;
}
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: RecognitionAlternative | undefined;
}
interface RecognitionResultEvent {
  readonly resultIndex: number;
  readonly results: { readonly length: number; readonly [index: number]: RecognitionResult | undefined };
}
interface RecognitionErrorEvent {
  readonly error: string;
  readonly message?: string;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

const UNSUPPORTED = 'Speech input is not available in this browser (no Web Speech API). Use typed input.';
const RESTART_DELAY_MS = 250;
/** Sessions shorter than this count as failed starts. */
const QUICK_END_MS = 1000;
const MAX_QUICK_ENDS = 5;

export class LocalVoiceProvider implements VoiceProvider {
  readonly id = 'local';
  readonly capabilities: VoiceCapabilities;

  private readonly Ctor: RecognitionConstructor | null;
  private currentState: VoiceState;
  private listeners = new Set<(event: VoiceEvent) => void>();
  private recognition: Recognition | null = null;
  /** True between start() and stop(): recognition should be running (or restarting). */
  private wanted = false;
  private muted = false;
  private hearing = false;
  private sessionStartedAt = 0;
  private quickEnds = 0;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  /** Settles a start that is still waiting for the browser when the session is aborted. */
  private cancelPendingStart: (() => void) | null = null;

  static isSupported(): boolean {
    return recognitionConstructor() !== null;
  }

  constructor() {
    this.Ctor = recognitionConstructor();
    this.capabilities = {
      microphone: this.Ctor !== null,
      output: 'clips',
      // The recogniser decides when an utterance is final; the app needs no end-of-speech logic.
      turnDetection: this.Ctor !== null,
    };
    this.currentState = this.Ctor ? 'idle' : 'unavailable';
  }

  get state(): VoiceState {
    return this.currentState;
  }

  start(): Promise<void> {
    if (!this.Ctor) return Promise.reject(new Error(UNSUPPORTED));
    if (this.wanted) return Promise.resolve();
    this.wanted = true;
    this.quickEnds = 0;
    this.setState('starting');
    return this.begin();
  }

  async stop(): Promise<void> {
    this.wanted = false;
    this.clearRestart();
    this.abortRecognition();
    this.hearing = false;
    if (this.Ctor) this.setState('idle');
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (!this.wanted) return;
    if (muted) {
      // Stop recognising entirely: nothing is emitted and no audio leaves the machine while muted.
      this.clearRestart();
      this.abortRecognition();
      this.hearing = false;
      this.setState('muted');
    } else {
      this.setState('starting');
      void this.begin().catch(() => undefined);
    }
  }

  on(listener: (event: VoiceEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ---- internals -------------------------------------------------------------------------------

  /** Starts one recognition session. Resolves when the browser reports it started. */
  private begin(): Promise<void> {
    const Ctor = this.Ctor;
    if (!Ctor) return Promise.reject(new Error(UNSUPPORTED));
    this.abortRecognition();

    return new Promise<void>((resolve, reject) => {
      const recognition = new Ctor();
      recognition.lang = 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      this.recognition = recognition;
      let started = false;
      let fatal = false;
      const isCurrent = () => this.recognition === recognition;
      this.cancelPendingStart = resolve;

      recognition.onstart = () => {
        if (!isCurrent()) return;
        started = true;
        this.sessionStartedAt = performance.now();
        this.setState('listening');
        resolve();
      };

      recognition.onspeechstart = () => {
        if (isCurrent()) this.markHearing();
      };

      recognition.onspeechend = () => {
        if (!isCurrent()) return;
        this.hearing = false;
        if (this.currentState === 'hearing') this.setState('listening');
      };

      recognition.onresult = (event) => {
        if (!isCurrent() || this.muted || !this.wanted) return;
        let finalText = '';
        let interimText = '';
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result?.[0]?.transcript ?? '';
          if (result?.isFinal) finalText += transcript;
          else interimText += transcript;
        }
        const partial = interimText.trim();
        const utterance = finalText.trim();
        // Chrome fires `speechstart` only once per session; any new result also means speech.
        if (partial !== '' || utterance !== '') this.markHearing();
        if (partial !== '') this.emit({ type: 'partial', text: partial });
        if (utterance !== '') {
          this.emit({ type: 'utterance', text: utterance });
          if (partial === '') {
            this.hearing = false;
            this.setState('listening');
          }
        }
      };

      recognition.onerror = (event) => {
        if (!isCurrent()) return;
        const failure = describeError(event.error);
        if (!failure) return; // `aborted`: caused by our own stop/mute
        fatal = !failure.recoverable;
        if (fatal) {
          this.wanted = false;
          this.setState('error');
        }
        this.emit({ type: 'error', message: failure.message, recoverable: failure.recoverable });
        if (!started) reject(new Error(failure.message));
      };

      recognition.onend = () => {
        if (!isCurrent()) return;
        this.recognition = null;
        this.hearing = false;
        if (!started && !fatal) reject(new Error('Speech recognition ended before it started.'));
        if (fatal || !this.wanted || this.muted) return;

        // Chrome ends a continuous session on its own (silence, ~60 s limit, network hiccup).
        this.quickEnds = performance.now() - this.sessionStartedAt < QUICK_END_MS || !started ? this.quickEnds + 1 : 0;
        if (this.quickEnds >= MAX_QUICK_ENDS) {
          this.wanted = false;
          this.setState('error');
          this.emit({
            type: 'error',
            message: 'Speech recognition keeps stopping. Use typed input or try again.',
            recoverable: false,
          });
          return;
        }
        this.setState('starting');
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (this.wanted && !this.muted) void this.begin().catch(() => undefined);
        }, RESTART_DELAY_MS * (this.quickEnds + 1));
      };

      try {
        recognition.start();
      } catch (error) {
        this.recognition = null;
        this.wanted = false;
        this.setState('error');
        const message = error instanceof Error ? error.message : 'Speech recognition could not start.';
        this.emit({ type: 'error', message, recoverable: false });
        reject(new Error(message));
      }
    });
  }

  private markHearing(): void {
    if (this.muted || !this.wanted || this.hearing) return;
    this.hearing = true;
    this.setState('hearing');
    this.emit({ type: 'speech_started' });
  }

  private abortRecognition(): void {
    const recognition = this.recognition;
    if (!recognition) return;
    // Detach first so the pending `end`/`error` events of this session are ignored.
    this.recognition = null;
    this.cancelPendingStart?.();
    this.cancelPendingStart = null;
    recognition.onstart = null;
    recognition.onend = null;
    recognition.onerror = null;
    recognition.onresult = null;
    recognition.onspeechstart = null;
    recognition.onspeechend = null;
    try {
      recognition.abort();
    } catch {
      /* not running */
    }
  }

  private clearRestart(): void {
    if (this.restartTimer !== null) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private setState(state: VoiceState): void {
    if (this.currentState === state) return;
    this.currentState = state;
    this.emit({ type: 'state', state });
  }

  private emit(event: VoiceEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

function describeError(code: string): { message: string; recoverable: boolean } | null {
  switch (code) {
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return { message: 'Microphone permission was denied. Allow the microphone or use typed input.', recoverable: false };
    case 'audio-capture':
      return { message: 'No microphone was found. Use typed input.', recoverable: false };
    case 'language-not-supported':
      return { message: 'Speech recognition does not support en-US in this browser.', recoverable: false };
    case 'no-speech':
      return { message: 'No speech was detected.', recoverable: true };
    case 'network':
      return { message: 'Speech recognition lost its network connection; retrying.', recoverable: true };
    default:
      return { message: `Speech recognition error: ${code}`, recoverable: true };
  }
}
