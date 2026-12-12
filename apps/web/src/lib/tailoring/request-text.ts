import type { CustomAIConnection } from '../ai-connections/custom';

export const validTailoringText = (value: unknown, max: number, required = true): value is string =>
  typeof value === 'string' && value.length <= max && (!required || /\S/u.test(value)) &&
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF]/u.test(value);

export async function requestTailoringText(input: { connection: CustomAIConnection; system: string; data: Record<string, string>; schemaName: string; invalidResponse: string; signal?: AbortSignal }): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (input.signal?.aborted) controller.abort();
  else input.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 60_000);
  try {
    let response: Response;
    try {
      response = await fetch(`${input.connection.baseURL}/chat/completions`, {
        method: 'POST', signal: controller.signal, credentials: 'omit', redirect: 'error', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${input.connection.apiKey}` },
        body: JSON.stringify({
          model: input.connection.model, store: false, max_completion_tokens: 4096,
          messages: [{ role: 'system', content: input.system }, { role: 'user', content: JSON.stringify(input.data) }],
          response_format: input.connection.responseFormat === 'json_object' ? { type: 'json_object' } : {
            type: 'json_schema', json_schema: { name: input.schemaName, strict: true, schema: {
              type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false,
            } },
          },
        }),
      });
    } catch {
      throw new Error(controller.signal.aborted ? 'AI provider request timed out.' : 'Could not reach the AI provider from this browser.');
    }
    if (!response.ok) throw new Error(`AI provider request failed (HTTP ${response.status}). Check your key, model, and quota.`);
    if (!response.body) throw new Error(input.invalidResponse);
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let size = 0;
    let body = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 64 * 1024) { controller.abort(); throw new Error(); }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } catch {
      if (size > 64 * 1024) throw new Error('AI provider response was too large.');
      throw new Error(controller.signal.aborted ? 'AI provider request timed out.' : 'Could not read the AI provider response.');
    } finally { reader.releaseLock(); }
    try {
      const envelope = JSON.parse(body);
      if (!Array.isArray(envelope?.choices) || envelope.choices.length !== 1) throw new Error();
      const choice = envelope.choices[0];
      if (choice?.finish_reason !== 'stop' || !choice.message || choice.message.refusal != null || typeof choice.message.content !== 'string') throw new Error();
      const output = JSON.parse(choice.message.content);
      if (!output || typeof output !== 'object' || Array.isArray(output) || Object.keys(output).length !== 1 || !validTailoringText(output.text, 4000)) throw new Error();
      return output.text;
    } catch { throw new Error(input.invalidResponse); }
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener('abort', abort);
  }
}
