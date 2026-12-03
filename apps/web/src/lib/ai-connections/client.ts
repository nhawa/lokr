const openAIKeyStorageKey = 'lokr.ai.openai.api-key';
const apiRoot = '/api/v1/ai-connections';

export type AIConnectionSnapshot = {
  id: string;
  kind: 'api';
  provider: 'openai';
  model: string | null;
  isDefault: boolean;
  lastTestedAt: string | null;
  lastTestStatus: 'succeeded' | 'failed' | null;
};

export class AIConnectionApiError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
  }
}

async function request<T>(path = '', init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiRoot}${path}`, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string'
      ? body.detail
      : 'AI connection request could not be completed.';
    throw new AIConnectionApiError(detail, response.status);
  }

  return body as T;
}

export async function listAIConnections(): Promise<AIConnectionSnapshot[]> {
  return (await request<{ data: AIConnectionSnapshot[] }>()).data;
}

export function getStoredOpenAIKey(): string {
  return typeof window === 'undefined' ? '' : window.localStorage.getItem(openAIKeyStorageKey) ?? '';
}

export function saveOpenAIConnection(input: { model: string; apiKey: string; privacyConsent: true }): Promise<AIConnectionSnapshot> {
  window.localStorage.setItem(openAIKeyStorageKey, input.apiKey);

  return request('', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'openai', model: input.model }),
  });
}

export async function testAIConnection(model: string): Promise<void> {
  const apiKey = getStoredOpenAIKey();
  if (!apiKey) throw new AIConnectionApiError('No OpenAI API key is saved in this browser.');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(model)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
    });
    if (!response.ok) {
      if (response.status === 401) throw new AIConnectionApiError('OpenAI rejected the API key.', response.status);
      if (response.status === 404) throw new AIConnectionApiError('OpenAI could not find or grant access to the saved model.', response.status);
      throw new AIConnectionApiError('OpenAI could not complete the connection test.', response.status);
    }
  } catch (reason) {
    if (reason instanceof AIConnectionApiError) throw reason;
    throw new AIConnectionApiError(controller.signal.aborted
      ? 'The OpenAI connection test timed out.'
      : 'Could not reach OpenAI from this browser. Check your network and browser restrictions.');
  } finally {
    clearTimeout(timeout);
  }
}
