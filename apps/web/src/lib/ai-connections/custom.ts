export type CustomAIConnection = { baseURL: string; model: string; apiKey: string; responseFormat?: 'json_object' };

const storageKey = 'lokr.ai.custom.connection';

export function validateCustomAIConnection(input: CustomAIConnection): CustomAIConnection {
  const rawURL = input.baseURL.trim();
  const authority = rawURL.match(/^https?:\/\/([^/\\?#]+)/i)?.[1];
  let url: URL;
  try {
    url = new URL(rawURL);
  } catch {
    throw new Error('Enter a valid HTTPS base URL.');
  }
  if (!authority || authority.includes('@') || rawURL.includes('\\') || rawURL.includes('?') || rawURL.includes('#') ||
      url.username || url.password ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority)))) {
    throw new Error('Use HTTPS without credentials, query, or fragment; HTTP is allowed only for localhost, 127.0.0.1, or ::1.');
  }
  if (typeof window !== 'undefined' && window.location && url.origin === window.location.origin) {
    throw new Error('The custom provider must not use the Lokr server origin.');
  }
  const model = input.model.trim();
  if (!/^[A-Za-z0-9~][A-Za-z0-9_.:/@+~-]{0,199}$/.test(model)) {
    throw new Error('Enter a valid model identifier of at most 200 characters.');
  }
  const apiKey = input.apiKey.trim();
  if (input.responseFormat !== undefined && input.responseFormat !== 'json_object') throw new Error('Invalid response format.');
  if (!apiKey || /[\u0000-\u001f\u007f]/.test(apiKey)) throw new Error('Enter a valid API key.');
  return { baseURL: url.href.replace(/\/+$/, ''), model, apiKey, ...(input.responseFormat ? { responseFormat: input.responseFormat } : {}) };
}

export function getCustomAIConnection(): CustomAIConnection | null {
  if (typeof window === 'undefined') return null;
  const stored = window.localStorage.getItem(storageKey);
  if (stored === null) return null;
  try {
    const value: unknown = JSON.parse(stored);
    if (!value || typeof value !== 'object' || !('baseURL' in value) || typeof value.baseURL !== 'string' ||
        !('model' in value) || typeof value.model !== 'string' || !('apiKey' in value) || typeof value.apiKey !== 'string' ||
        ('responseFormat' in value && value.responseFormat !== 'json_object')) {
      throw new Error('Invalid connection');
    }
    return validateCustomAIConnection({ baseURL: value.baseURL, model: value.model, apiKey: value.apiKey, ...('responseFormat' in value ? { responseFormat: value.responseFormat as 'json_object' } : {}) });
  } catch {
    throw new Error('The saved custom AI connection is invalid. Correct or clear it in settings before running AI tasks.');
  }
}

export function saveCustomAIConnection(input: CustomAIConnection): CustomAIConnection {
  const connection = validateCustomAIConnection(input);
  window.localStorage.setItem(storageKey, JSON.stringify(connection));
  return connection;
}

export function deleteCustomAIConnection(): void {
  window.localStorage.removeItem(storageKey);
}

async function readBoundedJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('The provider returned an invalid JSON-object response.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 16_384) throw new Error('The provider returned an invalid JSON-object response.');
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error('The provider returned an invalid JSON-object response.'); }
}

export async function testCustomAIConnection(input: CustomAIConnection): Promise<void> {
  const connection = validateCustomAIConnection(input);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  const jsonProbe = connection.responseFormat === 'json_object';
  const url = `${connection.baseURL}${jsonProbe ? '/chat/completions' : '/models'}`;
  try {
    const response = await fetch(url, {
      method: jsonProbe ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${connection.apiKey}`, ...(jsonProbe ? { 'Content-Type': 'application/json' } : {}) },
      ...(jsonProbe ? { body: JSON.stringify({ model: connection.model, messages: [{ role: 'user', content: 'Return a JSON object with boolean field ok set to true.' }], response_format: { type: 'json_object' } }) } : {}),
      credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new Error('The provider rejected the API key or denied access.');
      throw new Error(`The provider connection test failed (HTTP ${response.status}).`);
    }
    const body: unknown = jsonProbe ? await readBoundedJson(response) : await response.json();
    if (jsonProbe) {
      const content = body && typeof body === 'object' && 'choices' in body && Array.isArray(body.choices) &&
        body.choices[0] && typeof body.choices[0] === 'object' && 'message' in body.choices[0] &&
        body.choices[0].message && typeof body.choices[0].message === 'object' && 'content' in body.choices[0].message &&
        typeof body.choices[0].message.content === 'string' ? body.choices[0].message.content : null;
      if (content === null) throw new Error('The provider returned an invalid JSON-object response.');
      let result: unknown;
      try { result = JSON.parse(content); } catch { throw new Error('The provider returned an invalid JSON-object response.'); }
      if (!result || typeof result !== 'object' || !('ok' in result) || result.ok !== true) throw new Error('The provider returned an invalid JSON-object response.');
    } else if (!body || typeof body !== 'object' || !('data' in body) || !Array.isArray(body.data)) {
      throw new Error('The provider returned an invalid model list.');
    }
  } catch (reason) {
    if (controller.signal.aborted) throw new Error('The connection test timed out.');
    if (reason instanceof Error && /^(The provider rejected|The provider connection test failed|The provider returned an invalid)/.test(reason.message)) throw reason;
    throw new Error('Could not reach the provider from this browser. Check the URL, network, and CORS settings.');
  } finally {
    clearTimeout(timeout);
  }
}
