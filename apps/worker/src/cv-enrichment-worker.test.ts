import { describe, expect, it, vi } from 'vitest';

import { runCvEnrichmentOnce } from './cv-enrichment-worker.js';

const job = {
  id: 'cve_12345678',
  ownerId: 'owner_12345678',
  resumeId: 'resume_12345678',
  resumeVersionId: 'version_12345678',
  resumeRevision: 'revision_12345678',
  resumeTextHash: 'sha256:12345678',
  leaseToken: 'lease_12345678',
  leaseExpiresAt: new Date('2026-01-01T00:01:00.000Z'),
};

describe('CV enrichment worker', () => {
  it('completes claimed work using its active lease and source fence', async () => {
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn().mockResolvedValue(true), fail: vi.fn() };

    await expect(runCvEnrichmentOnce('worker-1', async () => ({ status: 'completed' }), repository as never)).resolves.toBe(true);

    expect(repository.complete).toHaveBeenCalledWith(job.id, job.leaseToken, job.resumeRevision, job.resumeTextHash);
    expect(repository.fail).not.toHaveBeenCalled();
  });

  it('persists runner failures using its active lease and source fence', async () => {
    const repository = { claimNext: vi.fn().mockResolvedValue(job), complete: vi.fn(), fail: vi.fn().mockResolvedValue(true) };

    await expect(runCvEnrichmentOnce('worker-1', async () => ({ status: 'failed', failureCategory: 'unsupported' }), repository as never)).resolves.toBe(true);

    expect(repository.fail).toHaveBeenCalledWith(job.id, job.leaseToken, job.resumeRevision, job.resumeTextHash, 'unsupported');
    expect(repository.complete).not.toHaveBeenCalled();
  });

  it('does not invoke the processor without pending work', async () => {
    const repository = { claimNext: vi.fn().mockResolvedValue(null), complete: vi.fn(), fail: vi.fn() };
    const processJob = vi.fn();

    await expect(runCvEnrichmentOnce('worker-1', processJob, repository as never)).resolves.toBe(false);

    expect(processJob).not.toHaveBeenCalled();
  });
});
