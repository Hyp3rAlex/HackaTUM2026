const KEY = 'sentia.learner-id';
let memory: string | null = null;

/**
 * An anonymous id this browser makes up for itself, so the server can keep "your" runs together.
 * It is not an account and not a secret: it only separates learners on a shared demo server.
 * Clearing site data creates a new one, and the old history can no longer be reached.
 */
export function learnerId(): string {
  if (memory) return memory;
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored && /^[A-Za-z0-9-]{8,64}$/.test(stored)) return (memory = stored);
  } catch {
    /* storage blocked: fall through to an id for this visit only */
  }
  memory = crypto.randomUUID();
  try {
    window.localStorage.setItem(KEY, memory);
  } catch {
    /* kept in memory for this visit */
  }
  return memory;
}
