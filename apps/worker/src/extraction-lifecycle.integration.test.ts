import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  createDatabaseConnection, ResumeExtractionJobRepository, resumeExtractionJobs, resumes, resumeVersions,
  type DatabaseConnection,
} from '@lokr/database/worker';
import { applyMigrations } from '@lokr/database/migration';

const schema = `lokr_worker_test_${randomUUID().replaceAll('-', '')}`;
let connection: DatabaseConnection | undefined;
let repository: ResumeExtractionJobRepository;
const id = () => randomUUID();

async function seed(versionStatus: 'queued' | 'processing' = 'queued') {
  const resumeId = id();
  const versionId = id();
  const jobId = id();
  await connection!.db.insert(resumes).values({ id: resumeId, ownerId: id(), label: 'Worker test' });
  await connection!.db.insert(resumeVersions).values({
    id: versionId, resumeId, version: 1, extractionStatus: versionStatus, reviewStatus: 'not_ready', revision: id(),
  });
  await connection!.db.insert(resumeExtractionJobs).values({ id: jobId, versionId, status: 'queued' });
  return { jobId, versionId };
}

async function snapshot(jobId: string, versionId: string) {
  const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, jobId));
  const [version] = await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.id, versionId));
  return { job, version };
}

async function makeDue(jobId: string) {
  await connection!.db.update(resumeExtractionJobs).set({ nextAttemptAt: new Date(0) }).where(eq(resumeExtractionJobs.id, jobId));
}

