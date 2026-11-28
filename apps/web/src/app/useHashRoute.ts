import { useSyncExternalStore } from 'react';

export type Route = { name: 'home' } | { name: 'instructor'; sessionId: string };

/** `#/instructor/<sessionId>` opens the instructor view; everything else is the student app. */
export function parseRoute(hash: string): Route {
  const match = /^#\/instructor\/([^/?#]+)/.exec(hash);
  if (match?.[1]) {
    try {
      return { name: 'instructor', sessionId: decodeURIComponent(match[1]) };
    } catch {
      return { name: 'home' };
    }
  }
  return { name: 'home' };
}

export const instructorHref = (sessionId: string): string => `#/instructor/${encodeURIComponent(sessionId)}`;

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useHashRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
