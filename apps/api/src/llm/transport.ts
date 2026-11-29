import { Agent, request } from 'node:https';

/**
 * A minimal `fetch` for OpenAI calls that keeps its TLS connections open between requests.
 *
 * Node's built-in fetch drops an idle connection after about 4 seconds, so on a slow network
 * nearly every patient reply paid the full connection setup again (measured 1-8 s at the venue).
 * This agent keeps sockets alive until the server closes them, and `warmConnection` opens one
 * ahead of time. Supports what our OpenAI calls use: method, headers, a string body and an
 * AbortSignal. The response body is buffered.
 */

// IPv4 only and one connection attempt with a normal timeout. Node's default tries every address
// (IPv4 and IPv6) with only 250 ms each; on a slow network (connect took 1-3 s at the venue, IPv6
// unreachable) every attempt timed out and the request failed with ETIMEDOUT.
const agent = new Agent({ keepAlive: true, keepAliveMsecs: 15_000, maxSockets: 8, timeout: 60_000, family: 4, autoSelectFamily: false });

export const keepAliveFetch: typeof fetch = (input, init = {}) =>
  new Promise<Response>((resolve, reject) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const signal = init.signal ?? undefined;
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const body = typeof init.body === 'string' ? init.body : undefined;
    if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body));

    const req = request(url, { method: init.method ?? 'GET', headers, agent }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => {
        signal?.removeEventListener('abort', onAbort);
        const responseHeaders = new Headers();
        for (const [key, value] of Object.entries(res.headers)) {
          if (typeof value === 'string') responseHeaders.set(key, value);
          else if (Array.isArray(value)) responseHeaders.set(key, value.join(', '));
        }
        resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 0, headers: responseHeaders }));
      });
      res.on('error', fail);
    });
    function fail(error: unknown) {
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    }
    function onAbort() {
      req.destroy();
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', fail);
    if (body !== undefined) req.write(body);
    req.end();
  });

/**
 * Like `keepAliveFetch`, but hands each piece of the response body to `onChunk` as it arrives, so
 * a streamed model reply can be acted on before it is complete. Resolves with the status and the
 * whole body once the response has ended.
 */
export function keepAliveStream(
  input: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
  onChunk: (chunk: Buffer) => void,
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const signal = init.signal;
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const headers: Record<string, string> = { ...init.headers };
    if (init.body !== undefined) headers['content-length'] = String(Buffer.byteLength(init.body));
    const req = request(new URL(input), { method: init.method ?? 'GET', headers, agent }, (res) => {
      const status = res.statusCode ?? 0;
      const parts: Buffer[] = [];
      res.on('data', (chunk: Buffer) => {
        parts.push(chunk);
        // Error responses are a single JSON document; only successful streams are passed on.
        if (status >= 200 && status < 300) onChunk(chunk);
      });
      res.on('end', () => {
        signal?.removeEventListener('abort', onAbort);
        resolve({ status, body: Buffer.concat(parts) });
      });
      res.on('error', fail);
    });
    function fail(error: unknown) {
      signal?.removeEventListener('abort', onAbort);
      reject(error);
    }
    function onAbort() {
      req.destroy();
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    req.on('error', fail);
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

/**
 * Open (or refresh) a kept-alive connection to OpenAI without using the model: a GET on the model
 * list is free. Called at server start, when a consultation starts, and periodically while the
 * server runs, so the first student question does not pay for the connection setup.
 */
export async function warmConnection(apiKey: string, baseUrl = 'https://api.openai.com'): Promise<number | null> {
  const started = Date.now();
  try {
    const response = await keepAliveFetch(`${baseUrl}/v1/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    return response.status > 0 ? Date.now() - started : null;
  } catch {
    return null;
  }
}
