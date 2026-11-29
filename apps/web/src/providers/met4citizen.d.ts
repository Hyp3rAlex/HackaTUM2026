/**
 * Minimal typings for the two untyped met4citizen libraries. Only the members the avatar
 * provider uses are declared; names and signatures were read from the v1.8.2 / v1.1.0 sources.
 */

declare module '@met4citizen/talkinghead' {
  export interface TalkingHeadMorphTarget {
    /** Animation value, consumed on the next frame. */
    newvalue: number | null;
    /** Value overriding animations (not `fixed`). */
    realtime: number | null;
    /** Value currently applied to the mesh. */
    applied: number;
    value: number;
    needsUpdate: boolean;
  }

  export interface TalkingHeadMood {
    baseline: Record<string, number>;
    speech: { deltaRate: number; deltaPitch: number; deltaVolume: number };
    anims: Array<Record<string, unknown> & { name: string }>;
  }

  export interface TalkingHeadOptions {
    lipsyncModules?: string[];
    lipsyncLang?: string;
    audioCtx?: AudioContext | null;
    modelRoot?: string;
    modelPixelRatio?: number;
    modelFPS?: number;
    modelMovementFactor?: number;
    cameraView?: 'full' | 'mid' | 'upper' | 'head';
    cameraDistance?: number;
    cameraX?: number;
    cameraY?: number;
    cameraRotateEnable?: boolean;
    cameraPanEnable?: boolean;
    cameraZoomEnable?: boolean;
    lightAmbientIntensity?: number;
    lightDirectIntensity?: number;
    avatarMood?: string;
    avatarMute?: boolean;
    avatarIdleEyeContact?: number;
    avatarIdleHeadMove?: number;
    avatarSpeakingEyeContact?: number;
    avatarSpeakingHeadMove?: number;
    update?: ((dtMs: number) => void) | null;
    [key: string]: unknown;
  }

  export interface TalkingHeadAvatar {
    url: string;
    body?: 'M' | 'F';
    avatarMood?: string;
    lipsyncLang?: string;
    baseline?: Record<string, number>;
    [key: string]: unknown;
  }

  export class TalkingHead {
    constructor(node: HTMLElement, options?: TalkingHeadOptions | null);
    opt: TalkingHeadOptions;
    audioCtx: AudioContext;
    /** Speech sources connect here: analyser -> speech gain -> reverb -> destination. */
    audioAnalyzerNode: AnalyserNode;
    audioSpeechGainNode: GainNode;
    mtAvatar: Record<string, TalkingHeadMorphTarget>;
    animMoods: Record<string, TalkingHeadMood>;
    isSpeaking: boolean;
    isRunning: boolean;
    stateName: string;
    /** Name of the active mood. (`getMood()` returns the configured start mood instead.) */
    moodName: string;
    /** Active camera view: 'head' | 'upper' | 'mid' | 'full'. */
    viewName: 'full' | 'mid' | 'upper' | 'head';
    /** Estimated from the eye level on load: eye height + 0.2 m. */
    avatarHeight: number;
    camera: { fov: number; position: { y: number } } | null;
    armature: unknown;
    renderer: { info: { render: { frame: number } }; toneMappingExposure: number; shadowMap: { enabled: boolean; type: number } } | null;
    /** The key light (THREE.DirectionalLight). */
    lightDirect: unknown;
    /** The loaded avatar's root object (THREE.Object3D). */
    armature: unknown;
    scene: { add(object: unknown): void; environmentIntensity?: number } | null;
    setLighting(options: Record<string, number>): void;
    lookAt(x: number, y: number, ms: number): void;
    nodeAvatar: HTMLElement;

    showAvatar(avatar: TalkingHeadAvatar, onprogress?: ((event: ProgressEvent) => void) | null): Promise<void>;
    setView(view: 'full' | 'mid' | 'upper' | 'head', options?: Record<string, unknown> | null): void;
    setMood(mood: string): void;
    getMood(): string;
    getMoodNames(): string[];
    stopSpeaking(): void;
    resetLips(): void;
    lookAtCamera(ms: number): void;
    lookAhead(ms: number): void;
    makeEyeContact(ms: number): void;
    /** Hand gesture ('shrug', 'side', ...) or animated emoji ('😒', 'yes', ...). Unknown names do nothing. */
    playGesture(name: string, durationSec?: number, mirror?: boolean, transitionMs?: number): void;
    stopGesture(transitionMs?: number): void;
    /** Hand gestures by name; custom ones can be added at runtime. */
    gestureTemplates: Record<string, Record<string, { x: number; y: number; z: number }>>;
    start(): void;
    stop(): void;
    dispose(): void;
  }
}

declare module '@met4citizen/headaudio/dist/headaudio.min.mjs' {
  export interface HeadAudioOptions {
    visemeMinMs?: number;
    visemeRampMs?: number;
    visemeEasingSharpness?: number;
    visemeMaxs?: number[];
    processorOptions?: Record<string, unknown>;
    parameterData?: Record<string, number>;
  }

  /** AudioWorkletNode with one mono input and no output. Register the worklet module first. */
  export class HeadAudio extends AudioWorkletNode {
    constructor(audioCtx: AudioContext, options?: HeadAudioOptions | null);
    visemeNames: string[];
    visemeAlphas: number[];
    visemeActive: number;
    onvalue: ((key: string, value: number) => void) | null;
    onstarted: ((data: unknown) => void) | null;
    onended: ((data: unknown) => void) | null;
    loadModel(url: string, reset?: boolean): Promise<void>;
    /** Advance viseme easing; call once per rendered frame with the frame time in ms. */
    update(dtMs: number): void;
    start(): void;
    stop(): void;
  }
}
