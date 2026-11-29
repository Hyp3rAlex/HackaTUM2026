import type { CaseSummaryView, HealthView } from '@vip/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, describeError } from '../api/client';

export type Catalog =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; cases: CaseSummaryView[]; health: HealthView | null; healthError: string | null };

/** Shared between screens so moving around the workspace does not refetch the same two endpoints. */
let cached: Extract<Catalog, { status: 'ready' }> | null = null;

/** Cases and server status. `retry` refetches; a successful result is reused by other screens. */
export function useCatalog(): { catalog: Catalog; retry: () => void } {
  const [catalog, setCatalog] = useState<Catalog>(() => cached ?? { status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (cached && attempt === 0) return;
    const abort = new AbortController();
    setCatalog({ status: 'loading' });
    Promise.allSettled([api.health(abort.signal), api.listCases(abort.signal)]).then(([health, cases]) => {
      if (abort.signal.aborted) return;
      if (cases.status === 'rejected') {
        setCatalog({ status: 'error', message: describeError(cases.reason) });
        return;
      }
      cached = {
        status: 'ready',
        cases: cases.value,
        health: health.status === 'fulfilled' ? health.value : null,
        healthError: health.status === 'rejected' ? describeError(health.reason) : null,
      };
      setCatalog(cached);
    });
    return () => abort.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    cached = null;
    setAttempt((value) => value + 1);
  }, []);
  return { catalog, retry };
}
