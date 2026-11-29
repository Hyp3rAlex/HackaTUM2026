// Validates case files against the schema and the cross-checks. Usage: npm run validate:case [file...]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CaseValidationError, parseCase } from '../packages/patient-engine/src/index';

const dir = fileURLToPath(new URL('../cases', import.meta.url));
const files = process.argv.slice(2).length > 0 ? process.argv.slice(2) : readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => join(dir, f));
let failed = false;
for (const file of files) {
  try {
    const loaded = parseCase(JSON.parse(readFileSync(file, 'utf8')));
    const { clinical, interview } = loaded.data;
    console.log(`OK   ${file}: ${clinical.facts.length} facts, ${interview.rules.length} rules, ${interview.personas.length} personas, review: ${clinical.review.status}`);
  } catch (error) {
    failed = true;
    console.error(`FAIL ${file}\n${error instanceof CaseValidationError ? error.message : String(error)}`);
  }
}
process.exit(failed ? 1 : 0);
