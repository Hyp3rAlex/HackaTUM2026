import type { PatientSession } from '@vip/patient-engine';

interface Entry {
  session: PatientSession;
  touchedAt: number;
}

/** In-memory sessions with a size cap and idle expiry. Nothing is persisted. */
export class SessionStore {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxSessions: number,
    private readonly ttlMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  add(session: PatientSession): void {
    this.sweep();
    while (this.entries.size >= this.maxSessions) {
      // Map keeps insertion order and `get` re-inserts, so the first key is the least recently used.
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(session.sessionId, { session, touchedAt: this.now() });
  }

  get(sessionId: string): PatientSession | undefined {
    const entry = this.entries.get(sessionId);
    if (!entry) return undefined;
    if (this.now() - entry.touchedAt > this.ttlMs) {
      this.entries.delete(sessionId);
      return undefined;
    }
    this.entries.delete(sessionId);
    this.entries.set(sessionId, { session: entry.session, touchedAt: this.now() });
    return entry.session;
  }

  /** Every live session, without refreshing its idle timer. */
  all(): PatientSession[] {
    this.sweep();
    return [...this.entries.values()].map((entry) => entry.session);
  }

  get size(): number {
    return this.entries.size;
  }

  private sweep(): void {
    const cutoff = this.now() - this.ttlMs;
    for (const [id, entry] of this.entries) if (entry.touchedAt < cutoff) this.entries.delete(id);
  }
}
