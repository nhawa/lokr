import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseConnection, ResumeExtractionJobRepository, resumeAuditEvents, resumeExtractionJobs, resumeFiles, resumes, resumeVersions } from '@lokr/database';
import type { DatabaseConnection } from '@lokr/database';
import type * as DatabaseModule from '@lokr/database';
import type * as BackendModule from './backend';
import { applyMigrations } from '@lokr/database/migration';
import { eq } from 'drizzle-orm';

vi.mock('server-only', () => ({}));
vi.mock('../auth/server', () => ({
  authenticateRequest: async (request: Request) => {
    const cookie = request.headers.get('cookie');
    return cookie ? { ownerId: cookie.slice('test_session='.length) } : null;
  },
  isTrustedOrigin: (request: Request) => request.headers.get('origin') === 'http://localhost',
}));
vi.mock('@lokr/database', async importOriginal => ({ ...await importOriginal<typeof DatabaseModule>(), getDatabase: () => connection!.db }));
vi.mock('./backend', async importOriginal => ({ ...await importOriginal<typeof BackendModule>(), getResumeBackend: async () => repository }));

import { PostgresResumeRepository } from './postgres-repository';
import { POST } from '../../app/api/v1/resumes/[resumeId]/versions/[versionId]/retry/route';
import { POST as reprocess } from '../../app/api/v1/resumes/[resumeId]/versions/[versionId]/reprocess/route';
import { GET as versionDetail } from '../../app/api/v1/resumes/[resumeId]/versions/[versionId]/route';
import type { ResumeFileStorage } from './storage';
import { GET as listVersions } from '../../app/api/v1/resumes/[resumeId]/versions/route';

const schema = `lokr_retry_test_${randomUUID().replaceAll('-', '')}`;
const quotedSchema = `"${schema}"`;
let connection: DatabaseConnection | undefined;
const files = new Map<string, Uint8Array>();
let afterPut: (() => Promise<void>) | undefined;
const storage: ResumeFileStorage = {
  async put({ bytes }) {
    const storageKey = randomUUID();
    files.set(storageKey, bytes.slice());
    await afterPut?.();
    return { storageKey };
  },
  async read(key) {
    const bytes = files.get(key);
    if (!bytes) throw new Error('missing');
    return bytes;
  },
  async remove(key) { files.delete(key); },
};
const repository = new PostgresResumeRepository(storage);
const owner = 'owner_test_123';
const id = (prefix: string) => `${prefix}_${randomUUID().replaceAll('-', '')}`;

async function seed(category = 'transient_parser_failure', manualRetries = 0) {
  const resumeId = id('resume'), versionId = id('version'), jobId = id('job');
  await connection!.db.insert(resumes).values({ id: resumeId, ownerId: owner, label: 'Resume' });
  await connection!.db.insert(resumeVersions).values({ id: versionId, resumeId, version: 1, extractionStatus: 'failed', extractionFailureCategory: category, reviewStatus: 'not_ready', revision: id('revision') });
  await connection!.db.insert(resumeFiles).values({ id: id('file'), versionId, filename: 'resume.pdf', mimeType: 'application/pdf', checksum: `sha256:${'a'.repeat(64)}`, byteSize: 10n, storageKey: id('storage') });
  await connection!.db.insert(resumeExtractionJobs).values({ id: jobId, versionId, status: 'failed', attempts: 3, manualRetries, failureCategory: category, leaseToken: 'old_token', leaseExpiresAt: new Date(0), lockedAt: new Date(0), lockedBy: 'old_worker' });
  return { resumeId, versionId, jobId };
}

async function call(ids: { resumeId: string; versionId: string }, ownerId = owner) {
  return POST(new Request('http://localhost/retry', { method: 'POST', headers: { cookie: `test_session=${ownerId}`, origin: 'http://localhost' } }), { params: Promise.resolve(ids) });
}

