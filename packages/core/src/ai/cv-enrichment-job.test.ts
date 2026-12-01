import { describe, expect, it } from 'vitest';

import { cancelCvEnrichmentJob, createPendingCvEnrichmentJob } from './cv-enrichment-job';

const input = {
  id: 'job-1',
  ownerId: 'owner-1',
  resumeId: 'resume-1',
  resumeVersionId: 'version-1',
  resumeRevision: 'revision-1',
  resumeTextHash: 'text-hash-1',
};

describe('CV enrichment jobs', () => {
  it('creates a pending job with an immutable resume snapshot', () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');

    expect(createPendingCvEnrichmentJob(input, createdAt)).toEqual({
      ...input,
      executionMode: 'runner',
      localImportNonceHash: null,
      localImportExpiresAt: null,
      schemaVersion: 1,
      status: 'pending',
      lockedAt: null,
      lockedBy: null,
      leaseToken: null,
      leaseExpiresAt: null,
      completedAt: null,
      failedAt: null,
      failureCategory: null,
      createdAt,
      cancelledAt: null,
    });
  });

  it('creates a local-import job with only a nonce hash and expiry', () => {
    const expiresAt = new Date('2026-01-01T00:15:00.000Z');

    expect(createPendingCvEnrichmentJob({
      ...input,
      executionMode: 'local_import',
      localImportNonceHash: 'sha256:nonce-hash',
      localImportExpiresAt: expiresAt,
    }, new Date('2026-01-01T00:00:00.000Z'))).toMatchObject({
      executionMode: 'local_import',
      localImportNonceHash: 'sha256:nonce-hash',
      localImportExpiresAt: expiresAt,
    });
  });

  it('cancels a pending job and leaves terminal or running jobs unchanged', () => {
    const pending = createPendingCvEnrichmentJob(input, new Date('2026-01-01T00:00:00.000Z'));
    const cancelledAt = new Date('2026-01-02T00:00:00.000Z');
    const cancelled = cancelCvEnrichmentJob(pending, cancelledAt);

    expect(cancelled).toMatchObject({ status: 'cancelled', cancelledAt });
    expect(cancelCvEnrichmentJob(cancelled, new Date('2026-01-03T00:00:00.000Z'))).toBe(cancelled);
    expect(cancelCvEnrichmentJob({ ...pending, status: 'running' }, new Date('2026-01-03T00:00:00.000Z'))).toMatchObject({ status: 'running' });
  });
});
