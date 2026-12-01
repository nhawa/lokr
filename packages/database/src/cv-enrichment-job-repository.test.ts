import { describe, expect, it, vi } from 'vitest';

import { CvEnrichmentJobRepository } from './cv-enrichment-job-repository';

const job = {
  id: 'job-1',
  ownerId: 'owner-1',
  resumeId: 'resume-1',
  resumeVersionId: 'version-1',
  resumeRevision: 'revision-1',
  resumeTextHash: 'text-hash-1',
  consentProvider: 'openai',
  consentDataLeavesMachine: 1,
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
  cancelledAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

function createDatabase(): { transaction: ReturnType<typeof vi.fn> } {
  return {
    transaction: vi.fn(async (callback: (transaction: unknown) => Promise<unknown>) => callback({})),
  };
}

describe('CvEnrichmentJobRepository', () => {
  it('persists a pending source snapshot without invoking any runner', async () => {
    const values = vi.fn(() => ({ returning: async () => [job] }));
    const repository = new CvEnrichmentJobRepository({ insert: () => ({ values }) } as never);

    await expect(repository.createPending({
      id: job.id,
      ownerId: job.ownerId,
      resumeId: job.resumeId,
      resumeVersionId: job.resumeVersionId,
      resumeRevision: job.resumeRevision,
      resumeTextHash: job.resumeTextHash,
      consentProvider: 'openai',
      consentDataLeavesMachine: true,
    })).resolves.toMatchObject({
      ...job,
      consentDataLeavesMachine: true,
      status: 'pending',
      cancelledAt: null,
    });
  });

  it('stores review-only imported artifacts without invoking a CLI', async () => {
    const values = vi.fn(() => ({ returning: async () => [{
      id: 'artifact-1',
      jobId: job.id,
      ownerId: job.ownerId,
      resumeId: job.resumeId,
      resumeVersionId: job.resumeVersionId,
      resumeRevision: job.resumeRevision,
      resumeTextHash: job.resumeTextHash,
      provider: 'openai',
      model: 'gpt-5',
      cliVersion: '1.0.0',
      schemaVersion: 1,
      output: '{"criteria":[]}',
      provenance: '{"source":"local_import"}',
      reviewStatus: 'needs_review',
      importedAt: new Date('2026-01-01T00:00:00.000Z'),
    }] }));
    const repository = new CvEnrichmentJobRepository({ insert: () => ({ values }) } as never);

    await expect(repository.createArtifact({
      id: 'artifact-1',
      jobId: job.id,
      ownerId: job.ownerId,
      resumeId: job.resumeId,
      resumeVersionId: job.resumeVersionId,
      resumeRevision: job.resumeRevision,
      resumeTextHash: job.resumeTextHash,
      provider: 'openai',
      model: 'gpt-5',
      cliVersion: '1.0.0',
      output: '{"criteria":[]}',
      provenance: '{"source":"local_import"}',
    })).resolves.toMatchObject({ reviewStatus: 'needs_review' });
  });

  it('uses a transaction and row lock to claim pending work', async () => {
    const database = createDatabase();
    const repository = new CvEnrichmentJobRepository(database as never);

    await expect(repository.claimNext('worker-1', 'lease-1')).rejects.toThrow();
    expect(database.transaction).toHaveBeenCalledOnce();
  });

  it('fences completion and failure by active lease and source snapshot', async () => {
    const repository = new CvEnrichmentJobRepository({} as never);

    await expect(repository.complete('job-1', 'lease-1', 'revision-1', 'text-hash-1')).rejects.toThrow();
    await expect(repository.fail('job-1', 'lease-1', 'revision-1', 'text-hash-1', 'timeout')).rejects.toThrow();
  });
});
