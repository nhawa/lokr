import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  createDatabaseConnection,
  cvEnrichmentArtifacts,
  cvEnrichmentJobs,
  resumes,
  resumeVersions,
} from '@lokr/database';
import { applyMigrations } from '@lokr/database/migration';
import { and, eq } from 'drizzle-orm';

import { LOCAL_IMPORT_MANIFEST_TTL_MS, issueLocalImportManifest } from './manifest';
import { reviewCvEnrichmentArtifact } from './artifacts';
import { importLocalOutput } from './local-import';

vi.mock('@lokr/database', async (importOriginal) => {
  const database = await importOriginal<typeof import('@lokr/database')>();

  return {
    ...database,
    getDatabase: () => connection!.db,
  };
});

const databaseUrl = process.env.DATABASE_URL;
const schema = `lokr_local_import_test_${randomUUID().replaceAll('-', '')}`;
const quotedSchema = `"${schema}"`;
let connection: ReturnType<typeof createDatabaseConnection> | undefined;

const owner = { ownerId: 'owner_12345678' };
const sourceText = 'Verified local resume content.';
const sourceTextHash = `sha256:${createHash('sha256').update(sourceText, 'utf8').digest('hex')}`;

function id(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

function output(manifest: Awaited<ReturnType<typeof issueLocalImportManifest>>) {
  return {
    jobId: manifest.jobId,
    nonce: manifest.nonce,
    source: {
      revision: manifest.source.revision,
      textHash: manifest.source.textHash,
    },
    output: {
      schemaVersion: 1 as const,
      summary: 'Review the locally generated suggestions before using them.',
      suggestions: [{
        text: 'Use a clearer professional summary.',
        sourceText: 'Existing professional summary.',
        needsReview: true as const,
      }],
    },
    provenance: { provider: 'codex', model: null, cliVersion: null },
  };
}

async function createReviewedSource(): Promise<{ resumeId: string; versionId: string; revision: string }> {
  const resumeId = id('resume');
  const versionId = id('version');
  const revision = id('rev');
  const now = new Date();

  await connection!.db.insert(resumes).values({
    id: resumeId,
    ownerId: owner.ownerId,
    label: 'Integration resume',
    createdAt: now,
    updatedAt: now,
  });
  await connection!.db.insert(resumeVersions).values({
    id: versionId,
    resumeId,
    version: 1,
    parsedText: sourceText,
    editedText: null,
    source: 'parsed',
    extractionStatus: 'ready',
    extractionFailureCategory: null,
    reviewStatus: 'reviewed',
    reviewedAt: now,
    revision,
    createdAt: now,
    updatedAt: now,
  });

  return { resumeId, versionId, revision };
}

async function issueManifest() {
  const source = await createReviewedSource();
  return issueLocalImportManifest(owner, {
    resumeId: source.resumeId,
    resumeVersionId: source.versionId,
    revision: source.revision,
  });
}

describe.skipIf(!databaseUrl)('local import bridge integration', () => {
  beforeAll(async () => {
    connection = createDatabaseConnection(databaseUrl!);
    await connection.sql.unsafe(`CREATE SCHEMA ${quotedSchema}`);
    await connection.sql.unsafe(`SET search_path TO ${quotedSchema}, public`);
    await applyMigrations(connection);
  });

  beforeEach(async () => {
    await connection!.sql.unsafe(`TRUNCATE TABLE ${quotedSchema}.cv_enrichment_artifacts, ${quotedSchema}.cv_enrichment_jobs, ${quotedSchema}.resume_versions, ${quotedSchema}.resumes CASCADE`);
  });

  afterAll(async () => {
    if (connection) await connection.sql.unsafe(`DROP SCHEMA IF EXISTS ${quotedSchema} CASCADE`);
    await connection?.close();
  });

  it('issues a manifest, imports JSON, and persists a needs-review artifact without invoking a CLI', async () => {
    const manifest = await issueManifest();
    const imported = await importLocalOutput(owner, output(manifest));

    expect(manifest.source.textHash).toBe(sourceTextHash);
    expect(imported).toMatchObject({ jobId: manifest.jobId, reviewStatus: 'needs_review' });

    const [job] = await connection!.db.select().from(cvEnrichmentJobs)
      .where(eq(cvEnrichmentJobs.id, manifest.jobId));
    const [artifact] = await connection!.db.select().from(cvEnrichmentArtifacts)
      .where(eq(cvEnrichmentArtifacts.jobId, manifest.jobId));

    expect(job).toMatchObject({
      status: 'imported',
      executionMode: 'local_import',
      localImportNonceHash: null,
      localImportExpiresAt: null,
      resumeTextHash: sourceTextHash,
    });
    expect(artifact).toMatchObject({
      jobId: manifest.jobId,
      reviewStatus: 'needs_review',
      resumeRevision: manifest.source.revision,
      resumeTextHash: sourceTextHash,
      output: JSON.stringify(output(manifest).output),
    });
  });

  it('treats a replayed nonce as an idempotent read and does not duplicate the artifact', async () => {
    const manifest = await issueManifest();
    const result = output(manifest);

    await importLocalOutput(owner, result);
    await expect(importLocalOutput(owner, result)).resolves.toMatchObject({ jobId: manifest.jobId });

    const artifacts = await connection!.db.select().from(cvEnrichmentArtifacts)
      .where(eq(cvEnrichmentArtifacts.jobId, manifest.jobId));
    expect(artifacts).toHaveLength(1);
  });

  it('rejects an expired nonce without creating an artifact', async () => {
    const manifest = await issueManifest();
    await connection!.db.update(cvEnrichmentJobs)
      .set({ localImportExpiresAt: new Date(Date.now() - 1) })
      .where(eq(cvEnrichmentJobs.id, manifest.jobId));

    await expect(importLocalOutput(owner, output(manifest))).rejects.toMatchObject({ code: 'conflict' });

    const artifacts = await connection!.db.select().from(cvEnrichmentArtifacts)
      .where(eq(cvEnrichmentArtifacts.jobId, manifest.jobId));
    expect(artifacts).toHaveLength(0);
  });

  it.each([
    ['revision', (value: ReturnType<typeof output>) => ({ ...value, source: { ...value.source, revision: id('rev') } })],
    ['hash', (value: ReturnType<typeof output>) => ({ ...value, source: { ...value.source, textHash: `sha256:${'a'.repeat(64)}` } })],
  ])('rejects a stale source %s without creating an artifact', async (_field, mutate) => {
    const manifest = await issueManifest();

    await expect(importLocalOutput(owner, mutate(output(manifest)))).rejects.toMatchObject({ code: 'conflict' });

    const artifacts = await connection!.db.select().from(cvEnrichmentArtifacts)
      .where(and(
        eq(cvEnrichmentArtifacts.jobId, manifest.jobId),
        eq(cvEnrichmentArtifacts.resumeTextHash, sourceTextHash),
      ));
    expect(artifacts).toHaveLength(0);
  });

  it('records review decisions without changing imported source text or resume content', async () => {
    const manifest = await issueManifest();
    const imported = await importLocalOutput(owner, output(manifest));

    await expect(reviewCvEnrichmentArtifact(owner, imported.id, 'accept')).resolves.toMatchObject({
      id: imported.id,
      reviewStatus: 'reviewed',
    });

    const [artifact] = await connection!.db.select().from(cvEnrichmentArtifacts)
      .where(eq(cvEnrichmentArtifacts.id, imported.id));
    const [version] = await connection!.db.select().from(resumeVersions)
      .where(eq(resumeVersions.id, manifest.source.resumeVersionId));

    expect(artifact).toMatchObject({ reviewStatus: 'reviewed', output: JSON.stringify(output(manifest).output) });
    expect(artifact.reviewedAt).toBeInstanceOf(Date);
    expect(version).toMatchObject({ parsedText: sourceText, editedText: null });
  });

  it('sets a fifteen-minute manifest expiry', async () => {
    const before = Date.now();
    const manifest = await issueManifest();
    const after = Date.now();
    const expiresAt = new Date(manifest.expiresAt).getTime();

    expect(expiresAt).toBeGreaterThanOrEqual(before + LOCAL_IMPORT_MANIFEST_TTL_MS);
    expect(expiresAt).toBeLessThanOrEqual(after + LOCAL_IMPORT_MANIFEST_TTL_MS);
  });
});
