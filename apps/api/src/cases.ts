import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type LoadedCase, parseCase } from '@vip/patient-engine';

/** Load and validate every case file. Fails fast: a broken case must never reach a session. */
export function loadCases(dir: string): Map<string, LoadedCase> {
  const cases = new Map<string, LoadedCase>();
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json')).sort()) {
    const loaded = parseCase(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    const id = loaded.data.clinical.caseId;
    if (cases.has(id)) throw new Error(`Duplicate case id "${id}" in ${file}`);
    cases.set(id, loaded);
  }
  if (cases.size === 0) throw new Error(`No case files found in ${dir}`);
  return cases;
}
