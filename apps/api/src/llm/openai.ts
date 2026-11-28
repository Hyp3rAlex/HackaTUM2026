import { keepAliveFetch } from './transport';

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
      if (typeof parsed.error?.message === 'string') detail = ` (${parsed.error.message.slice(0, 200)})`;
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
