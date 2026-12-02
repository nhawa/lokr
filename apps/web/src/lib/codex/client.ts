const apiRoot = '/api/v1/codex';

export type CodexRunnerStatus = {
  state: 'ready' | 'unavailable' | 'not_authenticated' | 'misconfigured';
  message: string;
};

export class CodexRunnerApiError extends Error {
  constructor(message: string) { super(message); }
}

async function request<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(apiRoot, init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new CodexRunnerApiError(body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : 'Codex runner is unavailable.');
  return body as T;
}

export function getCodexStatus(): Promise<CodexRunnerStatus> { return request(); }
export function runCodexChecklist(): Promise<{ result: string }> { return request({ method: 'POST' }); }
