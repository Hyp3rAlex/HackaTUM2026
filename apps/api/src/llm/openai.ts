import { keepAliveFetch, keepAliveStream } from './transport';

/**
 * Minimal OpenAI Chat Completions client with Structured Outputs (`response_format: json_schema`,
 * `strict: true`). Reference: https://developers.openai.com/api/docs/guides/structured-outputs and
 * https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/
 *
 * The key is read by the caller from the environment and only ever placed in the Authorization
 * header. Error messages never contain it.
 */

export interface OpenAiOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs: number;
  /** Only for reasoning models; sent when set. */
  reasoningEffort?: string;
  fetch?: typeof fetch;
  /** Test seam for the streaming call. */
  stream?: typeof keepAliveStream;
}

export class LlmError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmError';
  }
}

// Plain-language hints for the server log, so a dead or empty key is obvious on demo day.
const ERROR_CODE_HINTS: Record<string, string> = {
  insufficient_quota: 'OpenAI quota exhausted. Check billing and limits',
  credit_balance_exhausted: 'OpenAI credits exhausted. Check billing',
  model_not_found: 'OpenAI could not access the model. Check OPENAI_TEXT_MODEL',
  invalid_api_key: 'OpenAI rejected the key. Check OPENAI_API_KEY',
  organization_spend_limit_exceeded: 'Organization spend limit reached',
  project_spend_limit_exceeded: 'OpenAI project spend limit reached',
};
const STATUS_HINTS: Record<number, string> = {
  400: 'OpenAI rejected the request',
  401: 'OpenAI could not authenticate. Check OPENAI_API_KEY',
  403: "OpenAI denied access. Check the key's project permissions",
  404: 'OpenAI could not find the model. Check OPENAI_TEXT_MODEL',
  429: 'OpenAI rate limit or quota reached',
  500: 'OpenAI had a server error',
  503: 'OpenAI is temporarily unavailable',
};

export function explainOpenAiError(status: number, code?: string, type?: string): string {
  return (code && ERROR_CODE_HINTS[code]) || (type && ERROR_CODE_HINTS[type]) || STATUS_HINTS[status] || 'OpenAI could not generate a reply';
}

/** Counts calls so a capped key cannot be drained by a runaway loop. */
export class CallBudget {
  private used = 0;
  constructor(readonly limit: number) {}
  take(): void {
    if (this.used >= this.limit) throw new LlmError(`LLM call budget of ${this.limit} reached for this server run.`);
    this.used += 1;
  }
  get count(): number {
    return this.used;
  }
}

export interface ChatJsonRequest {
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}

/** Removes anything that looks like an API key, including the partly masked form. */
export function redactKeys(text: string): string {
  return text.replace(/sk-[A-Za-z0-9_*.-]{4,}/g, '[redacted key]');
}

