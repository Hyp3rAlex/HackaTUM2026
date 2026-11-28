import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ExamListItem, InstructorView } from '@vip/shared';
import { z } from 'zod';

const Stored = z.object({ item: ExamListItem, view: InstructorView });
type Stored = z.infer<typeof Stored>;

/** Session ids are server-generated UUIDs; anything else never becomes a file name. */
const SAFE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Finished exams as JSON files, one per session, so results survive a server restart. Synthetic
 * patient data only; the candidate name is whatever the student typed.
 */
export class ExamArchive {
  constructor(
    private readonly dir: string,
    private readonly warn: (message: string) => void = () => {},
  ) {
    mkdirSync(dir, { recursive: true });
  }

  save(item: ExamListItem, view: InstructorView): void {
    if (!SAFE_ID.test(item.sessionId)) return;
    const target = join(this.dir, `${item.sessionId}.json`);
    const temporary = `${target}.tmp`;
    writeFileSync(temporary, JSON.stringify({ item, view } satisfies Stored));
    renameSync(temporary, target);
  }

  get(sessionId: string): Stored | undefined {
    if (!SAFE_ID.test(sessionId)) return undefined;
    try {
      return this.read(join(this.dir, `${sessionId}.json`));
    } catch {
      return undefined;
    }
  }

  list(): ExamListItem[] {
    const items: ExamListItem[] = [];
    for (const name of readdirSync(this.dir).filter((file) => file.endsWith('.json'))) {
      try {
        items.push(this.read(join(this.dir, name)).item);
      } catch (error) {
        this.warn(`Skipping unreadable exam file ${name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return items;
  }

  private read(path: string): Stored {
    return Stored.parse(JSON.parse(readFileSync(path, 'utf8')));
  }
}
