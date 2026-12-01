import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import { CvEnrichmentJobRepository, getDatabase, resumeVersions, resumes } from '@lokr/database';
import { and, eq } from 'drizzle-orm';

import { ResumeError } from '../resumes/backend';
import type { OwnerContext } from '../resumes/repository';
import type { CreateCvEnrichmentJob } from './contract';

export class CvEnrichmentJobError extends Error {
  constructor(public readonly code: 'not_found' | 'conflict') {
    super(code);
  }
}

export function getCvEnrichmentJobRepository(): CvEnrichmentJobRepository {
  return new CvEnrichmentJobRepository(getDatabase());
}

export async function createCvEnrichmentJob(
  owner: OwnerContext,
  input: CreateCvEnrichmentJob,
): Promise<object> {
  const source = await findOwnedSource(owner, input.resumeId, input.resumeVersionId);
  if (!source) throw new ResumeError('not_found');
  if (source.revision !== input.revision || source.extractionStatus !== 'ready' || source.reviewStatus !== 'reviewed') {
    throw new CvEnrichmentJobError('conflict');
  }

  const text = source.source === 'owner_edit' ? source.editedText : source.parsedText;
  if (!text) throw new CvEnrichmentJobError('conflict');

  const job = await getCvEnrichmentJobRepository().createPending({
    id: `cve_${randomUUID().replaceAll('-', '')}`,
    ownerId: owner.ownerId,
    resumeId: input.resumeId,
    resumeVersionId: input.resumeVersionId,
    resumeRevision: source.revision,
    resumeTextHash: hashText(text),
    consentProvider: input.consent.provider,
    consentDataLeavesMachine: input.consent.dataLeavesMachine,
  });
  return toCvEnrichmentJobResponse(job);
}

export async function cancelCvEnrichmentJob(owner: OwnerContext, jobId: string): Promise<object> {
  const job = await getCvEnrichmentJobRepository().cancel(owner.ownerId, jobId);
  if (!job) throw new ResumeError('not_found');
  return toCvEnrichmentJobResponse(job);
}

export function toCvEnrichmentJobResponse(job: {
  id: string;
  resumeId: string;
  resumeVersionId: string;
  resumeRevision: string;
  resumeTextHash: string;
  schemaVersion: 1;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'imported';
  createdAt: Date;
  cancelledAt: Date | null;
}): object {
  return {
    id: job.id,
    resumeId: job.resumeId,
    resumeVersionId: job.resumeVersionId,
    revision: job.resumeRevision,
    textHash: job.resumeTextHash,
    schemaVersion: job.schemaVersion,
    status: job.status,
    createdAt: job.createdAt.toISOString(),
    cancelledAt: job.cancelledAt?.toISOString() ?? null,
  };
}

function hashText(text: string): string {
  return `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
}

async function findOwnedSource(
  owner: OwnerContext,
  resumeId: string,
  resumeVersionId: string,
): Promise<{
  revision: string;
  extractionStatus: string;
  reviewStatus: string;
  source: string;
  parsedText: string | null;
  editedText: string | null;
} | undefined> {
  const [source] = await getDatabase()
    .select({
      revision: resumeVersions.revision,
      extractionStatus: resumeVersions.extractionStatus,
      reviewStatus: resumeVersions.reviewStatus,
      source: resumeVersions.source,
      parsedText: resumeVersions.parsedText,
      editedText: resumeVersions.editedText,
    })
    .from(resumeVersions)
    .innerJoin(resumes, eq(resumeVersions.resumeId, resumes.id))
    .where(and(
      eq(resumes.ownerId, owner.ownerId),
      eq(resumes.id, resumeId),
      eq(resumeVersions.id, resumeVersionId),
      eq(resumeVersions.resumeId, resumeId),
    ))
    .limit(1);
  return source;
}
