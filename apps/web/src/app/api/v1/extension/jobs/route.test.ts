import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ExtensionHttp from '../../../../../lib/extension/http';

const findBySourceUrl = vi.fn();
const createFromExtension = vi.fn();
vi.mock('../../../../../lib/extension/backend', () => ({
  getExtensionJobRepository: () => ({ findBySourceUrl, createFromExtension }),
}));
vi.mock('../../../../../lib/extension/http', async (importOriginal) => {
  const original = await importOriginal<typeof ExtensionHttp>();
  return {
    ...original,
    authorizeExtensionRequest: async (request: Request) => request.headers.get('authorization') === 'Bearer valid'
      ? { ownerId: 'owner-1' }
      : Response.json({ detail: 'Authentication required.' }, { status: 401 }),
  };
});

import { POST } from './route';

const payload = {
  title: 'Synthetic Engineer', company: 'Synthetic Co', location: 'Jakarta', source_url: 'https://example.com/jobs/123?utm_source=x#details',
  source_platform: 'company_website', description: 'Synthetic posting.', responsibilities: ['Build things'],
};
const request = (body: unknown, authorization = 'Bearer valid') => new Request('http://localhost/api/v1/extension/jobs', {
  method: 'POST', headers: { 'content-type': 'application/json', authorization }, body: JSON.stringify(body),
});

beforeEach(() => { findBySourceUrl.mockReset(); createFromExtension.mockReset(); findBySourceUrl.mockResolvedValue(null); });

describe('extension job import', () => {
  it('creates a job for an authenticated owner', async () => {
    const job = { id: 'job-1', ...payload, importedAt: new Date('2026-01-01T00:00:00Z') };
    createFromExtension.mockResolvedValue(job);
    const response = await POST(request(payload));
    expect(response.status).toBe(201);
    expect((await response.json()).data.job_id).toBe('job-1');
    expect(findBySourceUrl).toHaveBeenCalledWith('owner-1', payload.source_url);
  });

  it('returns 409 with existing job reference for duplicate source URLs', async () => {
    findBySourceUrl.mockResolvedValue({ id: 'existing' });
    const response = await POST(request(payload));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.existing_job_id).toBe('existing');
    expect(body.existing_job_url).toBe('/#/jobs/existing');
    expect(createFromExtension).not.toHaveBeenCalled();
  });

  it('rejects invalid and unauthenticated imports', async () => {
    expect((await POST(request({ ...payload, title: '' }))).status).toBe(400);
    expect((await POST(request(payload, 'Bearer invalid'))).status).toBe(401);
    expect(createFromExtension).not.toHaveBeenCalled();
  });
});
