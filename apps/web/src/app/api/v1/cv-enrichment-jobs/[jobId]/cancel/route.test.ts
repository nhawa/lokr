import { beforeEach, describe, expect, it, vi } from 'vitest';

const cancelJob = vi.fn();

vi.mock('../../../../../../lib/cv-enrichment/backend', () => ({
  CvEnrichmentJobError: class CvEnrichmentJobError extends Error {},
  cancelCvEnrichmentJob: (owner: unknown, jobId: string) => cancelJob(owner, jobId),
}));

import { POST } from './route';

function request(ownerId = 'owner_12345678'): Request {
  return new Request('http://localhost/api/v1/cv-enrichment-jobs/cve_12345678/cancel', {
    method: 'POST',
    headers: { 'x-lokr-owner-id': ownerId },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/v1/cv-enrichment-jobs/{jobId}/cancel', () => {
  it('cancels only the requesting owner’s pending job', async () => {
    cancelJob.mockResolvedValue({ id: 'cve_12345678', status: 'cancelled' });

    const response = await POST(request(), { params: Promise.resolve({ jobId: 'cve_12345678' }) });

    expect(response.status).toBe(200);
    expect(cancelJob).toHaveBeenCalledWith({ ownerId: 'owner_12345678' }, 'cve_12345678');
  });

  it('rejects malformed job IDs before accessing persistence', async () => {
    const response = await POST(request(), { params: Promise.resolve({ jobId: 'bad' }) });

    expect(response.status).toBe(404);
    expect(cancelJob).not.toHaveBeenCalled();
  });
});
