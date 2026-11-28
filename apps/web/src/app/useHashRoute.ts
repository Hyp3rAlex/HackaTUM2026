import { useSyncExternalStore } from 'react';
import type { Purpose } from '@vip/shared';

export type Route =
  | { name: 'home' }
  | { name: 'cases' }
  | { name: 'setup'; purpose: Purpose; caseId?: string; personaId?: string }
  | { name: 'progress' }
  | { name: 'review'; recordId: string }
  | { name: 'exams' }
  | { name: 'runs' }
  | { name: 'compare' }
  | { name: 'instructor'; sessionId: string };

function decode(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/**
 * Student workspace: `#/`, `#/cases`, `#/practice`, `#/exam`, `#/progress`, `#/progress/<id>`.
 * Instructor workspace: `#/instructor/exams`, `#/instructor/history`, `#/instructor/<sessionId>`.
 * Anything unknown falls back to the overview.
 */
export function parseRoute(hash: string): Route {
  const [path = '', query = ''] = hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const [first, second] = parts;

  if (first === 'instructor') {
    if (!second || second === 'exams') return { name: 'exams' };
    if (second === 'history') return { name: 'runs' };
    if (second === 'compare') return { name: 'compare' };
    const sessionId = decode(second);
    return sessionId ? { name: 'instructor', sessionId } : { name: 'home' };
  }
  if (first === 'cases') return { name: 'cases' };
  if (first === 'practice' || first === 'exam') {
    const params = new URLSearchParams(query);
    return {
      name: 'setup',
      purpose: first === 'exam' ? 'exam' : 'practice',
      caseId: params.get('case') ?? undefined,
      personaId: params.get('persona') ?? undefined,
    };
  }
  if (first === 'progress') {
    const recordId = decode(second);
    return recordId ? { name: 'review', recordId } : { name: 'progress' };
  }
  return { name: 'home' };
}

const enc = encodeURIComponent;
export const instructorHref = (sessionId: string): string => `#/instructor/${enc(sessionId)}`;
export const EXAMS_HREF = '#/instructor/exams';
export const reviewHref = (recordId: string): string => `#/progress/${enc(recordId)}`;
export function setupHref(purpose: Purpose, caseId?: string, personaId?: string): string {
  const params = new URLSearchParams();
  if (caseId) params.set('case', caseId);
  if (personaId) params.set('persona', personaId);
  const query = params.toString();
  return `#/${purpose === 'exam' ? 'exam' : 'practice'}${query ? `?${query}` : ''}`;
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useHashRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
