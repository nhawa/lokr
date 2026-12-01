import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  createDatabaseConnection,
  ResumeExtractionJobRepository,
  resumeExtractionJobs,
  resumes,
  resumeVersions,
} from '@lokr/database';
import type { DatabaseConnection } from '@lokr/database';
import { applyMigrations } from '@lokr/database/migration';
import { eq } from 'drizzle-orm';

const schema = `lokr_extraction_test_${randomUUID().replaceAll('-', '')}`;
const quotedSchema = `"${schema}"`;
let connection: DatabaseConnection | undefined;
let repository: ResumeExtractionJobRepository;

function id(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

async function seed(versionStatus: 'queued' | 'processing' = 'queued') {
  const resumeId = id('resume');
  const versionId = id('version');
  const jobId = id('job');
  await connection!.db.insert(resumes).values({ id: resumeId, ownerId: id('owner'), label: 'Extraction test' });
  await connection!.db.insert(resumeVersions).values({
    id: versionId,
    resumeId,
    version: 1,
    extractionStatus: versionStatus,
    reviewStatus: 'not_ready',
    revision: id('revision'),
  });
  await connection!.db.insert(resumeExtractionJobs).values({ id: jobId, versionId, status: 'queued' });
  return { jobId, versionId };
}

async function snapshot(jobId: string, versionId: string) {
  const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, jobId));
  const [version] = await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.id, versionId));
  return { job, version };
}

async function claim() {
  const token = id('lease');
  const claimed = await repository.claimNext(id('worker'), token);
  expect(claimed).not.toBeNull();
  return { claimed: claimed!, token };
}

describe('resume extraction lifecycle integration', () => {
  beforeAll(asyncSetup);
  beforeEach(async () => {
    await connection!.sql.unsafe(`TRUNCATE TABLE ${quotedSchema}.resumes CASCADE`);
  });

  afterAll(async () => {
    if (connection) {
      try {
        await connection.sql.unsafe(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
      } finally {
        await connection.close();
      }
    }
  });

  it('claims a queued version and completes it with text for review', async () => {
    const { jobId, versionId } = await seed();
    expect(await snapshot(jobId, versionId)).toMatchObject({
      job: { status: 'queued' },
      version: { extractionStatus: 'queued', parsedText: null, reviewStatus: 'not_ready' },
    });

    const { claimed, token } = await claim();
    expect(claimed).toMatchObject({ id: jobId, versionId, leaseToken: token });
    expect(await snapshot(jobId, versionId)).toMatchObject({
      job: { status: 'processing', leaseToken: token },
      version: { extractionStatus: 'processing', parsedText: null },
    });

    const text = 'Extracted resume text for review.';
    await expect(repository.complete(jobId, versionId, token, text)).resolves.toBe(true);
    expect(await snapshot(jobId, versionId)).toMatchObject({
      job: { status: 'ready', leaseToken: null, failureCategory: null },
      version: { extractionStatus: 'ready', parsedText: text, extractionFailureCategory: null, reviewStatus: 'needs_review' },
    });
  });

  it('records a failure on both job and version', async () => {
    const { jobId, versionId } = await seed();
    const { token } = await claim();
    await expect(repository.fail(jobId, versionId, token, 'transient_parser_failure')).resolves.toBe(true);
    expect(await snapshot(jobId, versionId)).toMatchObject({
      job: { status: 'failed', leaseToken: null, failureCategory: 'transient_parser_failure' },
      version: { extractionStatus: 'failed', parsedText: null, extractionFailureCategory: 'transient_parser_failure' },
    });
  });

  it.each(['complete', 'fail'] as const)('%s leaves both records unchanged for a wrong token or expired lease', async (operation) => {
    const { jobId, versionId } = await seed();
    const { token } = await claim();
    const apply = (leaseToken: string) => operation === 'complete'
      ? repository.complete(jobId, versionId, leaseToken, 'Extracted text')
      : repository.fail(jobId, versionId, leaseToken, 'transient_parser_failure');

    const beforeWrongToken = await snapshot(jobId, versionId);
    await expect(apply(id('wrong'))).resolves.toBe(false);
    expect(await snapshot(jobId, versionId)).toEqual(beforeWrongToken);

    await connection!.db.update(resumeExtractionJobs)
      .set({ leaseExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(resumeExtractionJobs.id, jobId));
    const beforeExpiredLease = await snapshot(jobId, versionId);
    await expect(apply(token)).resolves.toBe(false);
    expect(await snapshot(jobId, versionId)).toEqual(beforeExpiredLease);
  });

  it('rolls back the claim when the version is not queued', async () => {
    const { jobId, versionId } = await seed('processing');
    const before = await snapshot(jobId, versionId);
    await expect(repository.claimNext(id('worker'), id('lease'))).rejects.toThrow();
    expect(await snapshot(jobId, versionId)).toEqual(before);
  });

  it.each(['complete', 'fail'] as const)('rolls back %s when the version is not processing', async (operation) => {
    const { jobId, versionId } = await seed();
    const { token } = await claim();
    await connection!.db.update(resumeVersions)
      .set({ extractionStatus: 'queued' })
      .where(eq(resumeVersions.id, versionId));
    const before = await snapshot(jobId, versionId);
    const result = operation === 'complete'
      ? repository.complete(jobId, versionId, token, 'Extracted text')
      : repository.fail(jobId, versionId, token, 'transient_parser_failure');
    await expect(result).rejects.toThrow();
    expect(await snapshot(jobId, versionId)).toEqual(before);
  });
});

async function asyncSetup() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required for extraction lifecycle integration tests');
  const admin = createDatabaseConnection(databaseUrl);
  try {
    await admin.sql.unsafe(`CREATE SCHEMA ${quotedSchema}`);
  } finally {
    await admin.close();
  }
  const scopedUrl = new URL(databaseUrl);
  scopedUrl.searchParams.set('search_path', `${schema},public`);
  connection = createDatabaseConnection(scopedUrl.toString());
  await applyMigrations(connection);
  repository = new ResumeExtractionJobRepository(connection.db);
}
