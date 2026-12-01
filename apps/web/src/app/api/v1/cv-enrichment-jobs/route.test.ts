import { beforeEach, describe, expect, it, vi } from 'vitest';

const createJob = vi.fn();

vi.mock('../../../../lib/cv-enrichment/backend', () => ({
  CvEnrichmentJobError: class CvEnrichmentJobError extends Error {},
  createCvEnrichmentJob: (owner: unknown, input: unknown) => createJob(owner, input),
}));

import { POST } from './route';

function request(body: unknown, ownerId = 'owner_12345678'): Request {
  return new Request('http://localhost/api/v1/cv-enrichment-jobs', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-lokr-owner-id': ownerId },
    body: JSON.stringify(body),
  });
}

const body = {
  resumeId: 'resume_12345678',
  resumeVersionId: 'version_12345678',
  revision: 'rev_12345678',
  consent: { provider: 'openai', dataLeavesMachine: true },
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/v1/cv-enrichment-jobs', () => {
  it('creates an owner-scoped, consented enrichment job', async () => {
    createJob.mockResolvedValue({ id: 'cve_12345678', status: 'pending' });

    const response = await POST(request(body));

    expect(response.status).toBe(201);
    expect(createJob).toHaveBeenCalledWith({ ownerId: 'owner_12345678' }, body);
  });

  it('rejects requests without an explicit disclosure consent snapshot', async () => {
    const response = await POST(request({ ...body, consent: { provider: 'openai', dataLeavesMachine: false } }));

    expect(response.status).toBe(400);
    expect(createJob).not.toHaveBeenCalled();
  });

  it('does not create a job without a valid owner context', async () => {
    const response = await POST(request(body, 'invalid'));

    expect(response.status).toBe(404);
    expect(createJob).not.toHaveBeenCalled();
  });
});
