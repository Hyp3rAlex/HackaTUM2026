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
  const doFetch = options.fetch ?? fetch;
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

  let response: Response;
  try {
    response = await doFetch(`${options.baseUrl ?? 'https://api.openai.com'}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new LlmError(timedOut ? `OpenAI call timed out after ${options.timeoutMs} ms.` : 'OpenAI could not be reached.');
  }
  if (!response.ok) {
    let detail = '';
    try {
      const parsed = (await response.json()) as { error?: { message?: unknown } };
      if (typeof parsed.error?.message === 'string') detail = `: ${parsed.error.message.slice(0, 200)}`;
    } catch {
      detail = '';
    }
    throw new LlmError(`OpenAI returned HTTP ${response.status}${detail}`);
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
