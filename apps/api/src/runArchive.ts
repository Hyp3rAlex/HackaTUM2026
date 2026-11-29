import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RunRecord } from '@vip/shared';
import { z } from 'zod';

/** What is kept per run: the learner's own view, plus coverage for the instructor's list. */
const Stored = z.object({
  learnerId: z.string(),
  record: RunRecord,
  instructor: z.object({
    persona: z.string(),
    turns: z.number().int(),
    coverage: z.object({ found: z.number().int(), total: z.number().int() }),
  }),
});
export type StoredRun = z.infer<typeof Stored>;

/** Both ids become path segments, so both are checked against a strict pattern first. */
const SAFE_SESSION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SAFE_LEARNER = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Finished practice and exam runs as JSON files (`<dir>/<learnerId>/<sessionId>.json`), so the
 * history survives reloads and server restarts. A file store is enough for a prototype and needs no
 * database service; swapping it for one means reimplementing these four methods.
 *
 * Contents: synthetic patient data, the student's own notes, and what was said. No account data.
 */
export class RunArchive {
  constructor(
    private readonly dir: string,
    private readonly warn: (message: string) => void = () => {},
    /** Oldest runs beyond this are dropped per learner. */
    private readonly maxPerLearner = 200,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  save(run: StoredRun): void {
    if (!SAFE_LEARNER.test(run.learnerId) || !SAFE_SESSION.test(run.record.id)) return;
    const folder = join(this.dir, run.learnerId);
    mkdirSync(folder, { recursive: true });
    const target = join(folder, `${run.record.id}.json`);
    writeFileSync(`${target}.tmp`, JSON.stringify(run));
    renameSync(`${target}.tmp`, target);
    this.prune(run.learnerId);
  }

  /** Newest first. */
  list(learnerId: string): StoredRun[] {
    if (!SAFE_LEARNER.test(learnerId)) return [];
    return this.readFolder(join(this.dir, learnerId));
  }

  /** Every learner's runs, newest first (instructor view). */
  listAll(): StoredRun[] {
    let learners: string[];
    try {
      learners = readdirSync(this.dir).filter((name) => SAFE_LEARNER.test(name));
    } catch {
      return [];
    }
    return learners.flatMap((learner) => this.readFolder(join(this.dir, learner))).sort(newestFirst);
  }

  /** Removes a learner's practice runs. Exam runs are records for the instructor and are kept. */
  clearPractice(learnerId: string): number {
    if (!SAFE_LEARNER.test(learnerId)) return 0;
    let removed = 0;
    for (const run of this.list(learnerId)) {
      if (run.record.kind !== 'practice') continue;
      rmSync(join(this.dir, learnerId, `${run.record.id}.json`), { force: true });
      removed += 1;
    }
    return removed;
  }

  private readFolder(folder: string): StoredRun[] {
    let names: string[];
    try {
      names = readdirSync(folder).filter((name) => name.endsWith('.json'));
    } catch {
      return [];
    }
    const runs: StoredRun[] = [];
    for (const name of names) {
      try {
        runs.push(Stored.parse(JSON.parse(readFileSync(join(folder, name), 'utf8'))));
      } catch (error) {
        this.warn(`Skipping unreadable run file ${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return runs.sort(newestFirst);
  }

  private prune(learnerId: string): void {
    for (const run of this.list(learnerId).slice(this.maxPerLearner)) {
      rmSync(join(this.dir, learnerId, `${run.record.id}.json`), { force: true });
    }
  }
}

function newestFirst(a: StoredRun, b: StoredRun): number {
  return b.record.endedAt.localeCompare(a.record.endedAt);
}
