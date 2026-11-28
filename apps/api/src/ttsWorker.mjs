// Runs the Kokoro model off the main thread so synthesis never stalls HTTP requests.
// Plain JavaScript on purpose: worker threads start without the TypeScript loader.
import { parentPort } from 'node:worker_threads';
import { KokoroTTS } from 'kokoro-js';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let model = null;

parentPort.on('message', async ({ id, text, voice, speed }) => {
  try {
    if (!model) {
      const started = Date.now();
      model = KokoroTTS.from_pretrained(MODEL_ID, { dtype: 'q8', device: 'cpu' });
      await model;
      parentPort.postMessage({ type: 'ready', ms: Date.now() - started });
    }
    const audio = await (await model).generate(text, { voice, speed });
    const wav = audio.toWav();
    parentPort.postMessage({ type: 'result', id, wav }, [wav]);
  } catch (error) {
    model = null;
    parentPort.postMessage({ type: 'error', id, message: error instanceof Error ? error.message : String(error) });
  }
});
