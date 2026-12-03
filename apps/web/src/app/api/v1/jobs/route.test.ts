import { beforeEach, describe, expect, it, vi } from 'vitest';

const repository = { list: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn() };
vi.mock('../../../../lib/jobs/backend', () => ({ getJobRepository: () => repository }));
vi.mock('../../../../lib/auth/server', () => ({
  authenticateRequest: async (request: Request) => request.headers.get('cookie') === 'session=valid' ? { ownerId: 'owner-1' } : null,
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));

import { GET, POST } from './route';
import { DELETE, PATCH } from './[jobId]/route';

const input = { title: 'Engineer', company: 'Example', description: 'Posting', sourceUrl: 'https://example.com/job' };
const job = { id: 'job-12345678', ...input };
const context = { params: Promise.resolve({ jobId: job.id }) };
function request(method: string, body?: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/v1/jobs', {
    method, headers: { cookie: 'session=valid', origin: 'http://localhost', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(() => vi.clearAllMocks());

describe('jobs API', () => {
  it('lists and creates jobs for the session owner', async () => {
    repository.list.mockResolvedValue([job]);
    repository.create.mockResolvedValue(job);
    expect(await (await GET(request('GET'))).json()).toEqual({ data: [job] });
    expect(repository.list).toHaveBeenCalledWith('owner-1');
    const response = await POST(request('POST', input));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual(job);
    expect(repository.create).toHaveBeenCalledWith('owner-1', expect.any(String), input);
  });

  it('defaults omitted optional text fields to empty strings', async () => {
    repository.create.mockResolvedValue({ id: job.id, title: input.title, company: input.company, description: '', sourceUrl: '' });
    expect((await POST(request('POST', { title: input.title, company: input.company }))).status).toBe(201);
    expect(repository.create).toHaveBeenCalledWith('owner-1', expect.any(String), {
      title: input.title, company: input.company, description: '', sourceUrl: '',
    });
  });

  it('rejects unsafe URLs, unknown fields, unauthenticated access and untrusted mutations', async () => {
    for (const value of ['javascript:alert(1)', 'file:///etc/passwd', 'https://user:secret@example.com']) {
      expect((await POST(request('POST', { ...input, sourceUrl: value }))).status).toBe(400);
    }
    expect((await POST(request('POST', { ...input, ownerId: 'other' }))).status).toBe(400);
    expect((await GET(request('GET', undefined, { cookie: '' }))).status).toBe(401);
    expect((await POST(request('POST', input, { origin: 'https://attacker.example' }))).status).toBe(403);
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('updates and archives only an owned active job', async () => {
    repository.update.mockResolvedValueOnce({ ...job, title: 'Updated' }).mockResolvedValueOnce(null);
    repository.archive.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await PATCH(request('PATCH', { title: 'Updated' }), context)).status).toBe(200);
    expect(repository.update).toHaveBeenCalledWith('owner-1', job.id, { title: 'Updated' });
    expect((await PATCH(request('PATCH', { title: 'Updated' }), context)).status).toBe(404);
    expect((await DELETE(request('DELETE'), context)).status).toBe(204);
    expect(repository.archive).toHaveBeenCalledWith('owner-1', job.id);
    expect((await DELETE(request('DELETE'), context)).status).toBe(404);
  });
});
