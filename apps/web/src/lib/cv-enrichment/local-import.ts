import 'server-only';

import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

import { cvEnrichmentArtifacts, cvEnrichmentJobs, getDatabase } from '@lokr/database';
import { and, eq, sql } from 'drizzle-orm';

import { ResumeError } from '../resumes/backend';
import type { OwnerContext } from '../resumes/repository';
import type { LocalImportOutput } from './contract';

export class LocalImportError extends Error {
  constructor(public readonly code: 'not_found' | 'conflict') {
    super(code);
  }
}

export type LocalImportArtifact = Readonly<{
  id: string;
  jobId: string;
  reviewStatus: 'needs_review';
  importedAt: string;
}>;

export async function importLocalOutput(
  owner: OwnerContext,
  input: LocalImportOutput,
): Promise<LocalImportArtifact> {
  const database = getDatabase();

  return database.transaction(async (transaction) => {
    const [job] = await transaction
      .select()
      .from(cvEnrichmentJobs)
      .where(and(
        eq(cvEnrichmentJobs.id, input.jobId),
        eq(cvEnrichmentJobs.ownerId, owner.ownerId),
      ))
      .limit(1)
      .for('update');

    if (!job) throw new ResumeError('not_found');

    const [existingArtifact] = await transaction
      .select({
        id: cvEnrichmentArtifacts.id,
        importedAt: cvEnrichmentArtifacts.importedAt,
      })
      .from(cvEnrichmentArtifacts)
      .where(eq(cvEnrichmentArtifacts.jobId, job.id))
      .limit(1);

    if (existingArtifact) {
      return toArtifact(existingArtifact.id, job.id, existingArtifact.importedAt);
    }

    if (
      job.executionMode !== 'local_import'
      || job.status !== 'pending'
      || !job.localImportNonceHash
      || !job.localImportExpiresAt
      || job.localImportExpiresAt <= new Date()
      || !safeNonceEquals(job.localImportNonceHash, input.nonce)
      || job.resumeRevision !== input.source.revision
      || job.resumeTextHash !== input.source.textHash
    ) {
      throw new LocalImportError('conflict');
    }

    const [artifact] = await transaction
      .insert(cvEnrichmentArtifacts)
      .values({
        id: `cva_${randomUUID().replaceAll('-', '')}`,
        jobId: job.id,
        ownerId: job.ownerId,
        resumeId: job.resumeId,
        resumeVersionId: job.resumeVersionId,
        resumeRevision: job.resumeRevision,
        resumeTextHash: job.resumeTextHash,
        provider: input.provenance.provider,
        model: input.provenance.model,
        cliVersion: input.provenance.cliVersion,
        schemaVersion: 1,
        output: JSON.stringify(input.output),
        provenance: JSON.stringify({ ...input.provenance, source: 'local_import' }),
        reviewStatus: 'needs_review',
      })
      .returning({ id: cvEnrichmentArtifacts.id, importedAt: cvEnrichmentArtifacts.importedAt });

    const [updatedJob] = await transaction
      .update(cvEnrichmentJobs)
      .set({
        status: 'imported',
        completedAt: sql`clock_timestamp()`,
        localImportNonceHash: null,
        localImportExpiresAt: null,
        updatedAt: sql`clock_timestamp()`,
      })
      .where(and(
        eq(cvEnrichmentJobs.id, job.id),
        eq(cvEnrichmentJobs.status, 'pending'),
        eq(cvEnrichmentJobs.localImportNonceHash, job.localImportNonceHash),
      ))
      .returning({ id: cvEnrichmentJobs.id });

    if (!updatedJob || !artifact) throw new LocalImportError('conflict');
    return toArtifact(artifact.id, job.id, artifact.importedAt);
  });
}

function safeNonceEquals(expectedHash: string, nonce: string): boolean {
  const suppliedHash = hashNonce(nonce);
  const expected = Buffer.from(expectedHash, 'utf8');
  const supplied = Buffer.from(suppliedHash, 'utf8');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function hashNonce(nonce: string): string {
  return `sha256:${createHash('sha256').update(nonce, 'utf8').digest('hex')}`;
}

function toArtifact(id: string, jobId: string, importedAt: Date): LocalImportArtifact {
  return { id, jobId, reviewStatus: 'needs_review', importedAt: importedAt.toISOString() };
}
