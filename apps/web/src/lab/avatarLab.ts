/**
 * Standalone test page for LocalAvatarProvider (no React). Open /avatar-lab.html on the dev server.
 * Query parameters: ?model=<url> overrides the GLB, ?view=head|upper|mid|full the camera,
 * ?distance=<metres> the camera offset.
 * The active provider is exposed as `window.__vipAvatar`, a record of events and speak results as
 * `window.__vipLab`, for manual poking and automated checks.
 */
import type { CameraTarget, ClinicalGesture, EmotionLabel } from '@vip/shared';
import { LocalAvatarProvider } from '../providers/avatar/local';
import type { AvatarActivity, AvatarEvent, PlaybackResult } from '../providers/types';

interface LabRecord {
  events: Array<AvatarEvent & { at: number }>;
  results: Array<{ label: string; result: PlaybackResult; at: number }>;
  initError: string | null;
  ready: boolean;
}

declare global {
  interface Window {
    __vipAvatar?: LocalAvatarProvider;
    __vipLab?: LabRecord;
  }
}

const FIXTURES = ['/fixtures/patient-test.wav', '/fixtures/patient-test-2.wav'] as const;
const EMOTIONS: readonly EmotionLabel[] = ['neutral', 'guarded', 'worried', 'scared', 'relieved'];
const ACTIVITIES: readonly AvatarActivity[] = ['idle', 'listening', 'thinking', 'speaking'];

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing element #${id}`);
  return found as T;
};

const stage = element<HTMLDivElement>('stage');
const statusBox = element<HTMLPreElement>('status');
const statsBox = element<HTMLPreElement>('stats');
const logBox = element<HTMLPreElement>('log');
const buttons = {
  init: element<HTMLButtonElement>('init'),
  play1: element<HTMLButtonElement>('play1'),
  play12: element<HTMLButtonElement>('play12'),
  interrupt: element<HTMLButtonElement>('interrupt'),
  emotion: element<HTMLButtonElement>('emotion'),
  activity: element<HTMLButtonElement>('activity'),
  temple: element<HTMLButtonElement>('temple'),
  reset: element<HTMLButtonElement>('reset'),
  dispose: element<HTMLButtonElement>('dispose'),
};

const record: LabRecord = { events: [], results: [], initError: null, ready: false };
window.__vipLab = record;

let provider: LocalAvatarProvider | null = null;
let emotionIndex = 0;
let activityIndex = 0;
let segmentIndex = 0;
const clipCache = new Map<string, ArrayBuffer>();

function log(line: string): void {
  const stamp = (performance.now() / 1000).toFixed(2).padStart(7);
  logBox.textContent = `${stamp}s  ${line}\n${logBox.textContent ?? ''}`.slice(0, 6000);
}

function setReady(ready: boolean): void {
  record.ready = ready;
  buttons.init.disabled = ready;
  for (const key of ['play1', 'play12', 'interrupt', 'emotion', 'activity', 'temple', 'reset', 'dispose'] as const) {
    buttons[key].disabled = !ready;
  }
}

async function loadClip(url: string): Promise<ArrayBuffer> {
  const cached = clipCache.get(url);
  if (cached) return cached;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not fetch ${url}: HTTP ${response.status}`);
  const data = await response.arrayBuffer();
  clipCache.set(url, data);
  return data;
}

async function play(url: string, label: string): Promise<void> {
  const active = provider;
  if (!active) return;
  const data = await loadClip(url);
  const result = await active.speak({ data, text: label, segmentIndex: segmentIndex++ });
  record.results.push({ label, result, at: performance.now() });
  log(
    `speak(${label}) -> completed=${result.completed} heardMs=${result.heardMs.toFixed(0)} durationMs=${result.durationMs?.toFixed(0) ?? 'n/a'}`,
  );
}

buttons.init.addEventListener('click', async () => {
  const params = new URLSearchParams(location.search);
  const settings: Record<string, unknown> = {};
  const model = params.get('model');
  const view = params.get('view');
  if (model) settings.modelUrl = model;
  if (view) settings.cameraView = view;
  const distance = params.get('distance');
  if (distance) settings.cameraDistance = Number(distance);

  const next = new LocalAvatarProvider();
  next.on((event) => {
    record.events.push({ ...event, at: performance.now() });
    log(`event ${JSON.stringify(event)}`);
  });
  buttons.init.disabled = true;
  statusBox.textContent = 'Loading avatar (37 MB on first load) ...';
  const startedAt = performance.now();
  try {
    await next.init({ container: stage, settings });
    provider = next;
    window.__vipAvatar = next;
    record.initError = null;
    setReady(true);
    statusBox.textContent = `Ready in ${((performance.now() - startedAt) / 1000).toFixed(1)} s. capabilities = ${JSON.stringify(next.capabilities)}`;
    await Promise.all(FIXTURES.map((url) => loadClip(url)));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    record.initError = message;
    statusBox.textContent = `Init failed: ${message}`;
    buttons.init.disabled = false;
  }
});

buttons.play1.addEventListener('click', () => void play(FIXTURES[0], 'fixture-1'));
buttons.play12.addEventListener('click', () => {
  // Both are handed over immediately; the provider must queue the second behind the first.
  void play(FIXTURES[0], 'fixture-1');
  void play(FIXTURES[1], 'fixture-2');
});
buttons.interrupt.addEventListener('click', () => {
  const result = provider?.interrupt() ?? null;
  log(`interrupt() -> ${JSON.stringify(result)}`);
});
buttons.emotion.addEventListener('click', () => {
  emotionIndex = (emotionIndex + 1) % EMOTIONS.length;
  const emotion = EMOTIONS[emotionIndex] ?? 'neutral';
  log(`setEmotion(${emotion}) -> ${String(provider?.setEmotion(emotion))}`);
});
buttons.activity.addEventListener('click', () => {
  activityIndex = (activityIndex + 1) % ACTIVITIES.length;
  const activity = ACTIVITIES[activityIndex] ?? 'idle';
  provider?.setActivity(activity);
  log(`setActivity(${activity})`);
});
buttons.temple.addEventListener('click', () => {
  log(`playBodyGesture(hand_temple) -> ${String(provider?.playBodyGesture?.('hand_temple'))}`);
});
buttons.reset.addEventListener('click', () => {
  provider?.reset();
  emotionIndex = 0;
  activityIndex = 0;
  log('reset()');
});
buttons.dispose.addEventListener('click', () => {
  provider?.dispose();
  provider = null;
  delete window.__vipAvatar;
  setReady(false);
  statusBox.textContent = 'Disposed. Click Init to start again.';
  log('dispose()');
});

// Clinical Lens: one button per camera view and gesture the provider says it supports.
function lensButtons(containerId: string, labels: readonly string[], run: (label: string) => boolean | undefined): void {
  const container = element<HTMLDivElement>(containerId);
  container.replaceChildren(
    ...labels.map((label) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.dataset.lens = label;
      button.addEventListener('click', () => log(`${containerId === 'lens-cameras' ? 'setCameraTarget' : 'playClinicalGesture'}(${label}) -> ${String(run(label))}`));
      return button;
    }),
  );
}
const lensProbe = new LocalAvatarProvider();
lensButtons('lens-cameras', lensProbe.capabilities.cameraTargets, (label) => provider?.setCameraTarget(label as CameraTarget));
lensButtons('lens-gestures', lensProbe.capabilities.clinicalGestures, (label) => provider?.playClinicalGesture(label as ClinicalGesture));

setInterval(() => {
  statsBox.textContent = provider ? JSON.stringify(provider.getDebugStats(), null, 2) : '—';
}, 200);