describe('extraction worker PostgreSQL lifecycle', () => {
  beforeAll(async () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) throw new Error('DATABASE_URL is required for extraction lifecycle integration tests');
    const admin = createDatabaseConnection(databaseUrl);
    try {
      await admin.sql.unsafe(`CREATE SCHEMA "${schema}"`);
    } finally {
      await admin.close();
    }
    const url = new URL(databaseUrl);
    url.searchParams.set('search_path', `${schema},public`);
    connection = createDatabaseConnection(url.toString());
    await applyMigrations(connection);
    repository = new ResumeExtractionJobRepository(connection.db);
  });
  beforeEach(async () => {
    await connection!.sql.unsafe(`TRUNCATE TABLE "${schema}".resumes CASCADE`);
  });
  afterAll(async () => {
    if (connection) {
      try { await connection.sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); }
      finally { await connection.close(); }
    }
  });

  it('claims once under contention and completes both records', async () => {
    const { jobId, versionId } = await seed();
    const claims = await Promise.all([repository.claimNext('a', 'token-a'), repository.claimNext('b', 'token-b')]);
    const claimed = claims.filter((job) => job !== null);
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({ id: jobId, versionId, attempts: 1 });
    expect(await snapshot(jobId, versionId)).toMatchObject({ job: { status: 'processing' }, version: { extractionStatus: 'processing' } });
    await expect(repository.complete(jobId, versionId, claimed[0]!.leaseToken, 'Extracted')).resolves.toBe(true);
    expect(await snapshot(jobId, versionId)).toMatchObject({
      job: { status: 'ready', leaseToken: null },
      version: { extractionStatus: 'ready', parsedText: 'Extracted', reviewStatus: 'needs_review' },
    });
  });

  it('backs off transient failures and terminates after three attempts', async () => {
    const { jobId, versionId } = await seed();
    for (let attempt = 1; attempt <= 3; attempt++) {
      const token = id();
      expect(await repository.claimNext('worker', token)).toMatchObject({ attempts: attempt });
      await expect(repository.fail(jobId, versionId, token, 'transient_parser_failure')).resolves.toBe(true);
      const state = await snapshot(jobId, versionId);
      if (attempt < 3) {
        expect(state).toMatchObject({ job: { status: 'queued', attempts: attempt, failureCategory: null }, version: { extractionStatus: 'queued' } });
        expect(state.job!.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
        expect(await repository.claimNext('worker', id())).toBeNull();
        await makeDue(jobId);
      } else {
        expect(state).toMatchObject({ job: { status: 'failed', attempts: 3, nextAttemptAt: null, failureCategory: 'transient_parser_failure' }, version: { extractionStatus: 'failed', extractionFailureCategory: 'transient_parser_failure' } });
      }
    }
  });


  it('does not retry a terminal parser failure', async () => {
    const { jobId, versionId } = await seed();
    await repository.claimNext('worker', 'token');
    await expect(repository.fail(jobId, versionId, 'token', 'unreadable_document')).resolves.toBe(true);
    expect(await snapshot(jobId, versionId)).toMatchObject({
      job: { status: 'failed', attempts: 1, nextAttemptAt: null, failureCategory: 'unreadable_document' },
      version: { extractionStatus: 'failed', extractionFailureCategory: 'unreadable_document' },
    });
    expect(await repository.claimNext('worker', 'new-token')).toBeNull();
  });
  it('recovers expired leases with backoff and fences the previous worker', async () => {
    const { jobId, versionId } = await seed();
    await repository.claimNext('old', 'old-token');
    await connection!.db.update(resumeExtractionJobs).set({ leaseExpiresAt: new Date(0) }).where(eq(resumeExtractionJobs.id, jobId));
    expect(await repository.claimNext('new', 'new-token')).toBeNull();
    expect(await snapshot(jobId, versionId)).toMatchObject({ job: { status: 'queued', attempts: 1, leaseToken: null }, version: { extractionStatus: 'queued' } });
    await makeDue(jobId);
    expect(await repository.claimNext('new', 'new-token')).toMatchObject({ attempts: 2 });
    await expect(repository.renewLease(jobId, 'old-token')).resolves.toBeNull();
    await expect(repository.complete(jobId, versionId, 'old-token', 'Stale')).resolves.toBe(false);
    await expect(repository.fail(jobId, versionId, 'old-token', 'unreadable_document')).resolves.toBe(false);
    await expect(repository.complete(jobId, versionId, 'new-token', 'Fresh')).resolves.toBe(true);
    expect(await snapshot(jobId, versionId)).toMatchObject({ version: { parsedText: 'Fresh' } });
  });

  it('marks an expired final attempt as failed', async () => {
    const { jobId, versionId } = await seed();
    await connection!.db.update(resumeExtractionJobs).set({ attempts: 2 }).where(eq(resumeExtractionJobs.id, jobId));
    await repository.claimNext('old', 'old-token');
    await connection!.db.update(resumeExtractionJobs).set({ leaseExpiresAt: new Date(0) }).where(eq(resumeExtractionJobs.id, jobId));
    await repository.claimNext('new', 'new-token');
    expect(await snapshot(jobId, versionId)).toMatchObject({ job: { status: 'failed', attempts: 3, failureCategory: 'processing_unavailable' }, version: { extractionStatus: 'failed', extractionFailureCategory: 'processing_unavailable' } });
  });

  it('renews only a live lease', async () => {
    const { jobId } = await seed();
    await repository.claimNext('worker', 'token');
    expect(await repository.renewLease(jobId, 'wrong')).toBeNull();
    expect(await repository.renewLease(jobId, 'token')).toBeInstanceOf(Date);
    await connection!.db.update(resumeExtractionJobs).set({ leaseExpiresAt: new Date(0) }).where(eq(resumeExtractionJobs.id, jobId));
    expect(await repository.renewLease(jobId, 'token')).toBeNull();
  });

  it('rolls back a claim if the version is inconsistent', async () => {
    const { jobId, versionId } = await seed('processing');
    const before = await snapshot(jobId, versionId);
    await expect(repository.claimNext('worker', 'token')).rejects.toThrow();
    expect(await snapshot(jobId, versionId)).toEqual(before);
  });

  it.each(['complete', 'fail', 'recovery'] as const)('rolls back %s if the version is inconsistent', async (operation) => {
    const { jobId, versionId } = await seed();
    await repository.claimNext('worker', 'token');
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'queued' }).where(eq(resumeVersions.id, versionId));
    if (operation === 'recovery') {
      await connection!.db.update(resumeExtractionJobs).set({ leaseExpiresAt: new Date(0) }).where(eq(resumeExtractionJobs.id, jobId));
    }
    const before = await snapshot(jobId, versionId);
    const action = operation === 'complete' ? repository.complete(jobId, versionId, 'token', 'text')
      : operation === 'fail' ? repository.fail(jobId, versionId, 'token', 'unreadable_document')
        : repository.claimNext('new', 'new-token');
    await expect(action).rejects.toThrow();
    expect(await snapshot(jobId, versionId)).toEqual(before);
  });
});
