import { describe, expect, it, vi } from 'vitest';

import { CvEnrichmentProcessor, createRunnerRequest } from './cv-enrichment-processor.js';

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

describe('CV enrichment processor', () => {
  it('builds a bounded, credential-free runner request', () => {
    const request = createRunnerRequest(job);

    expect(request.task).toMatchObject({
      taskId: job.id,
      type: 'resume_match',
      input: {
        resumeId: job.resumeId,
        resumeVersionId: job.resumeVersionId,
        resumeRevision: job.resumeRevision,
        resumeTextHash: job.resumeTextHash,
      },
      options: { timeoutMs: 90_000, maxOutputBytes: 262_144 },
    });
    expect(request.connection).toEqual({ id: 'connection_unconfigured', kind: 'cli', provider: 'unconfigured' });
    expect(JSON.stringify(request)).not.toContain('text');
  });

  it('maps a validated runner failure to a durable failure category', async () => {
    const execute = vi.fn().mockResolvedValue({ result: { status: 'failed', error: { code: 'UNSUPPORTED' } } });
    const processor = new CvEnrichmentProcessor({ execute });

    await expect(processor.process(job)).resolves.toEqual({ status: 'failed', failureCategory: 'unsupported' });
    expect(execute).toHaveBeenCalledOnce();
  });

  it('fails safely when the runner client is unavailable', async () => {
    const processor = new CvEnrichmentProcessor({ execute: async () => { throw new Error('unavailable'); } });

    await expect(processor.process(job)).resolves.toEqual({ status: 'failed', failureCategory: 'internal' });
  });
});