/** One structured call. Resolves with the parsed JSON object; throws `LlmError` on any problem. */
export async function chatJson(options: OpenAiOptions, request: ChatJsonRequest, budget?: CallBudget): Promise<unknown> {
  budget?.take();
  // Kept-alive connections: a slow network then only pays for the connection setup once.
  const doFetch = options.fetch ?? keepAliveFetch;
  const body: Record<string, unknown> = {
    model: options.model,
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user },
    ],
    response_format: { type: 'json_schema', json_schema: { name: request.schemaName, strict: true, schema: request.schema } },
    max_completion_tokens: request.maxTokens ?? 400,
  };
  if (options.reasoningEffort) body.reasoning_effort = options.reasoningEffort;

  let response: Response | undefined;
  const deadline = Date.now() + options.timeoutMs;
  // One quick retry when the connection itself fails (not on a timeout or an HTTP error).
  for (let attempt = 0; !response; attempt += 1) {
    try {
      response = await doFetch(`${options.baseUrl ?? 'https://api.openai.com'}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (timedOut) throw new LlmError(`OpenAI call timed out after ${options.timeoutMs} ms.`);
      if (attempt >= 1 || deadline - Date.now() < 300) throw new LlmError('OpenAI could not be reached.');
    }
  }
  if (!response.ok) {
    let detail = '';
    let code: string | undefined;
    let type: string | undefined;
    try {
      const parsed = (await response.json()) as { error?: { message?: unknown; code?: unknown; type?: unknown } };
      // OpenAI echoes a masked copy of a rejected key in its message; keep even that out of logs.
      if (typeof parsed.error?.message === 'string') detail = ` (${redactKeys(parsed.error.message).slice(0, 200)})`;
      if (typeof parsed.error?.code === 'string') code = parsed.error.code;
      if (typeof parsed.error?.type === 'string') type = parsed.error.type;
    } catch {
      detail = '';
    }
    throw new LlmError(`${explainOpenAiError(response.status, code, type)} [HTTP ${response.status}]${detail}`);
  }
  const payload = (await response.json()) as {
    choices?: { message?: { content?: unknown; refusal?: unknown }; finish_reason?: unknown }[];
  };
  const message = payload.choices?.[0]?.message;
  if (typeof message?.refusal === 'string' && message.refusal) throw new LlmError('The model refused the request.');
  if (typeof message?.content !== 'string') throw new LlmError('OpenAI response had no content.');
  try {
    return JSON.parse(message.content);
  } catch {
    throw new LlmError('OpenAI response was not valid JSON.');
  }
}

/** Collects the `content` deltas of a streamed chat completion from server-sent events. */
export class SseContent {
  private pending = '';
  content = '';
  refusal = '';

  /** Feed raw response text; returns true when new content arrived. */
  push(chunk: string): boolean {
    this.pending += chunk;
    let grew = false;
    for (let end = this.pending.indexOf('\n'); end >= 0; end = this.pending.indexOf('\n')) {
      const line = this.pending.slice(0, end).trim();
      this.pending = this.pending.slice(end + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const delta = (JSON.parse(data) as { choices?: { delta?: { content?: unknown; refusal?: unknown } }[] }).choices?.[0]?.delta;
        if (typeof delta?.content === 'string' && delta.content) {
          this.content += delta.content;
          grew = true;
        }
        if (typeof delta?.refusal === 'string') this.refusal += delta.refusal;
      } catch {
        // A malformed event is skipped; the final JSON check decides whether the reply is usable.
      }
    }
    return grew;
  }
}

/**
 * The same structured call as `chatJson`, streamed: `onContent` receives the JSON text written so
 * far each time it grows. Costs exactly one model call, like the buffered version.
 */
export async function chatJsonStream(options: OpenAiOptions, request: ChatJsonRequest, budget: CallBudget | undefined, onContent: (soFar: string) => void): Promise<unknown> {
  // A custom `fetch` (tests, proxies) has no streaming transport: fall back to the buffered call.
  if (options.fetch && !options.stream) return chatJson(options, request, budget);
  budget?.take();
  const body: Record<string, unknown> = {
    model: options.model,
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user },
    ],
    response_format: { type: 'json_schema', json_schema: { name: request.schemaName, strict: true, schema: request.schema } },
    max_completion_tokens: request.maxTokens ?? 400,
    stream: true,
  };
  if (options.reasoningEffort) body.reasoning_effort = options.reasoningEffort;

  const send = options.stream ?? keepAliveStream;
  const deadline = Date.now() + options.timeoutMs;
  let sse = new SseContent();
  let response: { status: number; body: Buffer } | undefined;
  for (let attempt = 0; !response; attempt += 1) {
    // The retry is a second billed request, so it counts against the budget too.
    if (attempt > 0) budget?.take();
    sse = new SseContent();
    // Chunks can end in the middle of a multi-byte character; the decoder carries the remainder.
    const decoder = new TextDecoder();
    try {
      response = await send(
        `${options.baseUrl ?? 'https://api.openai.com'}/v1/chat/completions`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
        },
        (chunk) => {
          if (sse.push(decoder.decode(chunk, { stream: true }))) onContent(sse.content);
        },
      );
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (timedOut) throw new LlmError(`OpenAI call timed out after ${options.timeoutMs} ms.`);
      // Retry only if nothing was received yet, so no sentence is ever announced twice.
      if (attempt >= 1 || sse.content || deadline - Date.now() < 300) throw new LlmError('OpenAI could not be reached.');
    }
  }
  if (response.status < 200 || response.status >= 300) {
    let detail = '';
    let code: string | undefined;
    let type: string | undefined;
    try {
      const parsed = JSON.parse(response.body.toString('utf8')) as { error?: { message?: unknown; code?: unknown; type?: unknown } };
      if (typeof parsed.error?.message === 'string') detail = ` (${redactKeys(parsed.error.message).slice(0, 200)})`;
      if (typeof parsed.error?.code === 'string') code = parsed.error.code;
      if (typeof parsed.error?.type === 'string') type = parsed.error.type;
    } catch {
      detail = '';
    }
    throw new LlmError(`${explainOpenAiError(response.status, code, type)} [HTTP ${response.status}]${detail}`);
  }
  if (sse.refusal) throw new LlmError('The model refused the request.');
  if (!sse.content) throw new LlmError('OpenAI response had no content.');
  try {
    return JSON.parse(sse.content);
  } catch {
    throw new LlmError('OpenAI response was not valid JSON.');
  }
}
