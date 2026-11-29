// Pre-synthesizes every line each persona can say, so mock-mode speech is instant in a demo.
// Usage: npm run tts:warm
import { personaLines } from '../apps/api/src/app';
import { loadCases } from '../apps/api/src/cases';
import { loadConfig } from '../apps/api/src/config';
import { KokoroSpeech } from '../apps/api/src/tts';

if (!KokoroSpeech.isInstalled()) {
  console.error('kokoro-js is not installed (it is an optional dependency). Run `npm install` and try again.');
  process.exit(1);
}
const config = loadConfig();
const speech = new KokoroSpeech(config.cacheDir, (message) => console.log(message));
const started = Date.now();
let done = 0;
const jobs: Promise<unknown>[] = [];
for (const loaded of loadCases(config.casesDir).values()) {
  for (const persona of loaded.data.interview.personas) {
    for (const line of personaLines(loaded, persona.id)) {
      jobs.push(
        speech.synthesize(line, persona.voice.local, persona.voice.speed, false).then(() => {
          done += 1;
          process.stdout.write(`\r${done}/${jobs.length} lines`);
        }),
      );
    }
  }
}
await Promise.all(jobs);
console.log(`\nDone in ${Math.round((Date.now() - started) / 1000)} s. Cache: ${config.cacheDir}/tts`);
process.exit(0);
