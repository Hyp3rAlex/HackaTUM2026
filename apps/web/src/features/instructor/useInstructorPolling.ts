import type { InstructorView } from '@vip/shared';
import { useEffect, useState } from 'react';
import { ApiClientError, api, describeError } from '../../api/client';

export const POLL_INTERVAL_MS = 1500;

export interface InstructorPolling {
  data: InstructorView | null;
  error: string | null;
  /** False while the tab is hidden: polling is paused. */
  live: boolean;
  updatedAt: number | null;
}

/** Polls the instructor endpoint. Pauses while the tab is hidden and stops on unmount. */
export function useInstructorPolling(sessionId: string): InstructorPolling {
  const [result, setResult] = useState<InstructorPolling>({ data: null, error: null, live: true, updatedAt: null });

  useEffect(() => {
    let stopped = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = new AbortController();

    const tick = async () => {
      if (stopped || inFlight || document.hidden) return;
      inFlight = true;
      try {
        const data = await api.getInstructorView(sessionId, abort.signal);
        if (!stopped) setResult((previous) => ({ ...previous, data, error: null, updatedAt: Date.now() }));
      } catch (error) {
        if (stopped || (error instanceof ApiClientError && error.kind === 'aborted')) return;
        setResult((previous) => ({ ...previous, error: describeError(error) }));
      } finally {
        inFlight = false;
        if (!stopped && !document.hidden) timer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
      }
    };

    const onVisibility = () => {
      clearTimeout(timer);
      setResult((previous) => ({ ...previous, live: !document.hidden }));
      if (!document.hidden) void tick();
    };

    document.addEventListener('visibilitychange', onVisibility);
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      abort.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [sessionId]);

  return result;
}
