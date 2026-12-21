import { clearConnection, getConnection, getInstanceUrl, setConnection } from './storage';

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly body: unknown) {
    super(`Lokr request failed (${status}).`);
  }
}

let refreshing: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (!refreshing) {
    refreshing = (async () => {
      const connection = await getConnection();
      const instanceUrl = await getInstanceUrl();
      if (!connection || !instanceUrl) throw new ApiError(401, { error: 'not_connected' });
      const response = await fetch(`${instanceUrl}/api/v1/extension/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: connection.refreshToken }),
      });
      if (!response.ok) throw new ApiError(response.status, { error: 'invalid_grant' });
      const tokens = await response.json() as { access_token: string; refresh_token: string; expires_in: number };
      const refreshed = { accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000, ownerId: connection.ownerId };
      await setConnection(refreshed);
      return refreshed.accessToken;
    })().catch((error: unknown) => {
      void clearConnection();
      throw error;
    }).finally(() => { refreshing = null; });
  }
  return refreshing;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const instanceUrl = await getInstanceUrl();
  if (!instanceUrl) throw new ApiError(401, { error: 'not_connected' });
  const stored = await getConnection();
  let initialToken = stored?.accessToken ?? null;
  if (stored && initialToken && Date.now() >= stored.expiresAt) initialToken = await refreshAccessToken();
  if (!initialToken) throw new ApiError(401, { error: 'not_connected' });
  const attempt = async (token?: string): Promise<Response> => fetch(`${instanceUrl}${path}`, {
    ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  let response = await attempt(initialToken);
  if (response.status === 401) {
    response = await attempt(await refreshAccessToken());
  }
  if (!response.ok) {
    let body: unknown = null;
    try { body = await response.clone().json(); } catch { body = null; }
    throw new ApiError(response.status, body);
  }
  return response.json() as Promise<T>;
}

export async function exchangeCode(input: { code: string; codeVerifier: string; state: string; redirectUri: string }): Promise<void> {
  const instanceUrl = await getInstanceUrl();
  const response = await fetch(`${instanceUrl}/api/v1/extension/auth/exchange`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: input.code, code_verifier: input.codeVerifier, state: input.state, redirect_uri: input.redirectUri }),
  });
  if (!response.ok) throw new ApiError(response.status, null);
  const tokens = await response.json() as { access_token: string; refresh_token: string; expires_in: number };
  const meResponse = await fetch(`${instanceUrl}/api/v1/extension/me`, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (!meResponse.ok) throw new ApiError(meResponse.status, null);
  const me = await meResponse.json() as { owner: { id: string } };
  await setConnection({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt: Date.now() + tokens.expires_in * 1000, ownerId: me.owner.id });
}

export async function revokeConnection(): Promise<void> {
  const connection = await getConnection();
  const instanceUrl = await getInstanceUrl();
  if (connection && instanceUrl) {
    try {
      await fetch(`${instanceUrl}/api/v1/extension/auth/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: connection.refreshToken }) });
    } catch { /* Clearing local tokens is sufficient if the instance is unreachable. */ }
  }
  await clearConnection();
}
