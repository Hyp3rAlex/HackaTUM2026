import type { CameraTarget, CaseSummaryView, HealthView } from '@vip/shared';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import { flushSync } from 'react-dom';
import { api } from '../../api/client';
import { createAvatarProvider, createFallbackAvatarProvider, createVoiceProvider } from '../../providers';
import { ConsultationController } from './controller';
import type { ConsultationState, StartOptions, StickyNote } from './controller';
import { withRecordingLens } from './lensTestAvatar';

export interface ConsultationActions {
  /** Call directly from the click handler of "Start consultation". */
  start(caseSummary: CaseSummaryView, personaId: string, health: HealthView | null, options?: StartOptions): void;
  submit(text: string): Promise<boolean>;
  interrupt(): void;
  toggleMic(): void;
  setVoiceReplies(on: boolean): void;
  reset(): void;
  end(): void;
  leave(): void;
  dismissNotice(id: number): void;
  setNotes(notes: StickyNote[]): void;
  /** Local only: moves the camera, sends nothing. */
  setCamera(target: CameraTarget): void;
  setAutoFocus(on: boolean): void;
}

export interface Consultation {
  state: ConsultationState;
  actions: ConsultationActions;
  /** Attach to the element the avatar renders into. */
  stageRef: RefObject<HTMLDivElement | null>;
}

export function useConsultation(): Consultation {
  const [controller] = useState(
    () =>
      new ConsultationController({
        api,
        createAvatar: () => {
          const avatar = createAvatarProvider();
          // Development aid for automated checks; absent from production builds.
          if (import.meta.env.DEV) (window as unknown as { __vipAvatar?: unknown }).__vipAvatar = avatar;
          if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('lens-test')) return withRecordingLens(avatar);
          return avatar;
        },
        createFallbackAvatar: () => createFallbackAvatarProvider(),
        createVoice: () => createVoiceProvider(),
      }),
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => controller.dispose(), [controller]);

  const start = useCallback<ConsultationActions['start']>(
    (caseSummary, personaId, health, options) => {
      // Render the room synchronously so the avatar stage exists while we are still inside the
      // user's click: `avatar.init` needs that gesture to be allowed to start audio.
      flushSync(() => controller.prepare(caseSummary, health));
      void controller.begin(personaId, stageRef.current, options);
    },
    [controller],
  );

  const actions = useMemo<ConsultationActions>(
    () => ({
      start,
      submit: (text) => controller.submit(text, 'typed'),
      interrupt: () => void controller.interrupt(),
      toggleMic: () => void controller.toggleMic(),
      setVoiceReplies: (on) => controller.setVoiceReplies(on),
      reset: () => void controller.reset(),
      end: () => void controller.end(),
      leave: () => controller.leave(),
      dismissNotice: (id) => controller.dismissNotice(id),
      setNotes: (notes) => controller.setNotes(notes),
      setCamera: (target) => controller.setCamera(target),
      setAutoFocus: (on) => controller.setAutoFocus(on),
    }),
    [controller, start],
  );

  return { state, actions, stageRef };
}
