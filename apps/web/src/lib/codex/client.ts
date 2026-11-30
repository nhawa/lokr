const ownerStorageKey = 'lokr.resume-owner-id';
const apiRoot = '/api/v1/codex';

export type CodexRunnerStatus = {
  state: 'ready' | 'unavailable' | 'not_authenticated' | 'misconfigured';
  message: string;
};

export class CodexRunnerApiError extends Error {
  constructor(message: string) { super(message); }
}

function ownerId(): string {
  const existing = window.localStorage.getItem(ownerStorageKey);
  if (existing && /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/.test(existing)) return existing;
  const generated = `owner_${crypto.randomUUID().replaceAll('-', '')}`;
  window.localStorage.setItem(ownerStorageKey, generated);
  return generated;
}

async function request<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(apiRoot, { ...init, headers: { ...init?.headers, 'x-lokr-owner-id': ownerId() } });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new CodexRunnerApiError(body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : 'Codex runner is unavailable.');
  return body as T;
}

export function getCodexStatus(): Promise<CodexRunnerStatus> { return request(); }
export function runCodexChecklist(): Promise<{ result: string }> { return request({ method: 'POST' }); }
