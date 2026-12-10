import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') ? { ownerId: 'owner' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));
import { POST } from './route';

function request(body: unknown, origin = 'http://localhost', authenticated = true) {
  return new Request('http://localhost/api/v1/tailored-cvs/diagnostics', {
    method: 'POST', headers: { origin, ...(authenticated ? { cookie: 'session=x' } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}
afterEach(() => vi.restoreAllMocks());

describe('tailored CV diagnostics', () => {
  it('logs only an allowed category for an authenticated same-origin request', async () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const response = await POST(request({ diagnostic: 'draft_schema' }));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(warning).toHaveBeenCalledWith('[Tailored CV] Invalid provider response', { diagnostic: 'draft_schema' });
    expect((await POST(request({ diagnostic: 'private CV' }))).status).toBe(400);
    expect((await POST(request({ diagnostic: 'draft_schema', response: 'private CV' }))).status).toBe(400);
    expect((await POST(request({ diagnostic: 'draft_schema' }, 'http://evil.test'))).status).toBe(403);
    expect((await POST(request({ diagnostic: 'draft_schema' }, 'http://localhost', false))).status).toBe(401);
    expect(warning).toHaveBeenCalledTimes(1);
  });
});