describe('extraction retry API', () => {
  beforeAll(async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for retry integration tests');
    const admin = createDatabaseConnection(process.env.DATABASE_URL);
    try { await admin.sql.unsafe(`CREATE SCHEMA ${quotedSchema}`); } finally { await admin.close(); }
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set('search_path', `${schema},public`);
    connection = createDatabaseConnection(url.toString());
    await applyMigrations(connection);
  });
  beforeEach(async () => { await connection!.sql.unsafe(`TRUNCATE TABLE ${quotedSchema}.resumes CASCADE`); files.clear(); afterPut = undefined; });
  afterAll(async () => { if (connection) { try { await connection.sql.unsafe(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`); } finally { await connection.close(); } } });

  it('archives only the owner’s active resume while preserving versions and files', async () => {
    const { resumeId, versionId, jobId } = await seed();
    const context = { ownerId: owner };
    expect(await repository.archive({ ownerId: 'owner_other_123' }, resumeId)).toBe(false);
    expect(await repository.archive(context, id('resume'))).toBe(false);
    expect((await repository.list(context, { limit: 25, direction: 'desc' })).data.map(row => row.id)).toContain(resumeId);
    expect(await Promise.all([repository.archive(context, resumeId), repository.archive(context, resumeId)]).then(results => results.sort())).toEqual([false, true]);
    expect((await repository.list(context, { limit: 25, direction: 'desc' })).data.map(row => row.id)).not.toContain(resumeId);
    await expect(repository.listVersions(context, resumeId)).rejects.toMatchObject({ code: 'not_found' });
    const [parent] = await connection!.db.select().from(resumes).where(eq(resumes.id, resumeId));
    expect(parent.archivedAt).toBeInstanceOf(Date);
    expect(await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.id, versionId))).toHaveLength(1);
    expect(await connection!.db.select().from(resumeFiles).where(eq(resumeFiles.versionId, versionId))).toHaveLength(1);
    expect(await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, jobId))).toHaveLength(1);
    const events = await connection!.db.select().from(resumeAuditEvents).where(eq(resumeAuditEvents.resumeId, resumeId));
    expect(events.filter(event => event.eventType === 'resume_archived')).toHaveLength(1);
  });

  it('does not claim queued or recovered extraction jobs for archived CVs', async () => {
    const queued = await seed();
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'queued', extractionFailureCategory: null }).where(eq(resumeVersions.id, queued.versionId));
    await connection!.db.update(resumeExtractionJobs).set({ status: 'queued', failureCategory: null }).where(eq(resumeExtractionJobs.id, queued.jobId));
    const workers = new ResumeExtractionJobRepository(connection!.db);
    expect(await repository.archive({ ownerId: owner }, queued.resumeId)).toBe(true);
    expect((await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, queued.jobId)))[0].status).toBe('queued');
    expect((await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.id, queued.versionId)))[0].extractionStatus).toBe('queued');
    expect(await workers.claimNext('worker', 'lease')).toBeNull();

    const running = await seed();
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'processing', extractionFailureCategory: null }).where(eq(resumeVersions.id, running.versionId));
    await connection!.db.update(resumeExtractionJobs).set({ status: 'processing', attempts: 1, failureCategory: null, leaseExpiresAt: new Date(0) }).where(eq(resumeExtractionJobs.id, running.jobId));
    expect(await repository.archive({ ownerId: owner }, running.resumeId)).toBe(true);
    expect(await workers.claimNext('worker', 'lease')).toBeNull();
    expect((await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, running.jobId)))[0].status).toBe('queued');
  });

  it('does not claim while an archive transaction holds the resume lock', async () => {
    const { resumeId, versionId, jobId } = await seed();
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'queued', extractionFailureCategory: null }).where(eq(resumeVersions.id, versionId));
    await connection!.db.update(resumeExtractionJobs).set({ status: 'queued', failureCategory: null }).where(eq(resumeExtractionJobs.id, jobId));
    const { promise: lockAcquired, resolve: locked } = Promise.withResolvers<void>();
    const { promise: proceed, resolve: release } = Promise.withResolvers<void>();
    const archive = connection!.db.transaction(async tx => {
      await tx.update(resumes).set({ archivedAt: new Date() }).where(eq(resumes.id, resumeId));
      locked();
      await proceed;
    });
    await lockAcquired;
    try {
      expect(await new ResumeExtractionJobRepository(connection!.db).claimNext('worker', 'lease')).toBeNull();
    } finally {
      release();
      await archive;
    }
    expect((await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, jobId)))[0].status).toBe('queued');
  });

  it('lists full versions newest first and isolates missing, archived, and other owners’ resumes', async () => {
    const { resumeId, versionId } = await seed();
    const newerId = id('version');
    await connection!.db.insert(resumeVersions).values({ id: newerId, resumeId, version: 2, extractionStatus: 'ready', reviewStatus: 'needs_review', revision: id('revision'), parsedText: 'New version' });
    await connection!.db.insert(resumeFiles).values({ id: id('file'), versionId: newerId, filename: 'new.pdf', mimeType: 'application/pdf', checksum: `sha256:${'b'.repeat(64)}`, byteSize: 20n, storageKey: id('storage') });
    const get = (target: string, ownerId = owner) => listVersions(
      new Request('http://localhost/versions', { headers: { cookie: `test_session=${ownerId}`, origin: 'http://localhost' } }),
      { params: Promise.resolve({ resumeId: target }) },
    );
    const response = await get(resumeId);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: [
      { id: newerId, version: 2, document: { filename: 'new.pdf' }, content: { parsedText: 'New version' } },
      { id: versionId, version: 1, extractionFailureCategory: 'processing_unavailable', content: null },
    ] });
    expect((await get(resumeId, 'owner_other_123')).status).toBe(404);
    expect((await get(id('resume'))).status).toBe(404);
    const emptyId = id('resume');
    await connection!.db.insert(resumes).values({ id: emptyId, ownerId: owner, label: 'Empty' });
    expect(await (await get(emptyId)).json()).toEqual({ data: [] });
    await connection!.db.update(resumes).set({ archivedAt: new Date() }).where(eq(resumes.id, resumeId));
    expect((await get(resumeId)).status).toBe(404);
  });

  it('atomically retries once under concurrent requests and clears the old lease', async () => {
    const ids = await seed();
    const responses = await Promise.all([call(ids), call(ids)]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    expect(await responses.find(response => response.status === 200)!.json()).toMatchObject({ extractionStatus: 'queued', extractionFailureCategory: null, content: null });
    const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, ids.jobId));
    const [version] = await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.id, ids.versionId));
    expect(job).toMatchObject({ status: 'queued', attempts: 0, manualRetries: 1, leaseToken: null, leaseExpiresAt: null, lockedAt: null, lockedBy: null, failureCategory: null, nextAttemptAt: null });
    expect(await new ResumeExtractionJobRepository(connection!.db).complete(ids.jobId, ids.versionId, 'old_token', 'stale text')).toBe(false);
    expect(version).toMatchObject({ extractionStatus: 'queued', extractionFailureCategory: null });
  });

  it('allows two manual cycles but rejects a third', async () => {
    const ids = await seed('processing_unavailable');
    for (let retry = 0; retry < 2; retry++) {
      expect((await call(ids)).status).toBe(200);
      await connection!.db.update(resumeExtractionJobs).set({ status: 'failed', attempts: 3, failureCategory: 'processing_unavailable' }).where(eq(resumeExtractionJobs.id, ids.jobId));
      await connection!.db.update(resumeVersions).set({ extractionStatus: 'failed', extractionFailureCategory: 'processing_unavailable' }).where(eq(resumeVersions.id, ids.versionId));
    }
    expect((await call(ids)).status).toBe(409);
    const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, ids.jobId));
    expect(job).toMatchObject({ status: 'failed', attempts: 3, manualRetries: 2 });
  });

  it.each(['unsupported_document', 'unreadable_document'])('rejects non-retryable %s failures', async category => {
    const ids = await seed(category);
    expect((await call(ids)).status).toBe(409);
    const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, ids.jobId));
    expect(job).toMatchObject({ status: 'failed', manualRetries: 0, failureCategory: category });
  });

  it('does not reveal or modify another owner’s version', async () => {
    const ids = await seed();
    expect((await call(ids, 'owner_other_123')).status).toBe(404);
    const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, ids.jobId));
    expect(job).toMatchObject({ status: 'failed', manualRetries: 0 });
  });

  it('rejects a mismatched version state without changing the job', async () => {
    const ids = await seed();
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'queued', extractionFailureCategory: null }).where(eq(resumeVersions.id, ids.versionId));
    expect((await call(ids)).status).toBe(409);
    const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.id, ids.jobId));
    expect(job).toMatchObject({ status: 'failed', attempts: 3, manualRetries: 0 });
  });

  it('queues a separate private candidate and preserves the reviewed original', async () => {
    const resume = await repository.create({ ownerId: owner }, 'Resume');
    const bytes = new TextEncoder().encode('%PDF-synthetic');
    const original = await repository.upload({ ownerId: owner }, resume.id, { filename: 'resume.pdf', mimeType: 'application/pdf', byteSize: bytes.length }, bytes);
    const reviewedAt = new Date();
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'ready', reviewStatus: 'reviewed', reviewedAt, parsedText: 'Original', editedText: 'Reviewed edit', source: 'owner_edit', revision: 'revision_original' }).where(eq(resumeVersions.id, original.id));
    const ids = { resumeId: resume.id, versionId: original.id };
    const request = (revision: string, ownerId = owner, origin = 'http://localhost') => new Request('http://localhost/reprocess', { method: 'POST', headers: { cookie: `test_session=${ownerId}`, origin, 'content-type': 'application/json' }, body: JSON.stringify({ revision }) });
    expect((await reprocess(request('revision_original', 'another_owner'), { params: Promise.resolve(ids) })).status).toBe(404);
    expect((await reprocess(request('revision_original', owner, 'http://other'), { params: Promise.resolve(ids) })).status).toBe(403);
    expect((await reprocess(new Request('http://localhost/reprocess', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ revision: 'revision_original' }) }), { params: Promise.resolve(ids) })).status).toBe(401);
    expect((await reprocess(request('revision_stale'), { params: Promise.resolve(ids) })).status).toBe(409);
    const response = await reprocess(request('revision_original'), { params: Promise.resolve(ids) });
    expect(response.status).toBe(202);
    const candidate = await response.json();
    expect(candidate).toMatchObject({ resumeId: resume.id, version: 2, extractionStatus: 'queued', reviewStatus: 'not_ready', content: null });
    expect(candidate.id).not.toBe(original.id);
    const storedFiles = await connection!.db.select().from(resumeFiles);
    const sourceFile = storedFiles.find(file => file.versionId === original.id)!;
    const candidateFile = storedFiles.find(file => file.versionId === candidate.id)!;
    expect(candidateFile.storageKey).not.toBe(sourceFile.storageKey);
    expect(files.get(candidateFile.storageKey)).toEqual(bytes);
    const [job] = await connection!.db.select().from(resumeExtractionJobs).where(eq(resumeExtractionJobs.versionId, candidate.id));
    expect(job.status).toBe('queued');
    const [source] = await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.id, original.id));
    expect(source).toMatchObject({ parsedText: 'Original', editedText: 'Reviewed edit', source: 'owner_edit', reviewStatus: 'reviewed', reviewedAt, revision: 'revision_original' });
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'ready', reviewStatus: 'needs_review', parsedText: '# Candidate' }).where(eq(resumeVersions.id, candidate.id));
    const polled = await versionDetail(new Request('http://localhost/version', { headers: { cookie: `test_session=${owner}` } }), { params: Promise.resolve({ resumeId: resume.id, versionId: candidate.id }) });
    expect(await polled.json()).toMatchObject({ id: candidate.id, content: { parsedText: '# Candidate' } });
  });

  it('rejects a source revision changed during copying and removes the candidate file', async () => {
    const resume = await repository.create({ ownerId: owner }, 'Resume');
    const bytes = new TextEncoder().encode('%PDF-synthetic');
    const original = await repository.upload({ ownerId: owner }, resume.id, { filename: 'resume.pdf', mimeType: 'application/pdf', byteSize: bytes.length }, bytes);
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'ready', reviewStatus: 'needs_review', parsedText: 'Original', revision: 'revision_original' }).where(eq(resumeVersions.id, original.id));
    afterPut = async () => { await connection!.db.update(resumeVersions).set({ revision: 'revision_changed' }).where(eq(resumeVersions.id, original.id)); };
    const response = await reprocess(new Request('http://localhost/reprocess', { method: 'POST', headers: { cookie: `test_session=${owner}`, origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ revision: 'revision_original' }) }), { params: Promise.resolve({ resumeId: resume.id, versionId: original.id }) });
    expect(response.status).toBe(409);
    expect(files.size).toBe(1);
    expect(await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.resumeId, resume.id))).toHaveLength(1);
  });

  it('does not queue a candidate when the stored original is corrupted', async () => {
    const resume = await repository.create({ ownerId: owner }, 'Resume');
    const bytes = new TextEncoder().encode('%PDF-synthetic');
    const original = await repository.upload({ ownerId: owner }, resume.id, { filename: 'resume.pdf', mimeType: 'application/pdf', byteSize: bytes.length }, bytes);
    await connection!.db.update(resumeVersions).set({ extractionStatus: 'ready', reviewStatus: 'needs_review', parsedText: 'Original', revision: 'revision_original' }).where(eq(resumeVersions.id, original.id));
    const [file] = await connection!.db.select().from(resumeFiles).where(eq(resumeFiles.versionId, original.id));
    files.set(file.storageKey, new TextEncoder().encode('%PDF-corrupted'));
    const response = await reprocess(new Request('http://localhost/reprocess', { method: 'POST', headers: { cookie: `test_session=${owner}`, origin: 'http://localhost', 'content-type': 'application/json' }, body: JSON.stringify({ revision: 'revision_original' }) }), { params: Promise.resolve({ resumeId: resume.id, versionId: original.id }) });
    expect(response.status).toBe(503);
    expect(await connection!.db.select().from(resumeVersions).where(eq(resumeVersions.resumeId, resume.id))).toHaveLength(1);
  });
});
