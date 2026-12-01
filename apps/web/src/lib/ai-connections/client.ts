const ownerStorageKey = 'lokr.resume-owner-id';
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

function ownerId(): string {
  const existing = window.localStorage.getItem(ownerStorageKey);
  if (existing && /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(existing)) return existing;

  const generated = `owner_${crypto.randomUUID().replaceAll('-', '')}`;
  window.localStorage.setItem(ownerStorageKey, generated);
  return generated;
}

async function request<T>(path = '', init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('x-lokr-owner-id', ownerId());

  const response = await fetch(`${apiRoot}${path}`, { ...init, headers });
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
  return window.localStorage.getItem(openAIKeyStorageKey) ?? '';
}

export function saveOpenAIConnection(input: { model: string; apiKey: string; privacyConsent: true }): Promise<AIConnectionSnapshot> {
  window.localStorage.setItem(openAIKeyStorageKey, input.apiKey);

  return request('', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'openai', model: input.model }),
  });
}

export function testAIConnection(connectionId: string): Promise<AIConnectionSnapshot> {
  return request(`/${connectionId}/test`, { method: 'POST' });
}
