import { beforeEach, describe, expect, it, vi } from 'vitest';

const importer = vi.hoisted(() => vi.fn());
vi.mock('../../../../../lib/jobs/import', async (load) => {
  const actual = await load<typeof import('../../../../../lib/jobs/import')>();
  return { ...actual, importJob: importer };
});
vi.mock('../../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') === 'session=valid' ? { ownerId: 'owner-1' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

import { ImportError } from '../../../../../lib/jobs/import';
import { POST } from './route';

function request(body: string, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/v1/jobs/import', {
    method: 'POST', headers: { cookie: 'session=valid', origin: 'http://localhost', ...headers }, body,
  });
}

beforeEach(() => vi.clearAllMocks());

describe('job import API', () => {
  it('requires authentication and a trusted origin before fetching', async () => {
    expect((await POST(request('{}', { cookie: '' }))).status).toBe(401);
    expect((await POST(request('{}', { origin: 'https://attacker.example' }))).status).toBe(403);
    expect(importer).not.toHaveBeenCalled();
  });

  it('validates requests and returns imported partial fields without saving', async () => {
    expect((await POST(request('{'))).status).toBe(400);
    expect((await POST(request(JSON.stringify({ url: '', ownerId: 'other' })))).status).toBe(400);
    importer.mockResolvedValue({ title: 'Engineer', company: '', description: '' });
    const response = await POST(request(JSON.stringify({ url: 'https://example.com/job' })));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { title: 'Engineer', company: '', description: '' } });
    expect(importer).toHaveBeenCalledWith('https://example.com/job');
  });

  it('returns safe errors without leaking upstream details', async () => {
    importer.mockRejectedValue(new ImportError('invalid_url'));
    const response = await POST(request(JSON.stringify({ url: 'http://127.0.0.1' })));
    expect(response.status).toBe(400);
    expect((await response.json()).detail).toContain('public HTTP');
    importer.mockRejectedValue(new Error('secret upstream response'));
    const failed = await POST(request(JSON.stringify({ url: 'https://example.com' })));
    expect(JSON.stringify(await failed.json())).not.toContain('secret upstream response');
  });
});
