import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = { archive: vi.fn() };
vi.mock('../../../../../lib/resumes/backend', () => ({ getResumeBackend: async () => repository }));
vi.mock('../../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') === 'session=valid' ? { ownerId: 'owner-1' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

import { DELETE } from './route';

const context = { params: Promise.resolve({ resumeId: 'resume-12345678' }) };
function request(headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/v1/resumes/resume-12345678', {
    method: 'DELETE', headers: { cookie: 'session=valid', origin: 'http://localhost', ...headers },
  });
}

beforeEach(() => vi.resetAllMocks());

describe('resume archive API', () => {
  it('archives an owned active resume and returns 404 when it is unavailable', async () => {
    repository.archive.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const response = await DELETE(request(), context);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(repository.archive).toHaveBeenCalledWith({ ownerId: 'owner-1' }, 'resume-12345678');
    expect((await DELETE(request(), context)).status).toBe(404);
  });

  it('rejects unauthenticated and untrusted requests and malformed IDs', async () => {
    expect((await DELETE(request({ cookie: '' }), context)).status).toBe(401);
    expect((await DELETE(request({ origin: 'https://attacker.example' }), context)).status).toBe(403);
    expect((await DELETE(request(), { params: Promise.resolve({ resumeId: '!' }) })).status).toBe(404);
    expect(repository.archive).not.toHaveBeenCalled();
  });
});
