import { afterEach, describe, expect, it, vi } from 'vitest';

import { authLogin, authLogout, authSetup, isTrustedOrigin } from './server';

afterEach(() => vi.unstubAllEnvs());

describe('authentication origin and input validation', () => {
  it('accepts only the configured browser origin', () => {
    vi.stubEnv('APP_BASE_URL', 'https://lokr.example:8443');
    const request = (origin?: string) => new Request('http://internal/api', { headers: origin ? { origin } : {} });
    expect(isTrustedOrigin(request('https://lokr.example:8443'))).toBe(true);
    expect(isTrustedOrigin(request('https://lokr.example'))).toBe(false);
    expect(isTrustedOrigin(request('https://lokr.example:8443.attacker.example'))).toBe(false);
    expect(isTrustedOrigin(request('null'))).toBe(false);
    expect(isTrustedOrigin(request())).toBe(false);
    vi.stubEnv('APP_BASE_URL', 'https://lokr.example/path');
    expect(isTrustedOrigin(request('https://lokr.example'))).toBe(false);
    vi.stubEnv('APP_BASE_URL', '');
    expect(isTrustedOrigin(request('https://lokr.example'))).toBe(false);
  });

  it('rejects cross-origin setup, login, and logout before reading input', async () => {
    vi.stubEnv('APP_BASE_URL', 'https://lokr.example');
    for (const handler of [authSetup, authLogin, authLogout]) {
      const result = await handler(new Request('https://lokr.example/api', { method: 'POST', headers: { origin: 'https://evil.example' } }));
      expect(result.status).toBe(403);
    }
  });

  it('rejects malformed and oversized setup input', async () => {
    vi.stubEnv('APP_BASE_URL', 'https://lokr.example');
    for (const body of ['{}', '{', JSON.stringify({ password: 'a'.repeat(7) }), JSON.stringify({ password: 'a'.repeat(1025) }), JSON.stringify({ password: 'a'.repeat(9000) })]) {
      const result = await authSetup(new Request('https://lokr.example/api', { method: 'POST', headers: { origin: 'https://lokr.example', 'content-type': 'application/json' }, body }));
      expect(result.status).toBe(400);
    }
  });
});
